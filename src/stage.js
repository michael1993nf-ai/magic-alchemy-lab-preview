// The stage canvas: cauldron + brew, the creature, and every particle. One full-screen canvas above the order
// card and tray (pointer-events: none), so a fireball can fly onto the order note.
// PERF: redraws only while something moves; ambient-only motion (bubbles, idle loop) is capped at 20 fps;
// nothing runs while the page is hidden.
import { Clock, Ease, clamp, lerp, rand } from './core.js';
import { FX } from './fx.js';
import { AnimPlayer } from './assets.js';

// liquid ellipse inside assets/props/cauldron.webp, as fractions of the image (measured by tools, see docs/ART_DIRECTION.md)
const LIQ = { cx: 0.4979, cy: 0.1467, rx: 0.3215, ry: 0.0836 };
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb = (c, k = 1) => `rgb(${c.map(v => clamp(Math.round(v * k), 0, 255)).join(',')})`;
const AMBIENT_DT = 1 / 20;
// Safari < 16 has no roundRect
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
  };
}

export function flushClock(clock) {
  const tws = clock.tweens.splice(0), ws = clock.waits.splice(0);
  for (const tw of tws) { for (const k in tw.to) tw.target[k] = tw.to[k]; tw.resolve(); }
  for (const w of ws) w.resolve();
}

