// Game flow: order -> seed + one or two magic ingredients -> brew -> the creature pops out -> short cutaway to the
// customer's place where it does its thing (customer delighted or furious) -> verdict -> next / retry (+ hints).
// The brew result is saved before any animation (PS-04); skipping only fast-forwards visuals, never the settlement.
// Every await re-checks the attempt token, so switching orders mid-sequence cannot leave a stale result.
import { t } from './i18n.js';
import { ORDERS, MAT, CR, CREATURES, brew as recipe, judge, availableAt, magicSlotsAt } from './data.js';
import { save } from './save.js';
import { flushClock } from './stage.js';
import { Ease, rand } from './core.js';
import { loadImage } from './assets.js';
import { openCodex } from './codex.js';
import { platform } from './platform.js';

const BASE_BREW = '#7a5aa8';
// where a creature's effects come out, in body heights from the feet anchor (u right, v up), and which way it faces
const BODY = {
  lantern: { mouth: [0, -0.62] }, glowpuff: { mouth: [0.05, -1.02] }, ember: { mouth: [-0.18, -0.4] },
  flametail: { mouth: [-0.4, -0.46] }, frostgoo: { mouth: [-0.1, -0.35] }, frostpuff: { mouth: [0.2, -0.6], dir: 1 },
  blazegriffin: { mouth: [-0.25, -0.62] }, phoenixjelly: { mouth: [-0.12, -0.7] }, volcanojelly: { mouth: [0, -0.95] },
  crackerraccoon: { mouth: [0.4, -0.45], dir: 1 }, neoneel: { mouth: [0.15, -0.85] }, hailcloud: { mouth: [0, -0.35] },
  lavadillo: { mouth: [0.42, -0.42], dir: 1 }, kilntoad: { mouth: [0.36, -0.36], dir: 1 }, lavadrake: { mouth: [-0.12, -0.62] },
  thunderanky: { mouth: [-0.34, -0.42] }, incensepot: { mouth: [0, -1] }, geodecrab: { mouth: [0, -0.8] },
};
const DEF_BODY = { mouth: [0, -0.5], dir: -1 };
const AURA = { moss: [255, 246, 150], fire: [255, 170, 80], ice: [200, 240, 255], storm: [255, 240, 120], petal: [255, 200, 190], feather: [240, 250, 255] };
const REACT = { fire: 'react.hot', glow: 'react.bright', cold: 'react.cold', fluffy: 'react.sneeze', soft: 'react.sticky', quiet: 'react.sleepy',
  fly: 'react.fly', active: 'react.wild', electric: 'react.zap', noisy: 'react.loud', fragrant: 'react.perfume', clingy: 'react.cling',
  sturdy: 'react.bonk' };
// What a forbidden trait leaves on the customer in the cutaway (never on the order note: it must stay readable).
// A physical trait lands the creature's own mess sticker (assets/mess/<id>) with its own line (cr.<id>.mess), so every
// creature fails in its own way; fire also blackens the face and a rock bonk raises a bump. The generic stickers are
// the fallback while a mess image is still loading.
const MESSY = new Set(['soft', 'fluffy', 'sturdy', 'fire', 'cold', 'electric', 'fragrant', 'clingy']);
const STAIN = { cold: 'frost', soft: 'goo', fluffy: 'fur' };
// the oops sheet fumbles with the creature's own ingredients (tools/feedback_art.py): frame 3 = first magic,
// frame 4 = second magic or the seed; each gets the matching small sound
const MISHAP_SFX = { moss: 'dim', fire: 'smoke', ice: 'clink', feather: 'flap', storm: 'fizzle', petal: 'wilt', slime: 'squelch', fluff: 'fluff', rock: 'crumble' };
// inside the iOS app (Capacitor, ios-app/) the Haptics plugin drives the Taptic Engine (method from 世界什么样)
let nativeH;
const nativeHaptics = () => {
  if (nativeH === undefined) { const C = window.Capacitor; nativeH = (C?.isNativePlatform?.() && (C.Plugins?.Haptics || C.registerPlugin?.('Haptics'))) || null; }
  return nativeH;
};

export class Game {
  constructor({ assets, sfx, stage, ui }) {
    this.a = assets; this.sfx = sfx; this.stage = stage; this.ui = ui;
    this.slots = { seed: null, magic: null, magic2: null };
    this.last = null;
    this.state = 'idle'; this.token = 0; this.fast = false; this.skippable = false;
    this.sprites = {}; this.messes = {}; this.idx = 0; this.fails = 0; this.hintLevel = 0; this.hintShown = null; this.cutImgs = null;
    this.result = null;     // { v, panel }: the verdict on screen, rebuilt in place when the language changes
  }

