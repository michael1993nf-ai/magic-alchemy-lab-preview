// Boot: save -> language -> art manifest -> stage + UI + game, then one requestAnimationFrame loop.
// ?perf logs fps and stage redraws every 2 s (PERF-7). The loop pauses work while the page is hidden.
import { setLang, detectLang, t } from './i18n.js';
import { save } from './save.js';
import { Assets } from './assets.js';
import { Sfx } from './audio.js';
import { Stage } from './stage.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { openCodex } from './codex.js';
import { platform } from './platform.js';

const DEV = false;     // tools/build_poki.py sets this to false: no QA hooks, ?perf or ?codex in a portal build
const PERF = DEV && new URLSearchParams(location.search).has('perf');

async function boot() {
  await platform.init();
  save.load();
  await setLang(detectLang(save.data.settings.lang));
  const assets = new Assets();
  await assets.init();
  const sfx = new Sfx();
  sfx.on = save.data.settings.sfx;
  sfx.musicOn = save.data.settings.music !== false;
  sfx.music('lab');       // the lab's loop; it starts with the audio, on the first touch
  const stage = new Stage(document.getElementById('stage'), assets);
  let game = null, menuPaused = false;
  const ui = new UI(assets, {
    sfx: n => sfx.play(n),
    unlockAudio: () => sfx.unlock(),
    locked: () => game.locked(),
    busy: () => game.state === 'brewing' || game.leaving || platform.adActive,
    // a menu pauses play (Poki gameplayStop); closing it resumes play if the player was in the middle of an order
    modal: open => {
      if (open) { if (platform.playing) { platform.stop(); menuPaused = true; } }
      else if (menuPaused) { menuPaused = false; platform.start(); }
    },
    overDrop: (x, y) => game.overDrop(x, y),
    inPot: id => Object.values(game.slots).includes(id),
    targetSlot: id => game.targetSlot(id),
    place: (id, from) => game.place(id, from),
    removeSlot: k => game.removeSlot(k),
    dragCancelled: id => game.dragCancelled(id),
    brew: () => game.brew(),
    openOrders: () => game.openOrders(),
    openCodex: () => game.openCodex(),
    openSettings: () => ui.settingsModal(save.data.settings, async key => {
      if (key === 'sfx') sfx.on = save.data.settings.sfx;
      if (key === 'music') sfx.musicOn = save.data.settings.music;
      if (key === 'reset') { save.reset(); game.sprites = {}; ui.codexBadge(0); game.loadOrder(0); }
      save.write();
      // a language switch redraws the texts in place: the order, its slots, hint and verdict stay as they are
      // (a later pick while this table loads decides instead; a slow table must not close a card opened meanwhile)
      if (key === 'lang') {
        const menu = ui.modalGen;
        if (!(await setLang(save.data.settings.lang))) return;
        ui.applyStatic(); if (ui.modalGen === menu) ui.closeModal(); game.relabel();
      }
    }),
  });
  ui.applyStatic();
  game = new Game({ assets, sfx, stage, ui });
  if (DEV) qaHooks(game, ui, stage);
  stage.resize();
  game.start();
  ui.codexBadge(game.unseen());

  // tapping the stage during a repeat brew skips the animation (the result is already settled); nothing during an ad
  document.getElementById('app').addEventListener('pointerdown', e => {
    if (platform.adActive) return;
    sfx.unlock();
    if (game.state === 'brewing' && !e.target.closest('#bar, #modal')) game.skip();     // anywhere but the menu buttons (the "tap to skip" line sits over the tray)
  });
  document.addEventListener('contextmenu', e => e.preventDefault());     // no browser menu over the game (right click, long press)
  // iOS counts the end of a touch, not its start, as the gesture that may start audio
  document.getElementById('app').addEventListener('pointerup', () => { if (!platform.adActive) sfx.unlock(); });
  const relayout = () => { stage.resize(); game.layout(); stage.render(performance.now()); platform.pill(window.innerHeight > window.innerWidth); };   // draw now: a resize clears the canvas
  // observing the app box also catches size changes that send no window 'resize' (some webviews, emulated viewports);
  // the stage box also changes when the iOS app's WebView reports the safe-area insets only after the first layout
  if (window.ResizeObserver) { const ro = new ResizeObserver(relayout); ro.observe(document.getElementById('app')); ro.observe(document.getElementById('stage-wrap')); }
  else window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', () => setTimeout(relayout, 120));
  document.addEventListener('visibilitychange', () => { if (document.hidden) sfx.suspend(); else sfx.unlock(false); });
  window.addEventListener('pagehide', () => sfx.suspend());
  window.addEventListener('blur', () => sfx.interrupted());

  let last = performance.now(), frames = 0, t0 = last;
  const loop = now => {
    requestAnimationFrame(loop);      // scheduled first: one failing frame must not freeze the game
    const dt = Math.min((now - last) / 1000, 1 / 20) * (window.__timeScale || 1);   // __timeScale: QA slow motion
    last = now;
    if (!document.hidden) {
      ui.update(dt);
      stage.update(dt);
      stage.render(now);
    }
    if (PERF && ++frames && now - t0 > 2000) {
      console.log(`[perf] fps ${(frames * 1000 / (now - t0)).toFixed(1)} redraws ${stage.draws} particles ${stage.fx.p.length}`);
      frames = 0; t0 = now; stage.draws = 0;
    }
  };
  requestAnimationFrame(loop);
  document.getElementById('app').classList.remove('booting');
  setTimeout(() => { document.getElementById('boot').hidden = true; }, 600);   // gone even if the fade never paints
  platform.loaded(); platform.pill(window.innerHeight > window.innerWidth);
  if (DEV && new URLSearchParams(location.search).has('codex')) openCodex(game);
}

