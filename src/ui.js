// DOM side of the game: order note, ingredient tray, slots, brew button, verdict, modals and drag & drop.
// Every visible string comes from t(); the game logic lives in game.js and talks to this through handlers.
import { t, LANGS, LANG_NAMES, getLang } from './i18n.js';
import { MATERIALS, MAT, TRAIT_STYLE, ORDERS } from './data.js';
import { clamp } from './core.js';

const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WIDE = matchMedia('(min-aspect-ratio: 23/20) and (min-width: 560px)');     // the three-column layout (styles.css)

export class UI {
  constructor(assets, handlers) {
    this.a = assets; this.on = handlers;
    this.el = {
      app: $('#app'), order: $('#order'), slots: $('#slots'), brew: $('#brew'), hint: $('#hint'), ribbon: $('#ribbon'),
      verdict: $('#verdict'), modal: $('#modal'), card: $('#modal .modal-card'), skip: $('#skip'), drag: $('#drag-layer'),
      progress: $('#progress-text'), badge: $('#btn-codex .badge'), stage: $('#stage-wrap'), tray: $('#tray'),
    };
    this.cards = {};
    this.drag = null;
    this.slotEls = { seed: $('.slot[data-kind=seed]'), magic: $('.slot[data-kind=magic]'), magic2: $('.slot[data-kind=magic2]') };
    this._wire();
  }

  // ------------------------------------------------------------ helpers
  chip(trait, { ban = false, mini = false, state = '' } = {}) {
    const s = TRAIT_STYLE[trait], c = h('span', `chip${ban ? ' ban' : ''}${mini ? ' mini' : ''}${state ? ' ' + state : ''}`);
    c.dataset.trait = trait; c.title = t('trait.' + trait);     // the word stays on hover where a tray shows icons only
    if (!ban) { c.style.setProperty('--c', s.base); c.style.setProperty('--d', s.dark); }
    const src = this.a.src('traits', trait);
    const ico = src ? `<img src="${src}" alt="">` : '';
    // forbidden: the icon gets a red no-sign, the word stays readable
    c.innerHTML = `${ban ? `<span class="ban-ico">${ico}</span>` : ico}${esc(t('trait.' + trait))}`;
    return c;
  }
  matIcon(id) { return this.a.src('materials', id); }
  applyStatic() {
    document.title = t('title');
    document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
  }
  stageRect() { return this.el.stage.getBoundingClientRect(); }

  // ------------------------------------------------------------ wiring
  _wire() {
    // the menus wait while a brew plays out (its payoff must not run behind a dialog): the button shakes instead (PS-08)
    const menu = (sel, open) => $(sel).addEventListener('click', e => {
      if (this.on.busy()) { this.on.sfx('deny'); this.nudge(e.currentTarget); return; }
      this.on.sfx('ui'); open();
    });
    menu('#btn-orders', () => this.on.openOrders());
    menu('#btn-codex', () => this.on.openCodex());
    menu('#btn-settings', () => this.on.openSettings());
    this.el.brew.addEventListener('click', () => this.on.brew());
    for (const [kind, el] of Object.entries(this.slotEls)) el.addEventListener('click', () => this.on.removeSlot(kind));
    this.el.modal.addEventListener('pointerdown', e => { if (e.target === this.el.modal && this.modalClosable) this.closeModal(); });
    window.addEventListener('pointermove', e => this._dragMove(e), { passive: true });
    window.addEventListener('pointerup', e => this._dragEnd(e));
    window.addEventListener('pointercancel', e => this._dragEnd(e, true));
    // a drag whose pointer is lost without a cancel (app switch, focus change) must not stay stuck and block the tray
    const lose = () => { if (this.drag) this._dragEnd({ pointerId: this.drag.pid }, true); };
    window.addEventListener('blur', lose);
    document.addEventListener('visibilitychange', () => { if (document.hidden) lose(); });
  }