  // ------------------------------------------------------------ helpers
  get L() { return this.stage.L; }
  alive(tok) { return tok === this.token; }
  wait(s) { return this.fast ? Promise.resolve() : this.stage.clock.wait(s); }
  tw(target, to, dur, ease = Ease.outQuad) {
    if (this.fast) { Object.assign(target, to); this.stage.dirty = true; return Promise.resolve(); }
    return this.stage.clock.tween(target, to, dur, ease);
  }
  haptic(ms) {
    // PS-09 tiers (ms): 5 / 8 light, 12 medium, 18 heavy, 30 the celebration. The iOS app taps the Taptic Engine;
    // browsers only vibrate() after the player has touched the page (iOS Safari never does)
    if (!save.data.settings.haptic) return;
    try {
      const H = nativeHaptics();
      if (H) { (ms >= 30 ? H.notification({ type: 'SUCCESS' }) : H.impact({ style: ms >= 18 ? 'HEAVY' : ms >= 12 ? 'MEDIUM' : 'LIGHT' }))?.catch?.(() => {}); return; }
      if (navigator.vibrate && !(navigator.userActivation && !navigator.userActivation.hasBeenActive)) navigator.vibrate(ms);
    } catch (_) { /* unsupported */ }
  }
  play(name, o) { if (!this.fast) this.sfx.play(name, o); }
  // a failed load is not kept: the next brew of that creature tries again
  sprite(id) { return this.sprites[id] || (this.sprites[id] = this.a.loadCreature(id).then(sp => { if (!sp) delete this.sprites[id]; return sp; })); }
  // replays of early orders can use everything unlocked so far (it only ever adds correct answers)
  reach() { return Math.max(this.idx, save.unlockedCount() - 1); }
  avail() { return new Set(availableAt(this.reach())); }
  magicSlots() { return magicSlotsAt(this.reach()); }
  magics(s = this.slots) { return [s.magic, s.magic2].filter(Boolean); }
  locked() { return this.state !== 'idle' || this.ui.modalOpen || platform.adActive; }
  overDrop(x, y) {
    const L = this.L; if (!L) return false;
    // forgiving around the pot, but never over the tray or the note: letting go there is a cancel (PS-08)
    const halfW = Math.max(L.potW * 0.8, 170), r = L.r;
    return x > Math.max(r.left, L.cx - halfW) && x < Math.min(r.right, L.cx + halfW) && y > Math.max(r.top, L.slotY - 70) && y < Math.min(r.bottom, L.potBottom + 30);
  }
  layout() {
    const L = this.stage.layout(this.ui.stageRect());
    this.ui.placeLayout(L);
    this.ui.fitTray(); this.ui.fitNote();
    const c = this.stage.cr, cut = this.stage.cut;
    if (c && cut) this.placeInCut(c, cut.rect = this.stage.cutRect());     // rotated during the customer's scene
    else if (c) { c.k = L.crH / c.sprite.meta.bodyH; c.y = L.ground; c.x = L.cx; }
    // what is placed from the layout follows a resize or rotation: the tutorial / hint line and the verdict panel
    if (this.state === 'idle') { if (this.hintShown) this.drawHint(); else this.tutorial(); }
    else if (this.state === 'result') this.ui.placeVerdict();
    if (!this.ui.el.ribbon.hidden) this.ui.placeRibbon(L.r.top + 8);      // a discovery banner shown while the screen turned
  }
  // the creature's spot in the customer's panel
  placeInCut(c, R) { Object.assign(c, { x: R.x + R.w * 0.3, y: R.y + R.h * 0.95, k: (R.h * 0.56) / c.sprite.meta.bodyH }); }
  // the language changed in the settings: redraw every text in place, keeping the slots, the hint and the result
  relabel() {
    const o = ORDERS[this.idx], ui = this.ui, res = this.state === 'result' && this.result;
    ui.renderOrder(o, this.idx, { preview: this.preview });
    ui.renderTray(this.avail(), this.state === 'idle' ? this.slots : {}, this.freshSet());
    ui.progress(save.data.done.length, ORDERS.length);
    if (this.state === 'idle') ui.setBrew(!!(this.slots.seed && this.slots.magic));
    if (res) {
      ui.markConds(res.v); ui.clientFace(o.client, res.v.ok ? 'happy' : 'upset');
      if (res.v.ok) ui.stamp(true);
      ui.verdict(res.panel());
    }
    this.layout();
  }

  // ------------------------------------------------------------ orders
  start() {
    // resume the order being played; if it is already done (closed before pressing "next"), go to the first open one
    const cur = Math.min(save.data.cur, save.unlockedCount() - 1);
    this.loadOrder(save.isDone(ORDERS[cur].id) && save.data.done.length < ORDERS.length ? save.firstOpen() : cur);
  }
  // preview: a one-off try of a later order from the trial card; it records discoveries but never completes the order
  loadOrder(i, { slide = true, preview = false } = {}) {
    this.token++; this.fast = false; flushClock(this.stage.clock);
    this.idx = i; this.preview = preview; this.fails = 0; this.hintLevel = 0; this.hintShown = null;
    if (!preview) { save.data.cur = i; save.write(); }
    const o = ORDERS[i];
    this.slots = { seed: null, magic: null, magic2: null }; this.last = null; this.state = 'idle'; this.result = null;
    const st = this.stage;
    st.cut = null; st.setCreature(null); st.fx.clear(); st.items.length = 0; st.setBrew(BASE_BREW, true);
    Object.assign(st.pot, { dx: 0, dy: 0, sx: 1, sy: 1, glow: 0 }); st.brew.heat = 0; st.aura.a = 0; st.flash.a = 0;
    const ui = this.ui;
    ui.verdict(null); ui.ribbon(null); ui.skip(false); ui.clearStamp(); ui.hintCards([]); ui.hintSlot(null);
    // a slide-out cut short (an order picked from the list mid-"next") must not hold the new note off-screen
    ui.el.order.getAnimations().forEach(a => a.cancel());
    ui.renderOrder(o, i, { preview });
    ui.renderTray(this.avail(), this.slots, this.freshSet());
    ui.setSlotCount(this.magicSlots());
    ui.renderSlots(this.slots); ui.showSlots(true); ui.setBrew(false);
    ui.progress(save.data.done.length, ORDERS.length);
    this.layout();
    this.stage.render(performance.now());
    if (slide) ui.el.order.animate([{ transform: 'translateX(110%) rotate(6deg)' }, { transform: 'translateX(0) rotate(0)' }], { duration: 380, easing: 'cubic-bezier(.2,1.3,.4,1)' });
    this.prepCut(o);
    if (preview) return;
    const newMats = o.unlock.filter(m => !save.data.intro.includes(m));
    const slot2 = this.magicSlots() > 1 && !save.data.slot2Intro;
    const done = () => this.tutorial();
    const slot2Card = () => this.ui.infoModal(t('ui.slot2_title'), t('ui.slot2_text'), () => { save.data.slot2Intro = true; save.write(); done(); });
    if (newMats.length) {
      this.ui.introModal(newMats, () => {
        save.data.intro.push(...newMats); save.write();
        if (slot2) slot2Card(); else done();
      });
    } else if (slot2) slot2Card();
  }
  freshSet() { return new Set(ORDERS[this.idx].unlock.filter(m => !(save.data.used || []).includes(m))); }
  // the customer's place and three faces for the result cutaway
  prepCut(o) {
    const srcs = { bg: this.a.src('loc', o.client), '': this.a.src('clients', o.client), happy: this.a.src('clients_happy', o.client), upset: this.a.src('clients_upset', o.client) };
    const imgs = {};
    this.cutImgs = Promise.all(Object.entries(srcs).map(([k, s]) => (s ? loadImage(s) : Promise.resolve(null)).then(im => { imgs[k] = im; }))).then(() => imgs);
  }

  // first order only: point at the next step
  tutorial() {
    const ui = this.ui;
    if (this.idx !== 0 || save.isDone('o01') || this.state !== 'idle' || ui.modalOpen) { if (!this.hintLevel) ui.hint(null); return; }
    if (!this.slots.seed && !this.slots.magic) ui.hint(t('ui.tut_drag'), 'slots');
    else if (!this.slots.seed || !this.slots.magic) ui.hint(t('ui.tut_magic'), 'slots');
    else ui.hint(t('ui.tut_brew'), 'brew');
  }

