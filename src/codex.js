// Bestiary: every creature brewed so far (also wrong answers), its recipe and traits; unknown ones show a silhouette
// and how many ingredients they take. The grid uses small thumbnails (63 entries); the detail view loads the full
// sheets and plays the idle loop and, on request, the signature act.
import { t } from './i18n.js';
import { CREATURES } from './data.js';
import { save } from './save.js';
import { AnimPlayer } from './assets.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SIG_SFX = { fire: 'fire', shatter: 'shatter', frost: 'frost', flap: 'flap', zap: 'zap', shout: 'shout', petals: 'petals', steam: 'steam', glow: 'glow', glow_peak: 'glow', stomp: 'thud' };

export function openCodex(game) {
  const ui = game.ui;
  const seen = save.data.seenCodex || (save.data.seenCodex = []);
  let stop = null;
  const list = card => {
    if (stop) { stop(); stop = null; }
    card.innerHTML = '';
    const x = h('button', 'x', '×'); x.setAttribute('aria-label', t('ui.close')); x.addEventListener('click', () => { game.sfx.play('ui'); ui.closeModal(); }); card.append(x);
    const n = CREATURES.filter(c => save.data.codex[c.id]).length;
    card.append(h('h2', null, esc(t('ui.codex'))), h('div', 'sub', esc(t('ui.codex_sub', { n, total: CREATURES.length }))));
    const grid = h('div', 'codex-grid');
    for (const c of CREATURES) {
      const known = !!save.data.codex[c.id];
      const cell = h('button', `cx${known ? ' known' : ''}`);
      const pic = h('div', 'pic');
      const src = game.a.creature(c.id)?.thumb;
      if (src) { const im = h('img'); im.src = src; im.alt = ''; im.loading = 'lazy'; pic.append(im); }
      cell.append(pic, h('div', 'nm', esc(known ? t('cr.' + c.id) : t('ui.unknown'))));
      if (!known) cell.append(h('span', 'cnt', '◆'.repeat(1 + c.magics.length)));    // how many ingredients it takes
      if (known && !seen.includes(c.id)) cell.append(h('span', 'new-dot'));
      cell.addEventListener('click', () => { game.sfx.play('ui'); detail(card, c, known); });
      grid.append(cell);
    }
    card.append(grid);
  };
  const detail = (card, c, known) => {
    card.innerHTML = '';
    card.scrollTop = 0;
    const back = h('button', 'x', '‹'); back.addEventListener('click', () => { game.sfx.play('ui'); list(card); }); card.append(back);
    if (known && !seen.includes(c.id)) { seen.push(c.id); save.write(); ui.codexBadge(game.unseen()); }
    const wrap = h('div', 'detail');
    const cv = h('canvas'); cv.width = 400; cv.height = 400;
    const info = h('div');
    info.append(h('h3', null, esc(known ? t('cr.' + c.id) : t('ui.unknown'))));
    if (known) {
      const r = h('div', 'recipe');
      r.innerHTML = [c.seed, ...c.magics].map(m => `<span class="ing"><img src="${game.a.src('materials', m) || game.a.src('ext', m)}" alt=""><b>${esc(t('mat.' + m))}</b></span>`).join('<span class="plus">+</span>');
      info.append(h('div', 'sub', esc(t('ui.recipe'))), r);
      const chips = h('div', 'chips'); c.traits.forEach(tr => chips.append(ui.chip(tr))); info.append(chips);
      info.append(h('p', 'desc', esc(t(`cr.${c.id}.desc`))), h('div', 'sub', esc(t('ui.brewed_n', { n: save.data.codex[c.id].n }))));
      const btn = h('button', 'btn sig', esc(t('ui.play_sig'))); info.append(btn);
      btn.disabled = true;      // until its sheets are in (a slow line): a tap before that would do nothing
      btn.addEventListener('click', () => {
        game.sfx.play('ui');
        player?.play('sig', { onEnd: () => player.play(player.s.cheer ? 'cheer' : 'idle', { onEnd: () => player.play('idle') }), onEvent: ev => SIG_SFX[ev] && game.sfx.play(SIG_SFX[ev]) });
      });
    } else info.append(h('p', 'desc', esc(t('ui.unknown_hint'))));
    wrap.append(cv, info); card.append(wrap);
    let player = null;
    if (!known) {     // silhouette from the thumbnail; no need to load the full sheets
      const src = game.a.creature(c.id)?.thumb;
      if (src) {
        const im = new Image();
        im.onload = () => {
          const ctx = cv.getContext('2d'), k = Math.min(300 / im.width, 300 / im.height);
          ctx.drawImage(im, (400 - im.width * k) / 2, (400 - im.height * k) / 2, im.width * k, im.height * k);
          ctx.globalCompositeOperation = 'source-in'; ctx.fillStyle = '#1b1226'; ctx.fillRect(0, 0, 400, 400);
        };
        im.src = src;
      }
      return;
    }
    game.sprite(c.id).then(sp => {
      if (!sp || !cv.isConnected) return;
      player = new AnimPlayer(sp).play('idle');
      const play = info.querySelector('.btn.sig'); if (play) play.disabled = false;
      const ctx = cv.getContext('2d'), s = (cv.height * 0.6) / sp.meta.bodyH;
      let last = performance.now(), raf = 0, alive = true, shown = '';
      const tick = now => {
        if (!alive || !cv.isConnected) return;
        const dt = Math.min((now - last) / 1000, 0.05); last = now;
        player.update(dt);
        const frame = `${player.name}:${player.k}`;
        if (frame !== shown) {      // redraw only when the visible frame changes (PERF-2), not at the display rate
          shown = frame;
          ctx.clearRect(0, 0, cv.width, cv.height);
          player.draw(ctx, cv.width / 2, cv.height * 0.86 - (player.anim.foot || 0) * s, s);
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      stop = () => { alive = false; cancelAnimationFrame(raf); };
    });
  };
  ui.openModal(list, { onClose: () => { if (stop) stop(); ui.codexBadge(game.unseen()); } });
}