  // ------------------------------------------------------------ order note
  renderOrder(o, idx, { preview = false } = {}) {
    const el = this.el.order;
    el.innerHTML = '';
    el.className = 'paper';
    const who = h('div', 'who');
    const csrc = this.a.src('clients', o.client);
    for (const f of ['happy', 'upset']) { const fs = this.a.src('clients_' + f, o.client); if (fs) new Image().src = fs; }   // faces ready before the verdict
    if (csrc) who.style.backgroundImage = `url(${csrc}), radial-gradient(circle at 50% 40%, #ffe9c4, #f0c48a)`;
    else { who.textContent = t('client.' + o.client).slice(0, 1); who.style.cssText += 'display:grid;place-items:center;font-weight:900;font-size:24px;'; }
    const head = h('div', 'head', `<b>${esc(t('client.' + o.client))}</b><span>${esc(preview ? t('ui.preview_tag') : t('ui.order_n', { n: idx + 1 }))}</span>`);
    const text = h('div', 'text', esc(t('order.' + o.id)));
    const conds = h('div', 'conds');
    const need = h('div', 'cond need'); need.append(h('span', 'cond-cap', esc(t('ui.need'))));
    o.need.forEach(tr => need.append(this.chip(tr)));
    conds.append(need);
    if (o.forbid.length) {
      const fb = h('div', 'cond forbid'); fb.append(h('span', 'cond-cap', esc(t('ui.forbid'))));
      o.forbid.forEach(tr => fb.append(this.chip(tr, { ban: true })));
      conds.append(fb);
    }
    const stamp = h('canvas', 'stamp'); stamp.width = 192; stamp.height = 192;
    el.append(who, head, text, conds, stamp);
    this.fitNote();
  }
  // Short landscape windows (Poki's 640x360 frame, a phone turned sideways): a long order tightens its type until the
  // note ends above the bottom edge (in portrait a long note pushes the cauldron down instead). Measured without
  // transforms: the note may be sliding in.
  fitNote() {
    const el = this.el.order; el.classList.remove('dense', 'denser');
    if (!WIDE.matches || !el.offsetParent) return;
    const bottom = () => el.offsetParent.getBoundingClientRect().top + el.offsetTop + el.offsetHeight;
    for (const c of ['dense', 'denser']) { if (bottom() <= window.innerHeight - 6) return; el.classList.add(c); }
  }
  // the client's portrait reacts to the result: '' (asking), 'happy' or 'upset' (falls back to the asking face)
  clientFace(client, face = '') {
    const who = this.el.order.querySelector('.who'); if (!who) return;
    const src = (face && this.a.src('clients_' + face, client)) || this.a.src('clients', client);
    if (!src || who.dataset.face === face) return;
    who.dataset.face = face;
    who.style.backgroundImage = `url(${src}), radial-gradient(circle at 50% 40%, #ffe9c4, #f0c48a)`;
    if (face) who.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18) rotate(-6deg)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });
  }
  // a speech bubble from the client: under the order note, or at a given spot (the cutaway panel)
  clientLine(text, happy, pos) {
    this.el.app.querySelectorAll('.say.line').forEach(e => e.remove());
    const r = this.el.order.getBoundingClientRect(), el = h('div', `say line${happy ? ' happy' : ''}`, esc(text));
    const p = pos || { x: r.left + 12, y: r.bottom + 10, w: r.width - 24 };
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; el.style.maxWidth = `${Math.max(180, p.w)}px`;
    this.el.app.append(el);
    el.animate([{ opacity: 0, transform: 'translateY(-8px) scale(.9)' }, { opacity: 1, transform: 'none', offset: 0.1 }, { opacity: 1, transform: 'none', offset: 0.85 }, { opacity: 0, transform: 'translateY(-6px)' }],
      { duration: 2800, easing: 'ease-out', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
  }
  orderChip(trait) { return this.el.order.querySelector(`.chip[data-trait="${trait}"]`); }
  markConds(verdict) {
    for (const tr of verdict.met) this.orderChip(tr)?.classList.add('ok');
    for (const tr of [...verdict.missing, ...verdict.violated]) this.orderChip(tr)?.classList.add('bad');
  }
  clearMarks() { this.el.order.querySelectorAll('.chip').forEach(c => c.classList.remove('ok', 'bad')); }
  orderPoint(where = 'corner') {
    const r = this.el.order.getBoundingClientRect();
    if (where === 'corner') return { x: r.right - 34, y: r.top + 30 };
    if (where === 'center') return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    if (where === 'bottom') return { x: r.left + r.width * 0.7, y: r.bottom - 22 };
    return { x: r.left + r.width * 0.45, y: r.top + 20 };
  }
  stamp(ok) {
    // stamp drawn in code: a round ink stamp with a check
    const cv = this.el.order.querySelector('.stamp'); if (!cv) return;
    const c = cv.getContext('2d'); c.clearRect(0, 0, 192, 192);
    c.translate(96, 96); c.rotate(-0.25);
    c.strokeStyle = ok ? '#2f9e58' : '#d6402a'; c.lineWidth = 12; c.globalAlpha = 0.88;
    c.beginPath(); c.arc(0, 0, 78, 0, 7); c.stroke(); c.lineWidth = 6; c.beginPath(); c.arc(0, 0, 62, 0, 7); c.stroke();
    c.lineWidth = 18; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath();
    if (ok) { c.moveTo(-34, 2); c.lineTo(-8, 28); c.lineTo(38, -26); } else { c.moveTo(-28, -28); c.lineTo(28, 28); c.moveTo(28, -28); c.lineTo(-28, 28); }
    c.stroke(); c.setTransform(1, 0, 0, 1, 0, 0);
    cv.animate([{ opacity: 0, transform: 'scale(2.2) rotate(-20deg)' }, { opacity: 1, transform: 'scale(.92) rotate(0)', offset: 0.75 }, { opacity: 1, transform: 'scale(1)' }],
      { duration: 360, easing: 'cubic-bezier(.3,1.4,.5,1)', fill: 'forwards' });
  }
  clearStamp() { const cv = this.el.order.querySelector('.stamp'); if (cv) { cv.getAnimations().forEach(a => a.cancel()); cv.style.opacity = 0; } }
  progress(done, total) { this.el.progress.textContent = t('ui.progress', { n: done, total }); }
  codexBadge(n) { this.el.badge.hidden = !n; this.el.badge.textContent = n; }

  // ------------------------------------------------------------ tray
  renderTray(avail, picked, fresh) {
    for (const kind of ['seed', 'magic']) {
      const box = this.el.tray.querySelector(kind === 'seed' ? '.seeds .cards' : '.magic .cards');
      box.innerHTML = '';
      for (const m of MATERIALS.filter(x => x.kind === kind)) {
        const open = avail.has(m.id);
        const isPicked = picked.seed === m.id || picked.magic === m.id || picked.magic2 === m.id;
        const c = h('button', `mat${open ? '' : ' locked'}${isPicked ? ' picked' : ''}${fresh.has(m.id) ? ' new' : ''}`);
        c.dataset.id = m.id;
        if (fresh.has(m.id)) c.dataset.new = t('ui.new_tag');
        const info = h('div', 'mat-info');
        info.append(h('span', 'name', esc(open ? t('mat.' + m.id) : t('ui.locked'))));
        if (open) { const chips = h('div', 'chips'); m.traits.forEach(tr => chips.append(this.chip(tr, { mini: true }))); info.append(chips); }
        const wrap = h('span', 'icon-wrap'), img = h('img', 'icon'); img.src = this.matIcon(m.id); img.alt = ''; img.draggable = false;
        wrap.append(img);
        if (!open) wrap.append(h('span', 'lock'));
        c.append(wrap, info);
        if (open) c.addEventListener('pointerdown', e => this._dragStart(e, m.id, c));
        else c.addEventListener('click', () => { if (this.on.locked()) return; this.on.sfx('deny'); this.nudge(c); });   // mid-brew a tap here only skips
        box.append(c);
        this.cards[m.id] = c;
      }
    }
    this.fitTray();
  }
  // Long words (English, German, Russian…) may not fit the narrow cards: a name shrinks a little first, then takes two
  // lines ("Storm / Crystal", "Blitz-/kristall"); in the landscape tray the magic cards then stack (icon above the
  // name) if a name still does not fit beside its icon; and if a trait word does not fit, the whole tray shows trait
  // icons only (the order note, intro card and bestiary keep the words)
  fitTray() {
    const cards = Object.values(this.cards), names = cards.map(c => c.querySelector('.name'));
    // measured to the sub-pixel: scrollWidth rounds, and half a pixel too wide already shows the ellipsis
    const over = n => { const r = document.createRange(); r.selectNodeContents(n); const t = r.getBoundingClientRect(), b = n.getBoundingClientRect(); return t.width > b.width + 0.1 || t.height > b.height + 1; };
    const fitNames = () => {
      names.forEach(n => { n.style.fontSize = ''; n.classList.remove('two'); });
      for (const n of names.filter(over)) {     // one layout pass, then only the long names
        let fs = parseFloat(getComputedStyle(n).fontSize);
        while (over(n) && fs > 10.5) n.style.fontSize = `${fs -= 0.5}px`;
        if (over(n)) n.classList.add('two');
        while (over(n) && fs > 9.5) n.style.fontSize = `${fs -= 0.5}px`;     // any overflow left shows the ellipsis
      }
    };
    this.el.tray.classList.remove('icons', 'stack');
    fitNames();
    if (WIDE.matches && names.some(over)) { this.el.tray.classList.add('stack'); fitNames(); }
    if (cards.some(c => [...c.querySelectorAll('.chip')].some(ch => ch.scrollWidth > ch.clientWidth + 1))) this.el.tray.classList.add('icons');
  }
  nudge(el) { el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge'); }
  setPicked(picked) {
    for (const [id, c] of Object.entries(this.cards)) c.classList.toggle('picked', picked.seed === id || picked.magic === id || picked.magic2 === id);
  }
  clearFresh(id) { const c = this.cards[id]; if (c) c.classList.remove('new'); }

  // ------------------------------------------------------------ slots & brew button
  placeLayout(L) {
    const r = this.stageRect();
    this.el.slots.style.top = `${L.slotY - r.top}px`;
    this.el.brew.style.top = `${L.brewY - r.top}px`;
  }
  renderSlots(slots) {
    for (const [kind, el] of Object.entries(this.slotEls)) {
      const id = slots[kind];
      el.querySelector('img')?.remove();
      el.classList.remove('hinted');      // a "leave this out" glow belongs to what was in the slot
      el.classList.toggle('filled', !!id);
      if (id) { const im = h('img'); im.src = this.matIcon(id); im.alt = ''; el.prepend(im); }
    }
  }
  slotCenter(kind) { const r = this.slotEls[kind].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }
  denySlot(kind) { const el = this.slotEls[kind]; el.classList.remove('deny'); void el.offsetWidth; el.classList.add('deny'); }
  setBrew(enabled, visible = true) {
    const b = this.el.brew;
    b.disabled = !enabled; b.hidden = !visible;
    b.textContent = enabled ? t('ui.brew') : t('ui.brew_wait');
  }
  setSlotCount(n) { this.el.slots.classList.toggle('one', n < 2); }
  // hinted ingredients glow on the tray until the next order or brew
  hintCards(ids) { for (const [id, c] of Object.entries(this.cards)) c.classList.toggle('hinted', ids.includes(id)); }
  // the slot whose ingredient the hint says to leave out glows; tapping it takes the ingredient back
  hintSlot(kind) { for (const [k, el] of Object.entries(this.slotEls)) el.classList.toggle('hinted', k === kind); }
  showSlots(on) { this.el.slots.style.opacity = on ? 1 : 0; this.el.slots.style.pointerEvents = on ? '' : 'none'; }

  // icon flies (DOM) from a point to a slot; resolves on arrival
  flyIcon(id, from, to, dur = 300) {
    const im = h('img', 'ghost'); im.src = this.matIcon(id);
    im.style.width = im.style.height = '64px';
    this.el.drag.append(im);
    const mid = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - 60 };
    const anim = im.animate([
      { transform: `translate(${from.x}px,${from.y}px) scale(1)` },
      { transform: `translate(${mid.x}px,${mid.y}px) scale(1.12)`, offset: 0.5 },
      { transform: `translate(${to.x}px,${to.y}px) scale(.84)` }], { duration: dur, easing: 'cubic-bezier(.4,.1,.6,1)', fill: 'forwards' });
    return anim.finished.then(() => im.remove(), () => im.remove());
  }

  // ------------------------------------------------------------ drag & drop (PS-11: spring follow, forgiving drop)
  _dragStart(e, id, card) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;      // right or middle click: no pick-up (the menu is off too)
    if (this.drag && e.isPrimary) this._dragEnd({ pointerId: this.drag.pid }, true);   // a new first touch: the old pointer is gone
    if (this.drag || this.on.locked()) return;
    this.on.unlockAudio();
    const r = card.getBoundingClientRect();
    this.drag = { id, card, pid: e.pointerId, x0: e.clientX, y0: e.clientY, px: e.clientX, py: e.clientY, gx: r.left + r.width / 2, gy: r.top + r.height / 2, moved: false, ghost: null };
    try { card.setPointerCapture(e.pointerId); } catch (_) { /* old browsers */ }
  }
  _dragMove(e) {
    const d = this.drag; if (!d || e.pointerId !== d.pid) return;
    d.px = e.clientX; d.py = e.clientY;
    if (!d.moved && Math.hypot(d.px - d.x0, d.py - d.y0) > 9) {
      d.moved = true;
      d.ghost = h('div', 'ghost'); d.ghost.innerHTML = `<img src="${this.matIcon(d.id)}" alt="">`;
      this.el.drag.append(d.ghost);
      d.card.classList.add('picked');
      this.on.sfx('pick');
    }
    if (d.moved) this._hot(this.on.overDrop(d.px, d.py) && !this.on.inPot(d.id) ? this.on.targetSlot(d.id) : null);
  }
  _hot(kind) { for (const [k, el] of Object.entries(this.slotEls)) el.classList.toggle('hot', k === kind); }
  update(dt) {
    const d = this.drag;
    if (!d || !d.ghost) return;
    const k = 1 - Math.exp(-dt * 32);                      // stiff, critically damped follow while held
    d.gx += (d.px - d.gx) * k; d.gy += (d.py - d.gy - 18) * k;
    const tilt = clamp((d.px - d.gx) * 0.6, -18, 18);
    d.ghost.style.transform = `translate(${d.gx}px,${d.gy}px) rotate(${tilt}deg) scale(1.08)`;
  }
  _dragEnd(e, cancel = false) {
    const d = this.drag; if (!d || e.pointerId !== d.pid) return;
    this.drag = null; this._hot(null);
    if (!d.moved) { if (!cancel) this.on.place(d.id, this.cardCenter(d.id)); return; }
    // dragging one that is already in the pot onto the pot changes nothing (a tap on its card takes it out)
    const over = !cancel && this.on.overDrop(d.px, d.py) && !this.on.inPot(d.id);
    const ghost = d.ghost;
    if (over) { ghost.remove(); this.on.place(d.id, { x: d.gx, y: d.gy }); return; }
    // harmless cancel: fly back to the card, quiet (PS-08)
    this.on.sfx('whoosh');
    const c = this.cardCenter(d.id);
    ghost.animate([{ transform: ghost.style.transform }, { transform: `translate(${c.x}px,${c.y}px) scale(.8)` }], { duration: 220, easing: 'ease-out', fill: 'forwards' })
      .finished.then(() => ghost.remove(), () => ghost.remove());
    this.on.dragCancelled(d.id);
  }
  cardCenter(id) { const r = this.cards[id].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.38 }; }

  // ------------------------------------------------------------ hints, ribbon, verdict
  // The hint / tutorial line goes under the slot row ('slots') or under the brew button ('brew'). Where it does not fit
  // there (short landscape screens, the iOS home bar) it goes above the slot row; it never covers the slots or the button.
  hint(text, spot = 'brew') {
    const el = this.el.hint;
    if (!text) { el.hidden = true; return; }
    el.textContent = text; el.hidden = false;
    const r = this.stageRect(), h = el.offsetHeight, s = this.el.slots.getBoundingClientRect(), b = this.el.brew.getBoundingClientRect();
    const floor = Math.min(r.bottom, window.innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 0)) - 6;
    const under = spot === 'slots' ? s.bottom + 8 : b.bottom + 10;
    const limit = spot === 'slots' && !this.el.brew.hidden ? Math.min(floor, b.top - 4) : floor;
    el.style.top = `${Math.max(r.top + 4, under + h <= limit ? under : s.top - 8 - h) - r.top}px`;
  }
  ribbon(text, sub, y, traits = []) {
    const el = this.el.ribbon;
    if (!text) { el.hidden = true; return; }
    el.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    if (traits.length) { const c = h('div', 'chips'); traits.forEach(tr => c.append(this.chip(tr, { mini: true }))); el.append(c); }
    this.placeRibbon(y);
    el.hidden = false; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  }
  placeRibbon(y) {
    const el = this.el.ribbon, r = this.stageRect();      // over the cauldron column, never wider than it (long names and five traits wrap)
    el.style.left = `${r.left + r.width / 2}px`; el.style.maxWidth = `${r.width - 16}px`; el.style.top = `${y}px`;
  }
  verdict(v) {
    const el = this.el.verdict;
    if (!v) { el.hidden = true; return; }
    el.className = v.ok ? 'win' : 'fail';
    el.innerHTML = `<h2>${esc(v.title)}</h2><p>${esc(v.text)}</p><div class="row"></div>`;
    const row = el.querySelector('.row');
    for (const b of v.buttons) {
      const btn = h('button', `btn${b.primary ? ' primary' : ''}`, esc(b.label));
      btn.addEventListener('click', () => { this.on.sfx('ui'); b.fn(); });
      row.append(btn);
    }
    el.hidden = false;
    this.placeVerdict();
  }
  // never over the creature, placed again after a resize or rotation. Portrait: over the tray, inside the stage
  // column. Landscape (three columns): under the order note when it fits there, else over the tray column (nothing
  // can be brewed while the verdict is up; retry hides it again)
  placeVerdict() {
    const el = this.el.verdict; if (el.hidden) return;
    el.style.top = ''; el.style.bottom = ''; el.style.width = '';
    if (WIDE.matches) {
      const dock = (x0, x1, y0, y1, centre) => {
        el.style.width = `${Math.min(440, x1 - x0)}px`; el.style.left = `${(x0 + x1) / 2}px`;
        const h = el.getBoundingClientRect().height;
        if (h > y1 - y0) return false;
        el.style.top = `${centre ? y0 + (y1 - y0 - h) / 2 : y0}px`;
        return true;
      };
      const note = this.el.order.getBoundingClientRect(), tray = this.el.tray.getBoundingClientRect();
      if (dock(note.left, note.right, note.bottom + 10, window.innerHeight - 12, false) || dock(tray.left, tray.right, tray.top, tray.bottom, true)) return;
      el.style.width = '';
    }
    const r = this.stageRect();
    el.style.left = `${r.left + r.width / 2}px`;
    const vr = el.getBoundingClientRect();
    // landscape with no room in either dock (a long card in a small frame): at the top of the cauldron column, so the
    // creature at its foot stays in view
    const top = WIDE.matches ? r.top + 10 : r.bottom - 26;
    el.style.top = `${Math.max(r.top + 10, Math.min(window.innerHeight - vr.height - 12, top))}px`;
  }
  skip(on) { this.el.skip.hidden = !on; if (on) this.el.skip.textContent = t('ui.skip'); }

  // ------------------------------------------------------------ modal
  openModal(build, { closable = true, onClose = null } = {}) {
    this.modalClosable = closable; this.modalOnClose = onClose; this.modalGen = (this.modalGen || 0) + 1;
    if (this.drag) this._dragEnd({ pointerId: this.drag.pid }, true);     // a card held while a menu opens goes back
    // the lab behind the dialog takes no keys or taps (Tab would otherwise reach the verdict's buttons)
    for (const s of ['#top', '#stage-wrap', '#tray', '#verdict']) $(s).inert = true;
    const card = this.el.card; card.innerHTML = ''; card.scrollTop = 0;
    if (closable) { const x = h('button', 'x', '×'); x.setAttribute('aria-label', t('ui.close')); x.addEventListener('click', () => { this.on.sfx('ui'); this.closeModal(); }); card.append(x); }
    build(card);
    this.el.modal.hidden = false;
    this.on.modal?.(true);
  }
  closeModal() {
    if (this.el.modal.hidden) return;
    this.el.modal.hidden = true; this.el.card.innerHTML = '';
    for (const s of ['#top', '#stage-wrap', '#tray', '#verdict']) $(s).inert = false;
    const cb = this.modalOnClose; this.modalOnClose = null; if (cb) cb();
    this.on.modal?.(false);
  }
  get modalOpen() { return !this.el.modal.hidden; }

  ordersModal(save, current, onPick) {
    this.openModal(card => {
      card.append(h('h2', null, esc(t('ui.orders'))), h('div', 'sub', esc(t('ui.orders_sub', { n: save.data.done.length, total: ORDERS.length }))));
      if (save.data.done.length === ORDERS.length) card.append(h('div', 'sub', esc(t('ui.all_done') + ' ' + t('ui.all_done_sub'))));
      const list = h('div', 'orders-list');
      const open = save.unlockedCount();
      ORDERS.forEach((o, i) => {
        const done = save.isDone(o.id), locked = i >= open, cur = i === current;
        const row = h('button', `ord${done ? ' done' : ''}${locked ? ' locked' : ''}${cur ? ' cur' : ''}`);
        const num = h('span', 'num', String(i + 1));
        const csrc = this.a.src('clients', o.client);
        if (csrc && !locked) { num.style.backgroundImage = `url(${csrc})`; num.style.backgroundSize = 'cover'; num.textContent = ''; }
        const mid = h('div');
        mid.append(h('div', 'nm', esc(locked ? t('ui.locked') : t('client.' + o.client))));
        if (!locked) {
          const cs = h('div', 'cs');
          o.need.forEach(tr => cs.append(this.chip(tr, { mini: true })));
          o.forbid.forEach(tr => cs.append(this.chip(tr, { mini: true, ban: true })));
          mid.append(cs);
        }
        const st = h('span', 'st', locked ? '<span class="lock"></span>' : esc(cur ? t('ui.current') : done ? t('ui.done') : t('ui.play')));
        row.append(num, mid, st);
        row.addEventListener('click', () => { if (locked) { this.on.sfx('deny'); this.nudge(row); return; } this.on.sfx('ui'); this.closeModal(); onPick(i); });
        list.append(row);
      });
      card.append(list);
    });
  }

  settingsModal(s, apply) {
    this.openModal(card => {
      card.append(h('h2', null, esc(t('ui.settings'))));
      const toggle = (key, label) => {
        const row = h('div', 'set-row', `<span>${esc(t(label))}</span>`);
        const b = h('button', `toggle${s[key] ? ' on' : ''}`);
        b.addEventListener('click', () => { s[key] = !s[key]; b.classList.toggle('on', s[key]); apply(key); });
        row.append(b); card.append(row);
      };
      toggle('sfx', 'ui.sound');
      toggle('music', 'ui.music');
      toggle('haptic', 'ui.haptic');
      const lr = h('div', 'set-row', `<span>${esc(t('ui.language'))}</span>`);
      const sel = h('select');
      for (const l of LANGS) { const op = h('option', null, esc(LANG_NAMES[l])); op.value = l; if (l === getLang()) op.selected = true; sel.append(op); }
      sel.addEventListener('change', () => { s.lang = sel.value; apply('lang'); });
      lr.append(sel); card.append(lr);
      const rr = h('div', 'set-row'); const rb = h('button', 'btn', esc(t('ui.reset')));
      rb.addEventListener('click', () => this.confirmReset(apply));
      rr.append(h('span'), rb); card.append(rr);
    });
  }
  confirmReset(apply) {
    this.openModal(card => {
      card.append(h('h2', null, esc(t('ui.reset'))), h('p', null, esc(t('ui.reset_confirm'))));
      const row = h('div', 'row'); row.style.cssText = 'display:flex;gap:10px;justify-content:center;margin-top:8px';
      const no = h('button', 'btn', esc(t('ui.cancel'))), yes = h('button', 'btn primary', esc(t('ui.reset_yes')));
      no.addEventListener('click', () => this.closeModal());
      yes.addEventListener('click', () => { this.closeModal(); apply('reset'); });
      row.append(no, yes); card.append(row);
    });
  }

  infoModal(title, text, onDone) {
    this.openModal(card => {
      card.classList.add('intro');
      card.append(h('h2', null, esc(title)));
      const row = h('div', 'slot-demo');
      row.innerHTML = '<span class="d seed"></span><b>+</b><span class="d magic"></span><b>+</b><span class="d magic new"></span>';
      card.append(row, h('p', null, esc(text)));
      const ok = h('button', 'btn primary', esc(t('ui.got_it')));
      ok.addEventListener('click', () => { this.on.sfx('ui'); this.closeModal(); });
      card.append(ok);
    }, { closable: true, onClose: () => { this.el.card.classList.remove('intro'); onDone(); } });
  }
  introModal(ids, onDone) {
    this.openModal(card => {
      card.classList.add('intro');
      card.append(h('h2', null, esc(t('ui.new_material'))));
      for (const id of ids) {
        const im = h('img', 'big'); im.src = this.matIcon(id); card.append(im);
        card.append(h('h3', null, esc(t('mat.' + id))));
        const chips = h('div', 'chips'); MAT[id].traits.forEach(tr => chips.append(this.chip(tr))); card.append(chips);
        card.append(h('p', null, esc(t(`mat.${id}.intro`))));
      }
      const ok = h('button', 'btn primary', esc(t('ui.got_it')));
      ok.addEventListener('click', () => { this.on.sfx('ui'); this.closeModal(); });
      card.append(ok);
    }, { closable: true, onClose: () => { this.el.card.classList.remove('intro'); onDone(); } });
  }
}