  // ------------------------------------------------------------ picking ingredients
  // the slot an ingredient would go to (drag highlight uses the same rule as place())
  targetSlot(id) {
    const s = this.slots;
    if (MAT[id].kind === 'seed') return 'seed';
    if (s.magic === id) return 'magic';
    if (s.magic2 === id) return 'magic2';
    return !s.magic ? 'magic' : this.magicSlots() > 1 ? 'magic2' : 'magic';
  }
  place(id, from) {
    if (this.locked() || !this.avail().has(id)) return;
    this.sfx.unlock();
    const s = this.slots;
    let target;
    if (MAT[id].kind === 'seed') {
      if (s.seed === id) { this.removeSlot('seed'); return; }
      target = 'seed';
    } else {
      if (s.magic === id) { this.removeSlot('magic'); return; }
      if (s.magic2 === id) { this.removeSlot('magic2'); return; }
      target = !s.magic ? 'magic' : this.magicSlots() > 1 ? 'magic2' : 'magic';
    }
    const prev = s[target];
    s[target] = id;
    this.ui.setPicked(s);
    const used = save.data.used || (save.data.used = []);
    if (!used.includes(id)) { used.push(id); save.write(); this.ui.clearFresh(id); }
    if (prev) { this.play('remove'); this.ui.flyIcon(prev, this.ui.slotCenter(target), this.ui.cardCenter(prev), 240); }
    this.ui.flyIcon(id, from, this.ui.slotCenter(target), 260).then(() => {
      if (this.slots[target] !== id || this.state !== 'idle') return;
      this.ui.renderSlots(this.slots);
      this.sfx.play('place', { k: target === 'seed' ? 5 : target === 'magic' ? 7 : 9 });
      this.haptic(8);
      const c = this.ui.slotCenter(target);
      this.stage.fx.splash(c.x, c.y, MAT[id].color, 5, 0.4);
      this.previewBrew();
    });
    this.ui.setBrew(!!(s.seed && s.magic));
    this.tutorial();
    platform.start();        // the first real input of an order is play (Poki gameplayStart; never on load)
  }
  removeSlot(kind) {
    if (this.locked()) return;
    const s = this.slots, id = s[kind];
    if (!id) { this.ui.denySlot(kind); this.sfx.play('deny'); return; }
    s[kind] = null;
    if (kind === 'magic' && s.magic2) { s.magic = s.magic2; s.magic2 = null; }     // keep the first magic slot filled first
    this.ui.renderSlots(s); this.ui.setPicked(s);
    this.sfx.play('remove');
    this.ui.flyIcon(id, this.ui.slotCenter(kind), this.ui.cardCenter(id), 240);
    this.ui.setBrew(!!(s.seed && s.magic));
    this.previewBrew(); this.tutorial();
  }
  dragCancelled() { this.ui.setPicked(this.slots); }
  previewBrew() {
    const s = this.slots, st = this.stage, parts = [s.seed, ...this.magics()].filter(Boolean);
    let col = BASE_BREW;
    for (const p of parts) col = st.mixColor(col, MAT[p].color);
    st.setBrew(col);
    if (s.seed && s.magic) { const c = recipe(s.seed, this.magics()); if (c) { this.sprite(c.id); this.loadMess(c.id); } }   // warm the sheets
  }
  // the creature's mess sticker for the cutaway (small; loaded with its sheets, kept once loaded)
  loadMess(id) {
    const src = this.a.src('mess', id);
    if (!src || id in this.messes) return;
    this.messes[id] = null;
    loadImage(src).then(im => { if (im) this.messes[id] = im; else delete this.messes[id]; }, () => { delete this.messes[id]; });   // failed: the next brew asks again
  }