export class Stage {
  constructor(canvas, assets) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.a = assets;
    this.clock = new Clock(); this.fx = new FX(assets);
    this.brew = { c: [118, 92, 168], target: [118, 92, 168], heat: 0, swirl: 0 };
    this.pot = { dx: 0, dy: 0, sx: 1, sy: 1, glow: 0 };
    this.cam = { shake: 0 };
    this.cr = null;
    this.aura = { a: 0, color: [255, 240, 140], r: 1 };
    this.flash = { a: 0 };
    this.items = [];                 // ingredient icons flying into the pot
    this.cut = null;                 // result cutaway at the customer's place: { a, rect, imgs, face, shake, bump }
    this.L = null; this.dpr = 1; this.hot = 0; this.lastDraw = 0; this.dirty = true; this.bubbleT = 0;
    this.draws = 0;
  }

  // ------------------------------------------------------------- layout
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4.2e6 / (w * h)));
    this.dpr = dpr; this.W = w; this.H = h;
    this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
    this.dirty = true;
  }
  layout(r) {
    const potImg = this.a.img['prop.cauldron'];
    const asp = potImg ? potImg.height / potImg.width : 0.88;
    const w = r.width, h = r.height;
    const potW = clamp(Math.min(w * 0.6, (h * 0.5) / asp, 380), 110, 380), potH = potW * asp;
    const bottom = r.bottom - Math.max(8, h * 0.035);
    const left = r.left + w / 2 - potW / 2, top = bottom - potH;
    this.L = {
      r, cx: r.left + w / 2, potW, potH, potTop: top, potBottom: bottom, potLeft: left,
      liq: { x: left + LIQ.cx * potW, y: top + LIQ.cy * potH, rx: LIQ.rx * potW, ry: LIQ.ry * potH },
      crH: clamp(Math.min(potH * 1.08, h * 0.64), 120, 340), ground: bottom - potH * 0.01,
      slotY: Math.max(r.top + 40, top - 44), brewY: top + potH * 0.6,
    };
    if (this.cr && !this.cut) this.cr.x = this.L.cx;      // in the cutaway the game places it inside the panel
    this.dirty = true;
    return this.L;
  }

  // the cutaway panel: a framed shot of the customer's place over the dimmed lab
  cutRect() {
    const W = this.W, H = this.H, portrait = H > W * 1.1;
    const w = portrait ? W - 20 : Math.min(W * 0.56, 760);
    const h = Math.min(w * (portrait ? 0.9 : 0.64), H * (portrait ? 0.5 : 0.7));
    return { x: (W - w) / 2, y: portrait ? Math.max(H * 0.16, 70) : (H - h) / 2, w, h };
  }

  // ------------------------------------------------------------- brew
  setBrew(hexColor, instant = false) {
    this.brew.target = hex(hexColor);
    if (instant) this.brew.c = this.brew.target.slice();
    this.wake(1);
  }
  mixColor(a, b) { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round((v + y[i]) / 2).toString(16).padStart(2, '0')).join(''); }
  wake(sec) { this.hot = Math.max(this.hot, sec); this.dirty = true; }

  // an ingredient icon arcs from (x, y) into the brew; resolves when it touches the surface
  dropItem(img, x, y, size, delay = 0) {
    return new Promise(resolve => {
      const L = this.L, it = { img, x, y, size, rot: 0, s: 1, t: -delay, x0: x, y0: y, x1: L.liq.x + rand(-0.25, 0.25) * L.liq.rx, y1: L.liq.y, dur: 0.42, resolve };
      this.items.push(it); this.wake(1);
    });
  }

  // ------------------------------------------------------------- creature
  setCreature(sprite, { lift = 0 } = {}) {
    if (!sprite) { this.cr = null; this.dirty = true; return null; }
    const L = this.L;
    // lift: floating creatures hover this many body heights above the counter
    this.cr = { sprite, player: new AnimPlayer(sprite).play('idle'), x: L.cx, y: L.ground, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, k: L.crH / sprite.meta.bodyH, shadow: 1, lift };
    this.dirty = true;
    return this.cr;
  }
  // body-relative point (u, v in body heights from the feet anchor; u>0 right, v<0 up) in screen px
  crPoint(u, v) {
    const c = this.cr; if (!c) return { x: this.L.cx, y: this.L.potTop };
    const h = c.sprite.meta.bodyH * c.k;
    return { x: c.x + u * h * c.sx, y: c.y + c.dy - c.lift * h + v * h * c.sy };
  }

  // ------------------------------------------------------------- loop
  update(dt) {
    this.clock.update(dt);
    if (this.clock.busy) this.wake(0.1);
    const b = this.brew;
    for (let i = 0; i < 3; i++) b.c[i] = lerp(b.c[i], b.target[i], 1 - Math.exp(-dt * 3));
    b.swirl += dt * (0.6 + b.heat * 5);
    // bubbles: a slow ambient simmer, a rolling boil while brewing
    this.bubbleT -= dt;
    if (this.bubbleT <= 0 && this.L) {
      const L = this.L;
      this.fx.bubbles(L.liq.x, L.liq.y, L.liq.rx * 0.85, rgb(b.c, 1.25), b.heat > 0.3 ? 2 : 1);
      this.bubbleT = b.heat > 0.3 ? rand(0.03, 0.07) : rand(0.35, 0.8);
      this.dirty = true;
    }
    this.fx.update(dt);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt; if (it.t < 0) continue;
      const p = Math.min(it.t / it.dur, 1), e = Ease.inQuad(p);
      it.x = lerp(it.x0, it.x1, Ease.outQuad(p)); it.y = lerp(it.y0, it.y1, e) - Math.sin(p * Math.PI) * 50;
      it.s = lerp(1, 0.45, e); it.rot = p * 2.2;
      if (p >= 1) { this.items.splice(i, 1); it.resolve(); }
    }
    if (this.cr && this.cr.player.update(dt)) this.dirty = true;
    if (this.cam.shake > 0) { this.cam.shake = Math.max(0, this.cam.shake - dt * 28); this.wake(0.05); }
    if (this.cut) {
      this.cut.shake = Math.max(0, this.cut.shake - dt * 22); this.wake(0.05);
      for (const st of this.cut.stains || []) st.t += dt;
    }
    this.hot = Math.max(0, this.hot - dt);
    if (this.fx.p.some(p => p.layer > 0) || this.items.length || this.aura.a > 0.01 || this.flash.a > 0.01) this.wake(0.05);
  }

  render(now) {
    if (!this.L) return;
    const full = this.hot > 0;
    if (!full && !this.dirty && !this.fx.busy) return;
    if (!full && now - this.lastDraw < AMBIENT_DT * 1000 && !this.dirty) return;
    this.lastDraw = now; this.dirty = false; this.draws++;
    const ctx = this.ctx, d = this.dpr, L = this.L;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    if (this.cam.shake > 0) ctx.translate(rand(-1, 1) * this.cam.shake, rand(-1, 1) * this.cam.shake);
    this._drawPot(ctx, L);
    this.fx.draw(ctx, 0);
    for (const it of this.items) {
      if (it.t < 0 || !it.img) continue;
      const s = it.size * it.s, r = it.img.width / it.img.height;
      ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.rot);
      ctx.drawImage(it.img, -s * r / 2, -s / 2, s * r, s); ctx.restore();
    }
    this.fx.draw(ctx, 1);
    if (this.cut && this.cut.a > 0.01) this._drawCut(ctx);
    if (this.aura.a > 0.01 && this.cr) this._drawAura(ctx);
    if (this.cr) this._drawCreature(ctx);
    this.fx.draw(ctx, 2);
    this.fx.draw(ctx, 3);
    this.fx.draw(ctx, 4);
    if (this.flash.a > 0.01) { ctx.globalAlpha = this.flash.a; ctx.fillStyle = '#fffbe8'; ctx.fillRect(-20, -20, this.W + 40, this.H + 40); ctx.globalAlpha = 1; }
  }

  _drawPot(ctx, L) {
    const img = this.a.img['prop.cauldron'], p = this.pot;
    ctx.save();
    // contact shadow on the counter
    ctx.fillStyle = 'rgba(20,10,30,.35)';
    ctx.beginPath(); ctx.ellipse(L.cx, L.potBottom - 2, L.potW * 0.42, L.potH * 0.06, 0, 0, 7); ctx.fill();
    ctx.translate(L.cx + p.dx, L.potBottom + p.dy); ctx.scale(p.sx, p.sy); ctx.translate(-L.cx, -L.potBottom);
    if (img) ctx.drawImage(img, L.potLeft, L.potTop, L.potW, L.potH);
    // brew surface: drawn over the generated grey liquid so its colour follows the ingredients
    const q = L.liq, b = this.brew;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(q.x, q.y, q.rx, q.ry, 0, 0, 7); ctx.clip();
    const gr = ctx.createRadialGradient(q.x - q.rx * 0.2, q.y - q.ry * 0.3, 2, q.x, q.y, q.rx);
    gr.addColorStop(0, rgb(b.c, 1.35)); gr.addColorStop(0.6, rgb(b.c, 1)); gr.addColorStop(1, rgb(b.c, 0.62));
    ctx.fillStyle = gr; ctx.fillRect(q.x - q.rx, q.y - q.ry, q.rx * 2, q.ry * 2);
    // swirl highlights
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = Math.max(2, q.ry * 0.16); ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a0 = b.swirl + i * 2.1;
      ctx.beginPath(); ctx.ellipse(q.x, q.y, q.rx * (0.3 + i * 0.2), q.ry * (0.3 + i * 0.2), 0, a0, a0 + 1.1); ctx.stroke();
    }
    // inner rim shade
    ctx.strokeStyle = 'rgba(20,10,30,.45)'; ctx.lineWidth = q.ry * 0.5;
    ctx.beginPath(); ctx.ellipse(q.x, q.y + q.ry * 0.18, q.rx * 1.02, q.ry * 1.05, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    ctx.restore();
    if (p.glow > 0.01) {        // light thrown up by a hot brew
      ctx.globalCompositeOperation = 'lighter';
      const g2 = ctx.createRadialGradient(q.x, q.y, 2, q.x, q.y - q.ry, q.rx * 1.5);
      g2.addColorStop(0, rgb(b.c, 1.2).replace('rgb', 'rgba').replace(')', `,${0.55 * p.glow})`)); g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2; ctx.fillRect(q.x - q.rx * 1.6, q.y - q.rx * 1.6, q.rx * 3.2, q.rx * 2.2);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }

  _drawCut(ctx) {
    const c = this.cut, R = c.rect, a = c.a, im = c.imgs || {};
    ctx.save();
    ctx.fillStyle = `rgba(16,8,26,${0.6 * a})`; ctx.fillRect(-20, -20, this.W + 40, this.H + 40);
    const cx = R.x + R.w / 2, cy = R.y + R.h / 2, s = 0.86 + 0.14 * a;
    ctx.globalAlpha = Math.min(1, a * 1.5);
    ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
    const path = () => { ctx.beginPath(); ctx.roundRect(R.x, R.y, R.w, R.h, 22); };
    ctx.save(); path(); ctx.clip();
    ctx.fillStyle = '#3b2a4e'; ctx.fillRect(R.x, R.y, R.w, R.h);
    if (im.bg) {   // cover, keep the floor in view
      const k = Math.max(R.w / im.bg.width, R.h / im.bg.height), w = im.bg.width * k, h = im.bg.height * k;
      ctx.drawImage(im.bg, R.x + (R.w - w) / 2, R.y + R.h - h, w, h);
    }
    const face = im[c.face] || im[''];
    if (face) {    // the customer, bottom right; shakes when upset, bounces when the face changes
      const h = R.h * 0.8, w = face.width * h / face.height, sh = c.shake > 0 ? Math.sin(performance.now() * 0.06) * c.shake : 0;
      ctx.save(); ctx.translate(R.x + R.w * 0.74 + sh, R.y + R.h + 4); ctx.scale(c.bump, c.bump);
      const soot = c.stains?.find(x => x.kind === 'soot');
      ctx.drawImage(soot ? this._sooted(face, soot) : face, -w / 2, -h, w, h);
      // the mess sticks to the customer and shakes with them; a bump goes last so the rubble never hides it
      for (const st of (c.stains || []).filter(x => x.kind !== 'soot').sort((a, b) => (a.kind === 'bump') - (b.kind === 'bump'))) this._drawStain(ctx, st, w, h);
      ctx.restore();
    }
    ctx.restore();
    path(); ctx.lineWidth = 5; ctx.strokeStyle = '#2a1838'; ctx.stroke();
    ctx.restore();
  }

  // soot darkens only the customer, never the scenery behind them: it is composited onto a copy of the portrait
  _sooted(face, st) {
    const cv = this._soot || (this._soot = document.createElement('canvas'));
    if (cv.width !== face.width || cv.height !== face.height) { cv.width = face.width; cv.height = face.height; }
    const o = cv.getContext('2d'), W = face.width, H = face.height, k = Math.min(1, st.t / 0.2);
    o.globalCompositeOperation = 'source-over'; o.clearRect(0, 0, W, H); o.drawImage(face, 0, 0);
    o.globalCompositeOperation = 'source-atop';
    // [x from centre, y up from the feet, radius, strength] in portrait units: a dark wash over the face plus a few smudges
    for (const [x, y, r, a] of [[0, 0.64, 0.34, 0.5], [-0.15, 0.68, 0.12, 0.75], [0.13, 0.6, 0.1, 0.7], [0.02, 0.8, 0.13, 0.7], [-0.2, 0.5, 0.08, 0.6], [0.22, 0.74, 0.07, 0.6]]) {
      const cx = W / 2 + x * W, cy = H - y * H, rr = r * W * (0.7 + 0.3 * k);
      const g = o.createRadialGradient(cx, cy, 0, cx, cy, rr);
      g.addColorStop(0, `rgba(38,28,44,${a * k})`); g.addColorStop(0.6, `rgba(38,28,44,${a * k * 0.7})`); g.addColorStop(1, 'rgba(38,28,44,0)');
      o.fillStyle = g; o.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    }
    return cv;
  }

  // Stains in the customer's portrait space (feet at 0, head at -h), popping in. 'mess' = the creature's own sticker,
  // placed by family (goo drips over the head, fur clumps on head and shoulder, rubble sits on top); 'bump' = a rock
  // bonk: a lump with stars circling it; goo / fur / frost = the generic stickers while a mess image is still loading.
  _drawStain(ctx, st, w, h) {
    const k = Math.min(1, st.t / 0.18), pop = k < 1 ? 0.6 + 0.4 * k + 0.25 * Math.sin(k * Math.PI) : 1;
    if (st.kind === 'bump') { this._drawBump(ctx, st, w, h, k, pop); return; }
    const img = st.img || this.a.img['decal.' + st.kind];
    if (!img) return;
    // [x from centre, y up from the feet, width, rotation, pin: 0 = hangs from its top edge, 1 = sits on its bottom edge]
    // kept off the eyes and mouth so the angry face still reads
    const PIECES = {
      goo: [[-0.06, 0.93, 0.52, -0.08, 0.3]], fur: [[-0.27, 0.3, 0.36, -0.35, 0.3], [0.24, 0.9, 0.28, 0.5, 0.3]], frost: [[0, 0.95, 0.62, 0, 0.3]],
      slime: [[-0.04, 0.9, 0.5, -0.06, 0.32]], fluff: [[0.04, 0.9, 0.44, 0.1, 0.45], [-0.3, 0.3, 0.3, -0.4, 0.5]], rock: [[0.02, 0.86, 0.42, 0.06, 0.78]],
    };
    ctx.save(); ctx.globalAlpha *= k;
    for (const [x, y, sw, rot, pin] of PIECES[st.kind === 'mess' ? st.family : st.kind] || []) {
      const iw = sw * w * pop, ih = iw * img.height / img.width;
      ctx.save(); ctx.translate(x * w, -y * h); ctx.rotate(rot);
      ctx.drawImage(img, -iw / 2, -ih * pin, iw, ih);
      ctx.restore();
    }
    ctx.restore();
  }
  _drawBump(ctx, st, w, h, k, pop) {
    const x = 0.2 * w, y = -0.8 * h, r = 0.075 * w * pop;     // on the side of the forehead, beside whatever sits on the head
    ctx.save(); ctx.globalAlpha *= k; ctx.lineWidth = 3.5; ctx.strokeStyle = '#2a1838'; ctx.lineCap = 'round';
    ctx.fillStyle = '#ff7f93'; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.86, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd3da'; ctx.beginPath(); ctx.ellipse(x - r * 0.32, y - r * 0.38, r * 0.3, r * 0.2, -0.4, 0, 7); ctx.fill();
    for (const a of [-2.2, -1.57, -0.94]) {      // impact marks
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 1.35, y + Math.sin(a) * r * 1.35); ctx.lineTo(x + Math.cos(a) * r * 1.85, y + Math.sin(a) * r * 1.85); ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {      // stars circling the head
      const a = st.t * 5 + i * 2.1, sx = x + Math.cos(a) * w * 0.2, sy = -1.0 * h + Math.sin(a) * h * 0.045, r2 = w * 0.05;
      ctx.beginPath();
      for (let j = 0; j < 10; j++) { const b = -Math.PI / 2 + j * Math.PI / 5, rr = j % 2 ? r2 * 0.45 : r2; ctx.lineTo(sx + Math.cos(b) * rr, sy + Math.sin(b) * rr); }
      ctx.closePath(); ctx.fillStyle = '#ffe867'; ctx.fill(); ctx.lineWidth = 2.5; ctx.stroke();
    }
    ctx.restore();
  }

  _drawAura(ctx) {
    const c = this.cr, au = this.aura, p = this.crPoint(0, -0.5), r = c.sprite.meta.bodyH * c.k * 0.95 * au.r;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, r);
    const [R, G, B] = au.color;
    g.addColorStop(0, `rgba(${R},${G},${B},${0.75 * au.a})`); g.addColorStop(0.5, `rgba(${R},${G},${B},${0.3 * au.a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.restore();
  }

  _drawCreature(ctx) {
    const c = this.cr;
    if (c.alpha <= 0.01) return;
    const h = c.sprite.meta.bodyH * c.k;
    // ground shadow shrinks while the creature is in the air
    if (c.shadow > 0.01) {
      const lift = clamp(-c.dy / h + c.lift, 0, 1);
      ctx.fillStyle = `rgba(20,10,30,${0.32 * c.alpha * c.shadow * (1 - lift * 0.7)})`;
      ctx.beginPath(); ctx.ellipse(c.x, c.y, h * 0.42 * c.sx * (1 - lift * 0.4), h * 0.07, 0, 0, 7); ctx.fill();
    }
    ctx.save();
    ctx.globalAlpha = c.alpha;
    // the sheet anchor is the feet (foot = 0) or, for floaters, the body centre (foot = distance down to the body bottom)
    ctx.translate(c.x, c.y + c.dy - c.lift * h); ctx.rotate(c.rot); ctx.scale(c.sx, c.sy);
    c.player.draw(ctx, 0, -(c.player.anim.foot || 0) * c.k, c.k);
    ctx.restore();
  }
}
