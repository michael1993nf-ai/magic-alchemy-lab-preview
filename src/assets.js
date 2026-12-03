// Asset manifest (assets/manifest.json, written by tools/process_art.py), image cache and the frame-animation player.
const cache = new Map();
export const ANIMS = ['idle', 'sig', 'cheer', 'oops'];

export function loadImage(src) {
  if (!cache.has(src)) {
    cache.set(src, new Promise(resolve => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => resolve(im);
      im.onerror = () => { cache.delete(src); resolve(null); };   // missing art: callers fall back to drawn shapes; a later call retries
      im.src = src;
    }));
  }
  return cache.get(src);
}

export class Assets {
  constructor() { this.m = {}; this.img = {}; }
  async init() {
    try { const r = await fetch('assets/manifest.json'); if (r.ok || r.status === 0) this.m = await r.json(); } catch (_) { /* no art yet */ }
    const jobs = [];
    const add = (key, src) => jobs.push(loadImage(src).then(im => { this.img[key] = im; }));
    for (const [id, e] of Object.entries(this.m.materials || {})) add('mat.' + id, e.src);
    for (const [id, e] of Object.entries(this.m.traits || {})) add('trait.' + id, e.src);
    for (const [id, e] of Object.entries(this.m.props || {})) add('prop.' + id, e.src);
    for (const [id, e] of Object.entries(this.m.fx || {})) add('fx.' + id, e.src);
    for (const [id, e] of Object.entries(this.m.decals || {})) add('decal.' + id, e.src);
    // storm crystal / bloom petal / rock seed and their traits were made as expansion sets (manifest group "ext")
    for (const [id, e] of Object.entries(this.m.ext || {})) add((['storm', 'petal', 'rock'].includes(id) ? 'mat.' : 'trait.') + id, e.src);
    await Promise.all(jobs);
  }
  src(group, id) {
    return this.m[group]?.[id]?.src || ((group === 'materials' || group === 'traits') && this.m.ext?.[id]?.src) || '';
  }
  creature(id) { return this.m.creatures?.[id] || null; }
  // load every sheet of a creature; resolves to { id, meta, idle, sig, cheer?, oops? } (Images) or null
  async loadCreature(id) {
    const meta = this.creature(id);
    if (!meta) return null;
    const names = ANIMS.filter(n => meta[n]);
    const imgs = await Promise.all(names.map(n => loadImage(meta[n].src)));
    const s = { id, meta };
    names.forEach((n, i) => { s[n] = imgs[i]; });
    // all sheets or none: one missing sheet would make the creature vanish mid-act; none -> the drawn stand-in now,
    // and Game.sprite() forgets the failure so the next brew loads it again
    return names.every(n => s[n]) ? s : null;
  }
}

// Plays one creature's animations. Frame order, per-frame duration, loop flag, anchor and event frames all come
// from the manifest; drawing puts the anchor (feet or body centre) at (x, y).
export class AnimPlayer {
  constructor(sprite) {
    this.s = sprite; this.name = 'idle'; this.k = 0; this.t = 0;
    this.speed = 1; this.done = false; this.onEvent = null; this.onEnd = null;
  }
  get anim() { return this.s.meta[this.name]; }
  play(name, { onEvent = null, onEnd = null, from = 0 } = {}) {
    this.name = name; this.k = from; this.t = 0; this.done = false; this.onEvent = onEvent; this.onEnd = onEnd;
    this._fire();
    return this;
  }
  // jump to the last frame and fire every remaining event (skipping keeps the same consequences)
  finish() {
    const a = this.anim;
    if (a.loop || this.done) return;
    while (this.k < a.order.length - 1) { this.k++; this._fire(); }
    this._end();
  }
  _fire() { const ev = this.anim.events?.[String(this.anim.order[this.k])]; if (ev && this.onEvent) this.onEvent(ev, this.k); }
  _end() { this.done = true; const cb = this.onEnd; this.onEnd = null; if (cb) cb(); }
  // returns true when the visible frame changed
  update(dt) {
    if (this.done) return false;
    const a = this.anim;
    this.t += dt * this.speed;
    let changed = false;
    while (this.t >= a.dur[this.k]) {
      this.t -= a.dur[this.k];
      if (this.k + 1 >= a.order.length) {
        if (a.loop) { this.k = 0; changed = true; this._fire(); continue; }
        this.t = 0; this._end(); return changed;
      }
      this.k++; changed = true; this._fire();
    }
    return changed;
  }
  frameInfo() {
    const a = this.anim, f = a.order[this.k];
    return { img: this.s[this.name], sx: (f % a.cols) * a.fw, sy: Math.floor(f / a.cols) * a.fh, a };
  }
  // scale = CSS px per sheet px
  draw(ctx, x, y, scale) {
    const { img, sx, sy, a } = this.frameInfo();
    if (!img) return;
    ctx.drawImage(img, sx, sy, a.fw, a.fh, x - a.ax * scale, y - a.ay * scale, a.fw * scale, a.fh * scale);
  }
}

// one frame of a sheet into a canvas (bestiary cards, silhouettes)
export function drawFrame(ctx, sprite, name, k, x, y, scale) {
  const a = sprite.meta[name], img = sprite[name];
  if (!img) return;
  const f = a.order[k];
  ctx.drawImage(img, (f % a.cols) * a.fw, Math.floor(f / a.cols) * a.fh, a.fw, a.fh, x - a.ax * scale, y - a.ay * scale, a.fw * scale, a.fh * scale);
}