  // ------------------------------------------------------------ brewing
  async brew() {
    if (this.locked()) return;
    this.sfx.unlock();
    const s = this.slots;
    if (!s.seed || !s.magic) {
      const empty = !s.seed ? 'seed' : 'magic';
      this.ui.denySlot(empty); this.sfx.play('deny');
      return;
    }
    const o = ORDERS[this.idx], magics = this.magics(), cr = recipe(s.seed, magics), v = judge(o, cr);
    const rec = save.recordBrew(cr.id, this.preview ? null : o.id, v.ok);   // PS-04: settle first
    platform.stop();         // the order's play ends here: what follows is a cutscene (Poki: gameplayStop at cutscenes)
    const tok = ++this.token;
    this.state = 'brewing'; this.fast = false; this.last = { ...s }; this.result = null;
    this.skippable = !rec.isNew;
    this.ui.skip(this.skippable);
    this.ui.hint(null); this.ui.hintCards([]); this.ui.hintSlot(null); this.hintShown = null;
    this.ui.codexBadge(this.unseen());
    const st = this.stage, L = this.L, ui = this.ui;
    this.loadMess(cr.id);
    // the sheets were warmed when the slots filled; on a slow line they finish loading while the pot drops and boils
    const spriteLoad = this.sprite(cr.id);

    // 1 ingredients drop from the slots into the pot
    ui.setBrew(false, false);
    const parts = [['seed', s.seed], ['magic', s.magic], ['magic2', s.magic2]].filter(p => p[1]);
    const from = Object.fromEntries(parts.map(([k]) => [k, ui.slotCenter(k)]));
    ui.renderSlots({ seed: null, magic: null, magic2: null }); ui.showSlots(false); ui.setPicked({});
    this.play('whoosh');
    const drops = parts.map(([k, id], i) => st.dropItem(this.a.img['mat.' + id], from[k].x, from[k].y, from[k].w * 0.84, this.fast ? 0 : i * 0.12));
    for (const [i, d] of drops.entries()) {
      if (!this.fast) await d;
      if (!this.alive(tok)) return;
      if (!this.fast) { st.fx.splash(L.liq.x, L.liq.y, MAT[parts[i][1]].color, 10, 0.8); this.play('splash'); this.haptic(5); }
    }
    // 2 boil: the brew turns the creature's colour, the pot rattles
    st.setBrew(cr.tint);
    this.play('brew');
    const shakeStop = this.fast ? null : st.clock.every((dt, age) => {
      const k = Math.min(1, age / 0.5);
      st.pot.dx = Math.sin(age * 47) * 3.2 * k; st.pot.dy = -Math.abs(Math.sin(age * 23)) * 2.5 * k;
      st.pot.sx = 1 + Math.sin(age * 31) * 0.018 * k; st.pot.sy = 1 - Math.sin(age * 31) * 0.022 * k;
      if (Math.random() < dt * 10) st.fx.smoke(L.liq.x + rand(-1, 1) * L.liq.rx * 0.6, L.liq.y - 6, 1, { speed: 20, rise: 60, scale: 0.7, layer: 2, life: 0.8 });
      return false;
    });
    this.tw(st.brew, { heat: 1 }, 0.3); this.tw(st.pot, { glow: 1 }, 0.5);
    await this.wait(0.66);
    // still loading: the pot keeps boiling until it is there; a request that hangs (a stalled phone connection) must not
    // hold the game, so after 8 s the creature comes out in its drawn stand-in, as after a failed load
    const sprite = await Promise.race([spriteLoad, st.clock.wait(8).then(() => null)]);
    if (shakeStop) shakeStop();
    Object.assign(st.pot, { dx: 0, dy: 0 });
    if (!this.alive(tok)) return;

    // 3 burst: the creature pops out of the brew and lands in front of the pot (pop sound on the burst frame, PS-03)
    this.play('pop'); this.haptic(18);
    if (!this.fast) {
      st.cam.shake = 7;
      st.fx.smoke(L.liq.x, L.liq.y - 10, 14, { spread: L.liq.rx * 0.7, speed: 90, scale: 1.3, rise: 50 });
      st.fx.splash(L.liq.x, L.liq.y, cr.tint, 18, 1.1);
      st.fx.ring(L.liq.x, L.liq.y - 10, 10, L.potW * 0.7, '#fff6d8', 0.45, 7);
      st.flash.a = 0.35; this.tw(st.flash, { a: 0 }, 0.35);
    }
    this.tw(st.brew, { heat: 0.12 }, 0.6); this.tw(st.pot, { glow: 0 }, 0.8);
    const c = st.setCreature(sprite, { lift: cr.lift || 0 });
    if (c) {
      const startDy = L.liq.y - L.ground, peak = startDy - L.potH * 0.55;
      Object.assign(c, { dy: startDy, sx: 0.25, sy: 0.25, shadow: 0 });
      st.pot.sy = 0.9; this.tw(st.pot, { sy: 1 }, 0.4, Ease.outElastic);
      await this.tw(c, { dy: peak, sx: 1, sy: 1.08 }, 0.3, Ease.outCubic);
      this.tw(c, { shadow: 1 }, 0.3);
      await this.tw(c, { dy: 0, sy: 1 }, 0.26, Ease.inQuad);
      if (!this.alive(tok)) return;
      this.play('land'); this.haptic(8);
      if (!this.fast) st.fx.smoke(c.x, L.ground, 6, { spread: 40, speed: 60, scale: 0.6, rise: 5, layer: 2 });
      c.sx = 1.2; c.sy = 0.82;
      await this.tw(c, { sx: 1, sy: 1 }, 0.35, Ease.outElastic);
    }
    if (!this.alive(tok)) return;

    // 4 first discovery: a short ceremony (not skippable); the first cancelled pair explains the rule once
    const react = { o, cr, v, hits: new Set() };
    this.lastHits = []; this.lastMess = null;    // what landed on the customer this brew (read by the QA script)
    if (rec.isNew) {
      this.play('discover'); this.sfx.duck(-8, 1.2);      // the music steps back for the new creature
      ui.ribbon(t('ui.new_discovery'), t('cr.' + cr.id), L.r.top + 8, cr.traits);
      if (c) { st.fx.sparkles(c.x, L.ground - L.crH * 0.5, 22, L.crH * 0.7); st.aura.color = [255, 246, 190]; st.aura.a = 0.9; this.tw(st.aura, { a: 0 }, 1.2); }
      await this.wait(1.2);
      if (!this.alive(tok)) return;
      ui.ribbon(null);
    }
    if (cr.cancelled.length && !save.data.cancelTip) {
      save.data.cancelTip = true; save.write();
      const [a, b] = cr.cancelled[0];
      ui.ribbon(t('ui.cancel_tip', { a: t('trait.' + a), b: t('trait.' + b) }), '', L.r.top + 8);
      await this.wait(1.1);
      if (!this.alive(tok)) return;
      ui.ribbon(null);
    }

    // 5 cutaway: the creature at the customer's place does its signature act; the customer reacts
    await this.cutaway(react, tok);
    if (!this.alive(tok)) return;

    // 6 verdict (the state flips to 'result' once the verdict panel is up, so nothing can start in between)
    this.fast = false; this.skippable = false; ui.skip(false);
    ui.markConds(v);
    if (v.ok) { this.fails = 0; await this.celebrate(cr, v, tok, rec); }
    else { this.fails++; this.fail(cr, v); }
    if (this.alive(tok)) this.state = 'result';
  }

  skip() {
    if (!this.skippable || this.state !== 'brewing' || this.fast) return;
    this.fast = true;
    flushClock(this.stage.clock);
    this.stage.fx.clear();      // a fireball still in flight would land after the customer's scene has closed
    for (const it of this.stage.items.splice(0)) it.resolve();
    const c = this.stage.cr;
    if (c && c.player.name === 'sig') c.player.finish();
  }