// QA hooks (development only, tools/qa_play.js): drive the game from the console
function qaHooks(game, ui, stage) {
  window.__game = game; window.__save = save;
  // Fixed-step driver for QA: background panes get no requestAnimationFrame, so tests advance game time themselves,
  // yielding between steps so the async brew scripts keep moving (studio lesson: qaStep).
  window.__qaStep = async (sec, dt = 1 / 30) => {
    for (let t = 0; t < sec; t += dt) {
      ui.update(dt); stage.update(dt);
      for (let k = 0; k < 6; k++) await Promise.resolve();
    }
    await new Promise(r => setTimeout(r, 0));     // let image loads and other macrotasks land
    stage.dirty = true; stage.render(performance.now() + 1e6);
  };
  // QA capture (dev server only): background + DOM panels as labelled boxes + the stage canvas -> qa/shots/<name>.png
  window.__qaShot = async name => {
    const W = stage.W, H = stage.H, cv = document.createElement('canvas');
    cv.width = Math.round(W * stage.dpr); cv.height = Math.round(H * stage.dpr);
    const ctx = cv.getContext('2d'); ctx.scale(stage.dpr, stage.dpr);
    const bgUrl = getComputedStyle(document.getElementById('bg')).backgroundImage.match(/url\("?(.*?)"?\)/)?.[1];
    const bg = bgUrl && await new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = bgUrl; });
    if (bg) { const k = Math.max(W / bg.width, H / bg.height); ctx.drawImage(bg, (W - bg.width * k) / 2, H - bg.height * k, bg.width * k, bg.height * k); }
    for (const sel of ['#order', '#tray', '#verdict', '#ribbon']) {
      const el = document.querySelector(sel); if (!el || el.hidden) continue;
      const r = el.getBoundingClientRect();
      ctx.fillStyle = sel === '#tray' ? 'rgba(122,69,39,.92)' : 'rgba(255,244,222,.94)'; ctx.fillRect(r.left, r.top, r.width, r.height);
      ctx.fillStyle = '#2a1838'; ctx.font = '600 12px sans-serif';
      (el.innerText || '').split('\n').filter(Boolean).slice(0, 4).forEach((line, i) => ctx.fillText(line.slice(0, 40), r.left + 8, r.top + 18 + i * 16));
    }
    stage.dirty = true; stage.render(performance.now() + 1e6);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(stage.cv, 0, 0);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    await fetch(`/qa-shot/${name}`, { method: 'POST', body: blob });
    return `qa/shots/${name}.png`;
  };
}

// never leave the player on the loading spinner (the art list failed to download, say): offer a reload instead
boot().catch(err => {
  console.error(err);
  const app = document.getElementById('app'), b = document.getElementById('boot');
  app.classList.add('booting'); b.hidden = false;
  b.innerHTML = '<button class="reload"><span></span></button>';
  b.querySelector('button').setAttribute('aria-label', t('ui.retry'));
  b.querySelector('button').addEventListener('click', () => location.reload());
});
