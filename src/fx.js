// Particles drawn on the stage canvas in the game's cartoon language (solid shapes + the aubergine outline).
// Generated FX sprites (assets/fx/*) are used when present, otherwise the shapes are drawn in code.
// Everything is time-based (PERF-6); the stage only redraws while particles are alive.
import { rand, pick } from './core.js';

const INK = '#2a1838';
const CONFETTI = ['#ffc94a', '#6ff0b4', '#ff8fa3', '#8fdfff', '#c8a0ff', '#ff9b45'];

export class FX {
  constructor(assets) { this.a = assets; this.p = []; }
  get busy() { return this.p.length > 0; }
  clear() { this.p.length = 0; }
  img(name) { return this.a.img['fx.' + name] || null; }

  add(o) {
    const p = Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 0, life: 1, age: 0, size: 10, grow: 0, rot: 0, vr: 0,
      alpha: 1, fade: 0.35, color: '#fff', kind: 'drop', layer: 1 }, o);
    this.p.push(p);
    return p;
  }

  // ---------------------------------------------------------------- recipes
  bubbles(x, y, rx, color, n = 1) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'bubble', x: x + rand(-rx, rx) * 0.8, y: y + rand(-3, 3), vy: rand(-26, -12), life: rand(0.35, 0.7), size: rand(4, 9), color, layer: 0 });
    }
  }
  smoke(x, y, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0), sp = rand(o.speed ?? 40, (o.speed ?? 40) * 2.2);
      this.add({ kind: 'smoke', x: x + rand(-1, 1) * (o.spread ?? 20), y: y + rand(-1, 1) * (o.spread ?? 10), vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp * 0.5 - (o.rise ?? 20),
        drag: 1.8, life: rand(0.7, 1.2) * (o.life ?? 1), size: rand(14, 26) * (o.scale ?? 1), grow: 22 * (o.scale ?? 1), color: o.color || pick(['#fff8ff', '#efe4ff', '#f8f1ff']),
        sprite: o.sprite ?? pick(['smoke_white', 'smoke_white', 'smoke_lilac']), rot: rand(0, 6), vr: rand(-1, 1), layer: o.layer ?? 2, fade: 0.55 });
    }
  }
  splash(x, y, color, n = 14, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI * 0.92, -Math.PI * 0.08), sp = rand(120, 300) * power;
      this.add({ kind: 'drop', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 820, life: rand(0.5, 0.9), size: rand(4, 9) * Math.sqrt(power), color, layer: 2, fade: 0.25 });
    }
  }
  sparkles(x, y, n, r = 40, color = '#ffe867') {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), d = rand(r * 0.3, r);
      this.add({ kind: 'spark', x: x + Math.cos(a) * d * 0.4, y: y + Math.sin(a) * d * 0.4, vx: Math.cos(a) * d * 1.6, vy: Math.sin(a) * d * 1.6 - 20,
        drag: 2.4, life: rand(0.5, 0.95), size: rand(6, 12), color, rot: rand(0, 1), vr: rand(-4, 4), layer: 3, fade: 0.5 });
    }
  }
  confetti(x, y, w, n = 60) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'confetti', x: x + rand(-w, w), y: y + rand(-20, 10), vx: rand(-120, 120), vy: rand(-520, -220), g: 620, drag: 0.9,
        life: rand(1.4, 2.2), size: rand(6, 10), color: pick(CONFETTI), rot: rand(0, 6), vr: rand(-10, 10), layer: 4, fade: 0.3 });
    }
  }
  ring(x, y, r0, r1, color = '#fff', life = 0.4, width = 5) {
    this.add({ kind: 'ring', x, y, size: r0, grow: (r1 - r0) / life, life, color, lw: width, layer: 3, fade: 1 });
  }
  embers(x, y, n, spread = 30) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'ember', x: x + rand(-spread, spread), y: y + rand(-spread, spread) * 0.5, vx: rand(-40, 40), vy: rand(-90, -30), drag: 1.2,
        life: rand(0.4, 0.9), size: rand(2.5, 5), color: pick(['#ffd84a', '#ff9b45', '#ff6a2b']), layer: 3, fade: 0.6 });
    }
  }
  shards(x, y, n, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0), sp = rand(160, 340) * power;
      this.add({ kind: 'shard', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 900, life: rand(0.6, 1), size: rand(8, 16), color: pick(['#dff7ff', '#9fe6ff', '#bfefff']),
        rot: rand(0, 6), vr: rand(-12, 12), sprite: pick(['ice_shard', 'ice_bits']), layer: 3, fade: 0.25 });
    }
  }
  frostBreath(x, y, dir, n = 10) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'smoke', x, y: y + rand(-8, 8), vx: dir * rand(140, 260), vy: rand(-30, 20), drag: 1.6, life: rand(0.6, 1), size: rand(14, 22), grow: 30,
        color: pick(['#e6fbff', '#c9f1ff', '#ffffff']), sprite: i % 3 ? 'smoke_white' : 'frost_breath', rot: rand(0, 6), vr: rand(-1, 1), layer: 3, fade: 0.5 });
      if (i % 2) this.add({ kind: 'flake', x, y: y + rand(-10, 10), vx: dir * rand(120, 240), vy: rand(-40, 30), drag: 1.2, life: rand(0.7, 1.1), size: rand(4, 7), color: '#ffffff', rot: rand(0, 6), vr: rand(-3, 3), layer: 3 });
    }
  }
  fur(x, y, n, spread = 30) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'fur', x: x + rand(-spread, spread), y: y + rand(-spread, spread) * 0.5, vx: rand(-80, 80), vy: rand(-160, -60), g: 120, drag: 1.6,
        life: rand(1, 1.6), size: rand(7, 12), color: pick(['#fff0d4', '#ffe2b8', '#f6d8a8']), rot: rand(0, 6), vr: rand(-3, 3), sprite: 'fur', layer: 3, fade: 0.4 });
    }
  }
  feathers(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'feather', x: x + rand(-30, 30), y: y + rand(-20, 10), vx: rand(-90, 90), vy: rand(-140, -40), g: 90, drag: 1.4, life: rand(1.2, 1.8), size: rand(10, 16),
        color: '#ffffff', rot: rand(-1, 1), vr: 0, sway: rand(2, 4), sprite: 'feather', layer: 3, fade: 0.35 });
    }
  }
  goo(x, y, n, color = '#9be34b') {
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI * 0.95, -Math.PI * 0.05), sp = rand(120, 260);
      this.add({ kind: 'drop', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 700, life: rand(0.6, 1), size: rand(6, 11), color, layer: 3, fade: 0.25 });
    }
  }
  zzz(x, y) {
    for (let i = 0; i < 3; i++) this.add({ kind: 'z', x: x + i * 10, y: y - i * 6, vx: 18, vy: -34, life: 1.4, age: -i * 0.35, size: 14 + i * 5, color: '#c9cfff', layer: 4, fade: 0.4 });
  }
  sweat(x, y) {
    for (let i = 0; i < 3; i++) this.add({ kind: 'drop', x: x + rand(-30, 30), y: y + rand(-10, 10), vx: rand(-40, 40), vy: rand(-120, -60), g: 500, life: 0.8, size: rand(4, 6), color: '#8fdfff', layer: 3, fade: 0.3 });
  }
  // electric: short zigzag bolts radiating from a point
  zap(x, y, n, r = 50) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), d = rand(r * 0.5, r);
      this.add({ kind: 'bolt', x: x + Math.cos(a) * d * 0.3, y: y + Math.sin(a) * d * 0.3, rot: a, size: rand(14, 24), life: rand(0.22, 0.4), color: pick(['#ffe45c', '#fff6a0']), layer: 4, fade: 0.5, seed: Math.random() * 10 });
    }
  }
  hearts(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'heart', x: x + rand(-30, 30), y: y + rand(-10, 20), vx: rand(-30, 30), vy: rand(-110, -60), drag: 1.2, life: rand(0.8, 1.2), size: rand(7, 12), color: pick(['#ff7a8a', '#ff9fb0', '#ff6a6a']), rot: rand(-0.3, 0.3), layer: 4, fade: 0.4 });
    }
  }
  petals(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(60, 160);
      this.add({ kind: 'petal', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, g: 60, drag: 1.5, life: rand(0.9, 1.4), size: rand(7, 11), color: pick(['#ffb3a0', '#ffd0c4', '#fff0e0', '#ff9a85']), rot: rand(0, 6), vr: rand(-5, 5), sway: rand(2, 3), layer: 4, fade: 0.4 });
    }
  }
  // sound waves out of a mouth, toward dir (+1 right / -1 left)
  rings(x, y, dir) {
    for (let i = 0; i < 3; i++) this.add({ kind: 'wave', x: x + dir * 10, y, size: 12, grow: 130, life: 0.5, age: -i * 0.12, dir, color: '#fff8e0', layer: 4, fade: 0.6 });
  }
  // a fireball that flies along an arc to a target and calls onHit there
  fireball(x0, y0, x1, y1, dur, onHit) {
    const cx = (x0 + x1) / 2 + (x1 - x0) * 0.1, cy = Math.min(y0, y1) - 60;
    this.add({ kind: 'fireball', x: x0, y: y0, life: dur, size: 26, path: [x0, y0, cx, cy, x1, y1], onHit, layer: 4, fade: 0, sprite: 'fireball' });
  }

  // ------------------------------------------------------------------ step
  update(dt) {
    const ps = this.p;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.age += dt;
      if (p.age < 0) continue;
      if (p.kind === 'fireball') {
        const t = Math.min(p.age / p.life, 1), [x0, y0, cx, cy, x1, y1] = p.path, u = 1 - t;
        const nx = u * u * x0 + 2 * u * t * cx + t * t * x1, ny = u * u * y0 + 2 * u * t * cy + t * t * y1;
        p.rot = Math.atan2(ny - p.y, nx - p.x); p.x = nx; p.y = ny;
        if (Math.random() < 0.8) this.add({ kind: 'ember', x: p.x, y: p.y, vx: rand(-30, 30), vy: rand(-40, 10), drag: 1.5, life: rand(0.25, 0.5), size: rand(3, 6), color: pick(['#ffd84a', '#ff9b45', '#ff6a2b']), layer: 3, fade: 0.6 });
        if (t >= 1) { ps.splice(i, 1); if (p.onHit) p.onHit(); }
        continue;
      }
      if (p.age >= p.life) { ps.splice(i, 1); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k + p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.sway) p.x += Math.sin(p.age * p.sway * 2) * 30 * dt;
      p.size += p.grow * dt; p.rot += p.vr * dt;
    }
  }

  draw(ctx, layer) {
    for (const p of this.p) {
      if (p.layer !== layer || p.age < 0) continue;
      const t = p.age / p.life, a = p.fade > 0 && t > 1 - p.fade ? (1 - t) / p.fade : 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, a * p.alpha));
      const spr = p.sprite && this.img(p.sprite);
      if (spr && p.kind !== 'drop') { this._sprite(ctx, spr, p); continue; }
      this._shape(ctx, p);
    }
    ctx.globalAlpha = 1;
  }
  _sprite(ctx, im, p) {
    const s = (p.size * 2.4) / Math.max(im.width, im.height);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);   // the fireball sprite flies toward +x
    ctx.drawImage(im, -im.width * s / 2, -im.height * s / 2, im.width * s, im.height * s);
    ctx.restore();
  }
  _shape(ctx, p) {
    const r = Math.max(0.5, p.size);
    ctx.lineWidth = Math.max(1.5, r * 0.22); ctx.strokeStyle = INK; ctx.fillStyle = p.color;
    switch (p.kind) {
      case 'bubble': {
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(p.x - r * 0.35, p.y - r * 0.35, r * 0.28, 0, 7); ctx.fill(); break;
      }
      case 'smoke': case 'drop': case 'goo': {
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.stroke(); break;
      }
      case 'ember': {
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); break;
      }
      case 'spark': case 'flake': {
        const s = r * (0.75 + 0.25 * Math.sin(p.age * 20));
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath();
        for (let i = 0; i < 8; i++) { const rr = i % 2 ? s * 0.32 : s; const a = i * Math.PI / 4; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        ctx.closePath(); ctx.fill(); ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore(); break;
      }
      case 'confetti': {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.abs(Math.cos(p.age * 7)) + 0.2);
        ctx.fillRect(-r / 2, -r / 3, r, r * 0.66); ctx.lineWidth = 1.2; ctx.strokeRect(-r / 2, -r / 3, r, r * 0.66); ctx.restore(); break;
      }
      case 'ring': {
        ctx.strokeStyle = p.color; ctx.lineWidth = p.lw * (1 - p.age / p.life) + 1; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.stroke(); break;
      }
      case 'shard': {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.45, r * 0.6); ctx.lineTo(-r * 0.45, r * 0.6); ctx.closePath();
        ctx.fill(); ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore(); break;
      }
      case 'fur': case 'feather': {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.42, 0, 0, 7); ctx.fill(); ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore(); break;
      }
      case 'z': {
        ctx.font = `900 ${r}px ${getComputedStyle(document.body).fontFamily}`; ctx.lineWidth = 4; ctx.lineJoin = 'round';
        ctx.strokeText('z', p.x, p.y); ctx.fillText('z', p.x, p.y); break;
      }
      case 'bolt': {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.beginPath(); ctx.moveTo(0, 0);
        for (let k = 1; k <= 4; k++) ctx.lineTo(k * r * 0.5, (k % 2 ? -1 : 1) * r * 0.22 * (0.6 + 0.4 * Math.sin(p.seed + k)));
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.stroke(); ctx.restore(); break;
      }
      case 'heart': {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath();
        ctx.moveTo(0, r * 0.35); ctx.bezierCurveTo(-r * 1.2, -r * 0.4, -r * 0.5, -r * 1.2, 0, -r * 0.45);
        ctx.bezierCurveTo(r * 0.5, -r * 1.2, r * 1.2, -r * 0.4, 0, r * 0.35); ctx.closePath();
        ctx.fill(); ctx.lineWidth = 1.8; ctx.stroke(); ctx.restore(); break;
      }
      case 'petal': {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.55, 0, 0, 7); ctx.fill(); ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore(); break;
      }
      case 'wave': {
        ctx.save(); ctx.lineCap = 'round';
        const a0 = p.dir > 0 ? -0.7 : Math.PI - 0.7;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, a0, a0 + 1.4); ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.stroke();
        ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.stroke(); ctx.restore(); break;
      }
      case 'fireball': {
        ctx.save(); ctx.translate(p.x, p.y);
        ctx.fillStyle = '#ff6a2b'; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.lineWidth = 3; ctx.stroke();
        ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(-r * 0.15, -r * 0.15, r * 0.55, 0, 7); ctx.fill(); ctx.restore(); break;
      }
      default: break;
    }
  }
}