  // ------------------------------------------------------------ the cutaway at the customer's
  target() {
    const cut = this.stage.cut;
    if (cut) { const R = cut.rect; return { x: R.x + R.w * 0.74, y: R.y + R.h * 0.4 }; }
    return this.ui.orderPoint('corner');
  }
  async cutaway(r, tok) {
    const st = this.stage, c = st.cr, ui = this.ui;
    if (!c || this.fast) { this.outcomeNow(r); return; }
    const imgs = await Promise.race([this.cutImgs, st.clock.wait(0.6).then(() => ({}))]);
    if (!this.alive(tok)) return;
    const R = st.cutRect();
    st.cut = { a: 0, rect: R, imgs: imgs || {}, face: '', shake: 0, bump: 1, stains: [] };
    st.fx.clear();      // the lab's burst smoke must not drift over the customer's place
    const home = { dy: c.dy, lift: c.lift };
    this.placeInCut(c, R);
    Object.assign(c, { dy: 0, lift: Math.min(c.lift, 0.12) });
    this.play('whoosh');
    await this.tw(st.cut, { a: 1 }, 0.2, Ease.outCubic);
    if (!this.alive(tok)) return;
    // the signature act, a little quicker than in the bestiary; its events throw effects at the customer
    await new Promise(res => {
      c.player.speed = 1.3;
      c.player.play('sig', { onEvent: ev => this.onSigEvent(ev, r, tok), onEnd: res });
      if (this.fast) c.player.finish();
    });
    c.player.speed = 1; c.player.play('idle');
    if (!this.alive(tok)) return;
    if (this.fast) { this.outcomeNow(r); } else await this.outcome(r, tok);
    if (!this.alive(tok)) return;
    await this.wait(0.8);
    if (!this.alive(tok)) return;
    await this.tw(st.cut, { a: 0 }, 0.18, Ease.inCubic);
    st.cut = null;
    const L = this.L;     // back in the lab, placed from the current layout (the screen may have turned meanwhile)
    Object.assign(c, home, { x: L.cx, y: L.ground, k: L.crH / c.sprite.meta.bodyH });
    ui.el.app.querySelectorAll('.say').forEach(e => e.remove());
  }
  // the customer's verdict at their place: delighted, or furious with the cause shown on them
  async outcome(r, tok) {
    const st = this.stage, cut = st.cut, c = st.cr, v = r.v, p = this.target();
    const R = cut.rect, line = { x: R.x + 12, y: R.y + 10, w: R.w * 0.62 };
    if (v.ok) {
      cut.face = 'happy'; cut.bump = 1.16; this.tw(cut, { bump: 1 }, 0.4, Ease.outElastic);
      this.ui.clientFace(r.o.client, 'happy');
      this.play('yay'); this.haptic(12);
      st.fx.hearts(p.x, p.y, 8); st.fx.sparkles(p.x, p.y, 12, 70);
      this.clientLine('yes', line);
      return;
    }
    for (const tr of v.violated) {
      if (r.hits.has(tr)) continue;
      this.hit(tr, r);
      await this.wait(0.28);
      if (!this.alive(tok)) return;
    }
    const miss = v.missing[0];
    if (miss && !v.violated.length) {
      // the creature tries and cannot: a short gag at the customer's
      const q = st.crPoint(0, -1.05);
      if (miss === 'fire') { this.play('smoke'); st.fx.smoke(q.x, q.y + 30, 3, { scale: 0.4, speed: 20, rise: 30, color: '#d9d2e6' }); this.sayAt('react.puff', q); }
      else if (miss === 'glow') { st.aura.color = [255, 246, 150]; st.aura.a = 0.35; this.tw(st.aura, { a: 0 }, 0.25); this.sayAt('react.flicker', q); }
      else if (miss === 'fly') {
        await this.tw(c, { dy: -c.sprite.meta.bodyH * c.k * 0.12 }, 0.14); await this.tw(c, { dy: 0 }, 0.13, Ease.inQuad);
        c.sx = 1.3; c.sy = 0.74; this.tw(c, { sx: 1, sy: 1 }, 0.5, Ease.outElastic); this.play('land'); this.sayAt('react.flop', q);
      } else if (miss === 'cold') { st.fx.sweat(q.x, q.y + 20); this.sayAt('react.sweat', q); }
      else if (miss === 'sturdy') {     // not sturdy enough for the job: squashed flat, springs back
        this.play('boing'); c.sx = 1.45; c.sy = 0.5; this.tw(c, { sx: 1, sy: 1 }, 0.6, Ease.outElastic); this.sayAt('react.squash', q);
      }
      else if (miss === 'electric') { st.fx.zap(q.x, q.y + 30, 2, 18); this.play('smoke'); this.sayAt('react.fizzle', q); }
      else { await this.tw(c, { rot: 0.12 }, 0.12); await this.tw(c, { rot: -0.1 }, 0.14); await this.tw(c, { rot: 0 }, 0.12); this.sayAt('react.huh', q); }
      await this.wait(0.3);
      if (!this.alive(tok)) return;
    }
    cut.face = 'upset'; cut.shake = Math.max(cut.shake, 6); cut.bump = 1.12; this.tw(cut, { bump: 1 }, 0.4, Ease.outElastic);
    this.ui.clientFace(r.o.client, 'upset');
    this.play('grumble');
    this.clientLine('no', line);
  }
  // skipped: the same verdict on the customer's face, no animation
  outcomeNow(r) {
    this.lastHits = [...r.v.violated];
    this.ui.clientFace(r.o.client, r.v.ok ? 'happy' : 'upset');
  }
  // a forbidden trait lands on the customer at their place: the creature's own mess sticks to them
  hit(tr, r) {
    if (r.hits.has(tr)) return;
    r.hits.add(tr);
    this.lastHits = [...r.hits];
    const st = this.stage, p = this.target(), cut = st.cut;
    const mess = MESSY.has(tr) && !r.messed;
    if (mess) r.messed = true;
    this.ui.clientFace(r.o.client, 'upset');
    if (cut) {
      cut.face = 'upset'; cut.shake = 9; cut.bump = 1.12; this.tw(cut, { bump: 1 }, 0.4, Ease.outElastic);
      const add = (kind, extra) => { if (!cut.stains.some(x => x.kind === kind)) cut.stains.push({ kind, t: 0, ...extra }); };
      if (tr === 'fire' || tr === 'electric') add('soot');
      if (tr === 'sturdy') add('bump');
      const img = this.messes[r.cr.id];
      if (mess && img) { add('mess', { img, family: r.cr.seed }); this.lastMess = r.cr.id; }
      else if (STAIN[tr] && !cut.stains.some(x => x.kind === 'mess')) add(STAIN[tr]);
    }
    this.haptic(18);
    // one line from the customer per scene (a second one 0.28 s later would cover the first): the creature's own line
    // when its mess lands, otherwise the first reaction
    const own = `cr.${r.cr.id}.mess`, hasOwn = t(own) !== own, ownComing = hasOwn && r.v.violated.some(x => MESSY.has(x));
    if (!r.said && (mess || !ownComing)) { r.said = true; this.sayAt(mess && hasOwn ? own : REACT[tr] || 'react.huh', { x: p.x, y: p.y - 70 }, true); }
    if (this.fast) return;
    const c = st.cr, m = c ? st.crPoint(0, -0.55) : p;
    switch (tr) {
      case 'fire': this.play('burn'); st.fx.smoke(p.x, p.y, 7, { spread: 20, speed: 40, scale: 0.8, rise: 60, color: '#bdb3c9', sprite: 'smoke_grey', layer: 4 }); st.fx.embers(p.x, p.y, 14, 26); break;
      case 'electric': this.play('zap'); st.fx.zap(p.x, p.y, 6, 60); break;
      case 'cold': this.play('freeze'); st.fx.sparkles(p.x, p.y, 12, 60, '#dff7ff'); st.fx.shards(p.x, p.y - 20, 6, 0.6); break;
      case 'soft': this.play('goo'); st.fx.goo(p.x, p.y, 10, CR[r.cr.id].tint); break;
      case 'fluffy': this.play('sneeze'); st.fx.fur(p.x, p.y, 14, 40); break;
      case 'glow': this.play('glow'); st.flash.a = 0.6; this.tw(st.flash, { a: 0 }, 0.5); break;
      case 'quiet': this.play('zzz'); if (c) st.fx.zzz(m.x + 20, m.y - 40); break;
      case 'noisy': this.play('shout'); st.fx.rings(m.x, m.y, p.x > m.x ? 1 : -1); break;
      case 'fragrant': this.play('sneeze'); st.fx.petals(p.x, p.y, 12); break;
      case 'clingy': {
        this.play('boing'); st.fx.hearts(p.x, p.y, 6);
        if (c) { const hx = c.x; this.tw(c, { x: p.x - 40 }, 0.18, Ease.outQuad).then(() => this.tw(c, { x: hx }, 0.3, Ease.inOutSine)); }
        break;
      }
      case 'sturdy': {     // the stone creature bonks the customer: thud, dust, stars
        this.play('thud'); st.cam.shake = Math.max(st.cam.shake, 8);
        st.fx.smoke(p.x, p.y + 40, 4, { spread: 60, speed: 70, scale: 0.42, rise: 8, color: '#d8cfc4', sprite: 'smoke_grey', layer: 4 });   // dust puffs out to the sides, the bump stays visible
        st.fx.sparkles(p.x, p.y - 60, 8, 50, '#ffe867');
        if (c) { const hx = c.x; this.tw(c, { x: p.x - 60, dy: -50 }, 0.16, Ease.outQuad).then(() => this.tw(c, { x: hx, dy: 0 }, 0.3, Ease.inOutSine)); }
        break;
      }
      case 'fly': case 'active': {
        this.play('boing'); st.fx.feathers(p.x, p.y, 5);
        if (c) { const hx = c.x; this.tw(c, { x: p.x - 30, dy: -40 }, 0.16).then(() => this.tw(c, { x: hx, dy: 0 }, 0.3, Ease.inOutSine)); }
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------ signature events
  onSigEvent(ev, r, tok) {
    if (!this.alive(tok)) return;
    const st = this.stage, c = st.cr, b = { ...DEF_BODY, ...(BODY[r.cr.id] || {}) };
    if (!c) return;
    const mouth = st.crPoint(b.mouth[0], b.mouth[1]), body = st.crPoint(0, -0.5), h = c.sprite.meta.bodyH * c.k;
    const tgt = this.target();
    const bad = tr => r.v.violated.includes(tr);
    // a hit a moment after its frame: when skipping it lands at once (on the customer, without the show); otherwise
    // only while the customer's scene is up (after a skip, no late line, thud or lunge in the lab)
    const later = (sec, tr) => (this.fast ? this.hit(tr, r) : st.clock.wait(sec).then(() => { if (this.alive(tok) && st.cut) this.hit(tr, r); }));
    const aura = AURA[r.cr.magics[r.cr.magics.length - 1]] || AURA.moss;
    switch (ev) {
      case 'glow': case 'glow_peak': case 'bloom': {
        this.play('glow');
        st.aura.color = aura; st.aura.r = ev === 'glow_peak' ? 1.25 : 1;
        if (!this.fast) { st.aura.a = 1; this.tw(st.aura, { a: 0.25 }, 0.8); st.fx.sparkles(body.x, body.y, 10, h * 0.6, '#fff3a0'); }
        if (bad('glow')) this.hit('glow', r);
        break;
      }
      case 'fire': {
        this.play(r.cr.id === 'flametail' ? 'sneeze' : 'fire');
        this.haptic(18);
        st.cam.shake = Math.max(st.cam.shake, 5);
        if (this.fast) { if (bad('fire')) this.hit('fire', r); break; }
        st.fx.embers(mouth.x, mouth.y, 10, 16);
        const tx = tgt.x + rand(-10, 10), ty = tgt.y;
        st.fx.fireball(mouth.x + (b.dir || -1) * 20, mouth.y, tx, ty, 0.45, () => {
          if (!this.alive(tok) || !st.cut) return;      // the customer's scene already closed (skipped): nothing to hit
          if (bad('fire')) this.hit('fire', r);
          else { this.play('glow'); st.fx.ring(tx, ty, 6, 80, '#ffd84a', 0.4, 6); st.fx.sparkles(tx, ty, 14, 80, '#ffd84a'); st.fx.embers(tx, ty, 14, 26); }
        });
        break;
      }
      case 'smoke': this.play('smoke'); if (!this.fast) st.fx.smoke(mouth.x, mouth.y, 4, { spread: 8, speed: 30, scale: 0.6, rise: 40, color: '#d9d2e6', sprite: 'smoke_grey' }); break;
      case 'steam': this.play('steam'); if (!this.fast) st.fx.smoke(body.x, body.y - h * 0.3, 10, { spread: h * 0.3, speed: 50, scale: 1, rise: 80, sprite: 'smoke_white' }); break;
      case 'freeze': case 'frozen': this.play('freeze'); if (!this.fast) st.fx.sparkles(body.x, body.y, 8, h * 0.6, '#dff7ff'); break;
      case 'shatter': {
        this.play('shatter'); this.haptic(18); st.cam.shake = Math.max(st.cam.shake, 6);
        if (!this.fast) st.fx.shards(body.x, body.y, 14, 1);
        if (bad('cold')) this.hit('cold', r);
        break;
      }
      case 'frost': {
        this.play('frost');
        if (!this.fast) st.fx.frostBreath(mouth.x, mouth.y, tgt.x > mouth.x ? 1 : -1, 8);
        if (bad('cold')) later(0.3, 'cold');
        break;
      }
      case 'zap': case 'charge': {
        this.play('zap');
        if (!this.fast) st.fx.zap(body.x, body.y, ev === 'zap' ? 6 : 3, h * 0.55);
        if (ev === 'zap' && bad('electric')) later(0.15, 'electric');
        break;
      }
      case 'shout': {
        this.play('shout');
        if (!this.fast) st.fx.rings(mouth.x, mouth.y, tgt.x > mouth.x ? 1 : -1);
        if (bad('noisy')) later(0.2, 'noisy');
        break;
      }
      case 'petals': case 'sneeze': {
        this.play(ev === 'sneeze' ? 'sneeze' : 'petals');
        if (!this.fast) { st.fx.petals(body.x, body.y, 12); st.fx.hearts(body.x, body.y - h * 0.2, 4); }
        if (bad('fragrant')) later(0.25, 'fragrant');
        else if (bad('clingy')) later(0.25, 'clingy');
        break;
      }
      case 'takeoff': this.play('takeoff'); if (!this.fast) this.tw(c, { dy: -h * 0.3 }, 0.22, Ease.outCubic); break;
      case 'flap': this.play('flap'); if (!this.fast) { st.fx.feathers(body.x, body.y + c.dy, 2); this.tw(c, { dy: -h * rand(0.26, 0.4) }, 0.16, Ease.inOutSine); } break;
      case 'land': this.tw(c, { dy: 0 }, 0.14, Ease.inQuad).then(() => { this.play('land'); c.sx = 1.15; c.sy = 0.86; this.tw(c, { sx: 1, sy: 1 }, 0.35, Ease.outElastic); }); break;
      case 'stomp': {     // the rock family's beat: a heavy landing or stamp, dust at the feet (hoverers touch down)
        const hover = c.lift;
        (c.dy < -2 || hover > 0.02 ? this.tw(c, { dy: 0, lift: 0 }, 0.1, Ease.inQuad) : Promise.resolve()).then(() => {
          if (!this.alive(tok)) return;
          if (hover > 0.02) st.clock.wait(0.45).then(() => { if (this.alive(tok)) this.tw(c, { lift: hover }, 0.3, Ease.inOutSine); });
          this.play('thud'); this.haptic(18); st.cam.shake = Math.max(st.cam.shake, 6);
          const f = st.crPoint(0, 0);
          if (!this.fast) st.fx.smoke(f.x, f.y, 6, { spread: h * 0.4, speed: 60, scale: 0.6, rise: 8, color: '#d8cfc4', sprite: 'smoke_grey', layer: 2 });
          c.sx = 1.12; c.sy = 0.9; this.tw(c, { sx: 1, sy: 1 }, 0.3, Ease.outElastic);
          if (bad('sturdy')) later(0.12, 'sturdy');
        });
        break;
      }
      default: break;
    }
  }
  sayAt(key, p, client = false) {
    if (this.fast) return;
    const el = document.createElement('div');
    el.className = `say${client ? ' client' : ''}`; el.textContent = t(key);
    this.ui.el.app.append(el);
    // centred on its spot, but never past a screen edge (the customer stands right of centre; long lines wrap)
    const half = el.offsetWidth / 2, W = this.ui.el.app.clientWidth;
    el.style.left = `${Math.max(half + 6, Math.min(W - half - 6, p.x))}px`; el.style.top = `${p.y}px`;
    el.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 }, { transform: 'translate(-50%,-100%) scale(1.05)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%,-110%) scale(1)', opacity: 1, offset: 0.8 }, { transform: 'translate(-50%,-130%) scale(.9)', opacity: 0 }],
      { duration: 1300, easing: 'ease-out', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
  }

  // ------------------------------------------------------------ outcomes
  feedback(cr, v) {
    const ph = (tr, k) => t(`trait.${tr}.${k}`);
    const good = v.met.map(tr => ph(tr, 'has')).join(t('fb.join_good'));
    const bad = [...v.missing.map(tr => ph(tr, 'lacks')), ...v.violated.map(tr => ph(tr, 'has'))].join(t('fb.join_bad'));
    if (v.ok) return t('fb.ok', { good });
    let s = good ? t('fb.mixed', { good, bad }) : t('fb.bad', { bad });
    // a needed trait was there but cancelled by its opposite: say so, that is the lesson
    const lost = cr.cancelled.find(([a, b]) => v.missing.includes(a) || v.missing.includes(b));
    if (lost) s += t('fb.cancel', { a: t('trait.' + lost[0]), b: t('trait.' + lost[1]) });
    return s;
  }
  // play a one-shot reaction sheet (cheer / oops) if this creature has one; resolves when it ends
  react(name, onEvent) {
    const c = this.stage.cr;
    if (!c || !c.sprite[name]) return null;
    return new Promise(resolve => c.player.play(name, { onEvent, onEnd: () => { c.player.play('idle'); resolve(); } }));
  }
  async celebrate(cr, v, tok, rec) {
    const st = this.stage, ui = this.ui, c = st.cr, L = this.L;
    const stamp = () => { ui.stamp(true); ui.clientFace(ORDERS[this.idx].client, 'happy'); this.sfx.play('stamp'); this.haptic(18); };
    // PS-04 celebration frame: sound + haptic + particles together
    const party = () => {
      this.sfx.play('win'); this.sfx.duck(-12, 2); this.haptic(30);      // PS-01 / PS-04: music ducked under the win
      const p = ui.orderPoint('center');
      st.fx.confetti(p.x, p.y, 80, 70);
      if (c) st.fx.sparkles(c.x, L.ground - L.crH * 0.5, 16, L.crH * 0.7);
      ui.progress(save.data.done.length, ORDERS.length);
    };
    const cheer = this.react('cheer', ev => { if (ev === 'hop') stamp(); if (ev === 'land') party(); });
    if (cheer) {
      // the cheer sheet carries the beats: stamp on the jump, the party on the landing
      await Promise.race([cheer, this.stage.clock.wait(2.5)]);
      if (!this.alive(tok)) return;
      if (!ui.el.order.querySelector('.stamp')?.getAnimations().length) { stamp(); party(); }
    } else {
      if (c) { await this.tw(c, { dy: -L.crH * 0.12, sy: 1.08 }, 0.16, Ease.outQuad); await this.tw(c, { dy: 0, sy: 1 }, 0.2, Ease.inQuad); }
      if (!this.alive(tok)) return;
      stamp();
      await this.wait(0.2);
      if (!this.alive(tok)) return;
      party();
    }
    await this.wait(0.35);
    if (!this.alive(tok)) return;
    if (this.preview) {
      this.showVerdict(v, () => ({ ok: true, title: t('ui.preview_done'), text: this.feedback(cr, v),
        buttons: [{ label: t('ui.back_to_main'), primary: true, fn: () => this.loadOrder(save.firstOpen()) }, { label: t('ui.codex'), fn: () => openCodex(this) }] }));
      return;
    }
    // end of the 3-order trial: a summary card, plus a peek at the "No" orders that only start at order 8
    if (rec.completed && this.idx === 2) {
      const n = CREATURES.filter(c2 => save.data.codex[c2.id]).length;
      this.showVerdict(v, () => ({ ok: true, title: t('ui.trial_done'), text: t('ui.trial_done_text', { n }),
        buttons: [{ label: t('ui.continue_next'), primary: true, fn: () => this.next() }, { label: t('ui.try_forbid'), fn: () => this.peek(7) }] }));
      return;
    }
    const last = this.idx >= ORDERS.length - 1;
    const allDone = save.data.done.length === ORDERS.length;
    this.showVerdict(v, () => {
      const buttons = [];
      if (!last) buttons.push({ label: t('ui.next'), primary: true, fn: () => this.next() });
      else buttons.push({ label: t('ui.orders'), primary: true, fn: () => this.ui.ordersModal(save, this.idx, i => this.loadOrder(i)) });
      buttons.push({ label: t('ui.codex'), fn: () => openCodex(this) });
      return { ok: true, title: allDone && rec.completed ? t('ui.all_done') : t('ui.order_done'), text: this.feedback(cr, v), buttons };
    });
  }
  // the verdict panel is kept as a builder so a language switch can redraw it in place
  showVerdict(v, panel) { this.result = { v, panel }; this.ui.verdict(panel()); platform.stop(); }   // the order's play pauses here
  fail(cr, v) {
    this.sfx.play('fail'); this.haptic(12);
    this.ui.clientFace(ORDERS[this.idx].client, 'upset');
    // the creature looks sheepish while the player reads why
    this.react('oops', ev => {
      if (ev === 'sweat' || ev === 'mishap') { const p = this.stage.crPoint(0.25, -0.9); this.stage.fx.sweat(p.x, p.y); }
      if (ev === 'mishap') this.play(MISHAP_SFX[cr.magics[0]]);
      if (ev === 'mishap2') this.play(MISHAP_SFX[cr.magics[1] || cr.seed]);
    });
    this.showVerdict(v, () => {
      const buttons = [{ label: t('ui.retry'), primary: true, fn: () => this.retry() }];
      // stuck? from the second miss a hint is one tap away; from the third it comes by itself on retry
      if (this.fails >= 2 && this.hintLevel < 2) buttons.push({ label: t('ui.hint_btn'), fn: () => this.retry(true) });
      return { ok: false, title: t('ui.not_match'), text: this.feedback(cr, v), buttons };
    });
  }
  // the customer's own line (order.<id>.yes / .no)
  clientLine(kind, pos) {
    const key = `order.${ORDERS[this.idx].id}.${kind}`, txt = t(key);
    if (txt !== key) this.ui.clientLine(txt, kind === 'yes', pos);
  }
  // from a tap on the verdict until the next order or the retry (the creature leaving, Poki's break) the menus wait and
  // a language switch must not draw the verdict again: its buttons would start a second break
  get leaving() { return this.state === 'result' && !this.result; }
  async peek(i) {
    const tok = ++this.token;
    this.ui.verdict(null); this.result = null;
    await this.creatureLeaves(tok, true);
    if (this.alive(tok)) this.loadOrder(i, { preview: true });
  }
  async retry(askHint = false) {
    const tok = ++this.token, st = this.stage, ui = this.ui;
    ui.verdict(null); this.result = null; ui.clearMarks(); ui.clientFace(ORDERS[this.idx].client, '');
    await this.creatureLeaves(tok);
    if (!this.alive(tok)) return;
    await platform.ad(this.sfx);      // heading back into play: Poki may show an ad here (it decides how often)
    if (!this.alive(tok)) return;
    // keep the last ingredients in the slots so the player can swap just one
    this.state = 'idle';
    platform.start();
    this.slots = { ...this.last };
    st.setBrew(BASE_BREW);
    ui.renderSlots(this.slots); ui.setPicked(this.slots); ui.showSlots(true); ui.setBrew(true);
    this.previewBrew();
    const want = askHint ? this.hintLevel + 1 : this.fails >= 5 ? 2 : this.fails >= 3 ? 1 : 0;
    if (want > this.hintLevel) this.showHint(Math.min(2, want));
  }
  // Hints come from a real solution: the correct recipe closest to what the player just tried.
  showHint(level) {
    this.hintLevel = level;
    const o = ORDERS[this.idx], avail = this.avail(), n = this.magicSlots();
    const sols = CREATURES.filter(c => avail.has(c.seed) && c.magics.length <= n && c.magics.every(m => avail.has(m)) && judge(o, c).ok);
    if (!sols.length) return;
    const tried = new Set([this.last?.seed, this.last?.magic, this.last?.magic2].filter(Boolean));
    const score = c => [c.seed, ...c.magics].filter(m => tried.has(m)).length - c.magics.length * 0.01;
    const best = [...sols].sort((a, b) => score(b) - score(a))[0];
    const parts = [best.seed, ...best.magics], missing = parts.find(m => !tried.has(m));
    // level 1 names one ingredient: the first one the last try lacked, or, when the answer is the last try minus
    // something, the one to leave out (it is still in its slot: retry keeps the last ingredients)
    const drop = !missing && [...tried].find(m => !parts.includes(m));
    this.hintShown = level > 1 ? { add: parts } : missing ? { add: [missing] } : drop ? { drop } : { add: [parts[0]] };
    this.drawHint();
    this.play('glow');
  }
  // the hint line and the glowing cards or slot (drawn again after a resize or a language switch)
  drawHint() {
    const h = this.hintShown, ui = this.ui;
    if (h.drop) {
      ui.hintCards([]); ui.hintSlot(Object.keys(this.slots).find(k => this.slots[k] === h.drop) || null);
      ui.hint(t('ui.hint_drop', { m: t('mat.' + h.drop) }), 'brew');
      return;
    }
    ui.hintSlot(null); ui.hintCards(h.add);
    ui.hint(this.hintLevel === 1 ? t('ui.hint1', { m: t('mat.' + h.add[0]) }) : t('ui.hint2', { recipe: h.add.map(m => t('mat.' + m)).join(t('ui.plus')) }), 'brew');
  }
  async next() {
    const tok = ++this.token, ui = this.ui;
    ui.verdict(null); this.result = null;
    // deliver: the creature hops onto the note and the note slides away with it
    await this.creatureLeaves(tok, true);
    if (!this.alive(tok)) return;
    // the note slides out (CSS animation timeline; the clock wait is a fallback when frames are throttled)
    const out = ui.el.order.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-115%) rotate(-6deg)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
    await Promise.race([out.finished.catch(() => {}), this.stage.clock.wait(0.3)]);
    if (!this.alive(tok)) return;
    await platform.ad(this.sfx);      // a natural break between orders (Poki decides whether an ad plays)
    if (!this.alive(tok)) return;
    // on to the next order not done yet: after a replay of an early order, or with a save from before orders were
    // added in between, the plain next one may already be done
    const after = ORDERS.findIndex((o, i) => i > this.idx && !save.isDone(o.id));
    this.loadOrder(after >= 0 ? after : save.data.done.length < ORDERS.length ? save.firstOpen() : Math.min(this.idx + 1, ORDERS.length - 1));
  }
  async creatureLeaves(tok, toCard = false) {
    const st = this.stage, c = st.cr; if (!c) return;
    this.play('whoosh');
    const target = toCard ? this.ui.orderPoint('center') : this.bookPoint();
    const dx = target.x - c.x, dy = target.y - c.y;
    await this.tw(c, { x: c.x + dx, dy: dy, sx: 0.18, sy: 0.18, shadow: 0, rot: toCard ? 0 : 0.6 }, 0.42, Ease.inCubic);
    if (!this.alive(tok)) return;
    st.fx.sparkles(target.x, target.y, 8, 24);
    if (!toCard) this.play('place', { k: 9 });
    st.setCreature(null);
  }
  bookPoint() { const r = document.querySelector('#btn-codex').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  unseen() { return Object.keys(save.data.codex).filter(id => !(save.data.seenCodex || []).includes(id)).length; }

  // ------------------------------------------------------------ menus
  openOrders() { if (this.state === 'brewing') return; this.ui.ordersModal(save, this.idx, i => this.loadOrder(i)); }
  openCodex() { if (this.state === 'brewing') return; openCodex(this); }
}
