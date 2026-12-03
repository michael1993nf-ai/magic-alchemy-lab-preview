// Sound effects: WebAudio synth for now (samples can drop into assets/sfx later; see docs/AUDIO.md).
// PS-01 tiers below (dB on the sfx bus) · PS-02 key: E-flat major pentatonic (Eb F G Bb C), one small warm room,
// success rises / failure falls, darker and quieter · PS-10: frequent sounds get pitch spread, a min gap and a voice cap.
// Context handling (iOS interruptions, background, rebuild on first touch) reused from the studio module
// (迷宫填色 / 元素精灵消消乐 src/audio.js).
const TIER_DB = { hero: 0, key: -3, accent: -6, ui: -10, warn: -12, frequent: -16, soft: -20 };
const g = db => Math.pow(10, db / 20);
// Music (PS-01: on the routine tier, ducked under the discovery and the win): one ElevenLabs loop on its own bus
// straight to the output, so the effects' compressor never pumps it. The bus is -5 dB, and each loop is trimmed so its
// typical 100 ms level (music.json "median", tools/make_loop.py) lands on the routine sounds (place -24.6, ui -26.8
// dBFS): a dense track would otherwise cover the clicks, a sparse one get lost. That is about -21 to -23 LUFS: audible
// on a phone speaker (元素精灵消消乐 heard nothing at -28 LUFS on the iPhone) and well under every key sound.
const MUSIC_DB = -5, MUSIC_LUFS = -16, MUSIC_MEDIAN = -25.7;
// a bundled file; the iOS app (Capacitor) answers local fetches with status 0 although the body is there
const loadBytes = url => fetch(url).then(r => ((r.ok || r.status === 0) ? r.arrayBuffer() : null)).then(ab => (ab && ab.byteLength ? ab : null));
const PENTA = [311.13, 349.23, 392.0, 466.16, 523.25];   // Eb F G Bb C
export const note = i => PENTA[((i % 5) + 5) % 5] * Math.pow(2, Math.floor(i / 5));
const MIN_GAP = { bubble: 0.05, ui: 0.05, place: 0.06, flap: 0.08, tick: 0.03, deny: 0.15 };
// iPhone and iPad (iPadOS reports a Mac with touch), the iOS app included: where an interrupted context is rebuilt
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class Sfx {
  constructor() { this.ctx = null; this._on = true; this.last = {}; this.live = 0; this._music = true; this.want = null; this.cur = null; this.mbuf = {}; }
  get on() { return this._on; }
  set on(v) { this._on = v; }
  get musicOn() { return this._music; }
  set musicOn(v) {
    this._music = v;
    // drop a pending duck recovery first, or it would raise the music again after switching it off
    if (this.mbus) { const t = this.ctx.currentTime; this.mbus.gain.cancelScheduledValues(t); this.mbus.gain.setTargetAtTime(v && !this.adMuted ? g(MUSIC_DB) : 0, t, 0.08); }
  }

  // Music: assets/music/<name>.mp3 looped over [loopStart, loopEnd) from music.json. The file carries a 0.25 s margin
  // copied from the other end of the loop, so a decoder's start delay (it differs between browsers) moves both loop
  // points alike and the wrap stays seamless. Starts once the context exists (first touch); a rebuilt context restarts it.
  music(name) {
    this.want = name;
    if (!this.ctx || (this.cur && this.cur.name === name)) return;
    if (this.cur) { const c = this.cur, t = this.ctx.currentTime; c.v.gain.setTargetAtTime(0, t, 0.25); c.src.stop(t + 1.5); this.cur = null; }
    if (!name) return;
    const start = (b, m) => {
      if (this.want !== name || (this.cur && this.cur.name === name) || !this.ctx) return;
      const ctx = this.ctx, src = ctx.createBufferSource(), v = ctx.createGain(), t = ctx.currentTime;
      src.buffer = b; src.loop = true; src.loopStart = m.loopStart; src.loopEnd = Math.min(m.loopEnd, b.duration);
      const trim = m.median != null ? MUSIC_MEDIAN - MUSIC_DB - m.median : MUSIC_LUFS - (m.lufs ?? MUSIC_LUFS);
      v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g(trim), t + 1.2);   // fade in
      src.connect(v); v.connect(this.mbus); src.start(t, m.loopStart);
      this.cur = { name, src, v };
    };
    if (this.mbuf[name]) return start(...this.mbuf[name]);
    if (this.mloading) return;          // on its way (unlock() asks on every touch until the loop plays)
    this.mloading = true;
    // kept only once it arrived: a failed request (a network blip at the first touch) is asked again on the next touch
    this.mlist = this.mlist || fetch('assets/music/music.json').then(r => ((r.ok || r.status === 0) ? r.json() : Promise.reject(new Error(`music.json ${r.status}`))));
    this.mlist.then(list => {
      const m = list[name];
      return m && loadBytes(m.src).then(ab => ab && this.ctx && new Promise(done => this.ctx.decodeAudioData(ab, b => { this.mbuf[name] = [b, m]; start(b, m); done(); }, () => done())));
    }).catch(() => { this.mlist = null; /* no music this time: the effects play on */ })
      .finally(() => { this.mloading = false; });
  }
  // Poki ad break: everything silent, then back to the player's own settings (a pending duck is dropped)
  adMute(on) {
    this.adMuted = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t); this.out.gain.setTargetAtTime(on ? 0 : 1, t, 0.03);
    this.mbus.gain.cancelScheduledValues(t); this.mbus.gain.setTargetAtTime(on || !this._music ? 0 : g(MUSIC_DB), t, 0.03);
  }
  // lower the music under a big moment, then bring it back (PS-04: on the celebration frame with sound + haptic)
  duck(db, hold) {
    if (!this.mbus || !this._music || this.adMuted) return;
    const t = this.ctx.currentTime, gn = this.mbus.gain;
    gn.cancelScheduledValues(t); gn.setTargetAtTime(g(MUSIC_DB + db), t, 0.03); gn.setTargetAtTime(g(MUSIC_DB), t + hold, 0.35);
  }

  unlock(gesture = true) {
    if (!this.ctx && !gesture) return;          // coming back to the tab before the first touch: no context yet
    const fresh = this.builtAt && performance.now() - this.builtAt < 1000;
    if (!this.ctx || (gesture && !fresh && (this.stale || this.ctx.state !== 'running'))) this._build();
    if (this.ctx && this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().catch(() => {});
    if (this.want && !this.cur) this.music(this.want);     // the loop failed to load last time: ask again
  }
  _build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (this.ctx) { try { this.ctx.close(); } catch (_) { /* already closed */ } }
    this.stale = false; this.live = 0; this.last = {}; this.gen = (this.gen || 0) + 1;
    const ctx = this.ctx = new AC();
    this.builtAt = performance.now();
    ctx.onstatechange = () => { if (ctx === this.ctx && ctx.state !== 'running' && !this.suspending) this.stale = true; };
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -8; this.comp.ratio.value = 6; this.comp.knee.value = 6;
    this.comp.attack.value = 0.002; this.comp.release.value = 0.15;
    this.out = ctx.createGain(); this.out.gain.value = this.adMuted ? 0 : 1;      // a context rebuilt during an ad stays silent
    this.comp.connect(this.out); this.out.connect(ctx.destination);
    // PS-02: one small wooden workshop room for every effect (synthetic 0.4 s impulse)
    this.wet = ctx.createGain(); this.wet.connect(this.comp);
    const ir = ctx.createBuffer(2, Math.round(ctx.sampleRate * 0.4), ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3.2); }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const send = ctx.createGain(); send.gain.value = 0.18;
    this.wet.connect(send); send.connect(verb); verb.connect(this.comp);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // the music bus; decoded tracks are not tied to a context, so after a rebuild the same loop starts again
    this.mbus = ctx.createGain(); this.mbus.gain.value = this._music && !this.adMuted ? g(MUSIC_DB) : 0; this.mbus.connect(ctx.destination);
    this.cur = null;
    if (this.want) this.music(this.want);
  }
  // Rebuilding after a tab switch or lost focus is the studio's iPhone fix (WebKit contexts come back "interrupted"
  // or running but silent, audio/README). Elsewhere resume() works, and a rebuild would restart the music each time
  // the player clicks outside Poki's frame; there a context that is not running at the next touch is still rebuilt.
  suspend() {
    if (!this.ctx) return;
    if (IOS) this.stale = true;
    if (this.ctx.state === 'running') { this.suspending = true; this.ctx.suspend().catch(() => {}).finally(() => { this.suspending = false; }); }
  }
  interrupted() { if (this.ctx && IOS) this.stale = true; }

  _ok(name) {
    if (!this._on || !this.ctx || this.ctx.state !== 'running') return false;
    const now = this.ctx.currentTime, gap = MIN_GAP[name] || 0;
    if (gap && this.last[name] && now - this.last[name] < gap) return false;
    if (this.live > 16) return false;
    this.last[name] = now; return true;
  }
  _env(tier, a, peak, dur, t0) {
    const v = this.ctx.createGain(), t = t0 ?? this.ctx.currentTime;
    v.gain.setValueAtTime(0.0001, t);
    v.gain.linearRampToValueAtTime(g(TIER_DB[tier]) * peak, t + a);
    v.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
    v.connect(this.wet);
    const gen = this.gen; this.live++; setTimeout(() => { if (gen === this.gen) this.live--; }, (a + dur + 0.1) * 1000);   // a rebuilt context counts afresh
    return v;
  }
  _osc(type, f0, f1, tier, a, peak, dur, delay = 0) {
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + a + dur);
    o.connect(this._env(tier, a, peak, dur, t)); o.start(t); o.stop(t + a + dur + 0.05);
  }
  _noise(tier, a, peak, dur, filt, f0, f1, q = 1, delay = 0) {
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noise; s.loop = true; f.type = filt; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + a + dur);
    s.connect(f); f.connect(this._env(tier, a, peak, dur, t));
    s.start(t, Math.random()); s.stop(t + a + dur + 0.05);
  }
  _pluck(f, tier, peak, delay = 0, len = 0.3) {
    this._osc('sine', f, null, tier, 0.002, peak, len, delay);
    this._osc('triangle', f * 2, null, tier, 0.002, peak * 0.22, len * 0.3, delay);
  }

  play(name, o = {}) {
    if (!this._ok(name)) return;
    const j = 1 + (Math.random() - 0.5) * (name === 'bubble' ? 0.36 : 0.08);      // PS-10 pitch spread
    switch (name) {
      case 'ui': this._pluck(note(7) * j, 'ui', 0.9); break;
      case 'pick': this._pluck(note(8) * j, 'ui', 0.7, 0, 0.18); break;
      case 'place':     // ingredient lands in its slot
        this._osc('sine', 620 * j, 240, 'ui', 0.003, 1, 0.14);
        this._pluck(note(o.k ?? 5) * j, 'ui', 0.6, 0.03); break;
      case 'remove': this._pluck(note(6) * j, 'soft', 0.8); this._pluck(note(4) * j, 'soft', 0.6, 0.06); break;
      case 'deny':      // wrong slot / not allowed: falls and darkens (PS-02)
        this._osc('triangle', 280, 170, 'warn', 0.003, 0.8, 0.16);
        this._noise('warn', 0.002, 0.4, 0.07, 'lowpass', 900, 300, 0.8); break;
      case 'whoosh': this._noise('soft', 0.06, 1, 0.22, 'bandpass', 500, 2000, 1); break;
      case 'bubble': this._osc('sine', 380 * j, 900 * j, 'frequent', 0.004, 0.9, 0.07); break;
      case 'splash':    // ingredients hit the brew
        this._noise('accent', 0.004, 0.9, 0.22, 'bandpass', 1600, 500, 0.9);
        this._osc('sine', 300 * j, 110, 'accent', 0.003, 0.8, 0.18); break;
      case 'brew':      // boil-up swell under the pot shake
        this._noise('accent', 0.35, 0.7, 0.6, 'bandpass', 250, 1400, 1.2);
        for (let i = 0; i < 9; i++) this._osc('sine', 300 + Math.random() * 500, 700 + Math.random() * 600, 'frequent', 0.004, 0.8, 0.06, 0.05 + i * 0.09); break;
      case 'pop':       // creature bursts out (peak at the burst frame)
        this._osc('sine', 180, 820, 'key', 0.004, 1, 0.16);
        this._noise('key', 0.003, 0.7, 0.18, 'lowpass', 2200, 400, 0.7);
        [5, 7, 9].forEach((k, i) => this._pluck(note(k), 'key', 0.55, 0.05 + i * 0.05)); break;
      case 'discover':  // first time: rising arpeggio + sparkle (PS-02 rising)
        [5, 6, 7, 8, 9, 10].forEach((k, i) => this._pluck(note(k), 'key', 0.65, i * 0.07));
        this._osc('sine', note(15), null, 'key', 0.08, 0.25, 0.9, 0.45);
        this._noise('key', 0.02, 0.3, 0.5, 'highpass', 7000, 9000, 0.7, 0.42); break;
      case 'glow':      // shimmer
        [10, 12, 14, 12].forEach((k, i) => this._osc('sine', note(k), null, 'accent', 0.06, 0.35, 0.5, i * 0.08));
        this._noise('accent', 0.15, 0.18, 0.4, 'highpass', 6000, 8000, 0.7); break;
      case 'fire':      // whoosh + crackle, peak at the burst
        this._noise('accent', 0.02, 1, 0.45, 'lowpass', 300, 2600, 0.8);
        for (let i = 0; i < 6; i++) this._noise('accent', 0.001, 0.5, 0.025, 'highpass', 3000, null, 0.7, 0.05 + Math.random() * 0.35); break;
      case 'sneeze':    // "ah-" rising then the "CHOO" burst
        this._osc('triangle', 420, 760, 'accent', 0.18, 0.45, 0.12);
        this._noise('accent', 0.004, 1, 0.16, 'bandpass', 2400, 900, 1.1, 0.3);
        this._osc('sine', 160, 70, 'accent', 0.003, 0.8, 0.14, 0.3); break;
      case 'smoke': this._noise('soft', 0.05, 1, 0.35, 'lowpass', 900, 300, 0.7); break;
      case 'freeze':    // crystalline creak
        for (let i = 0; i < 7; i++) this._osc('sine', 2400 + Math.random() * 2200, null, 'accent', 0.002, 0.35, 0.09, i * 0.05);
        this._noise('accent', 0.1, 0.4, 0.4, 'highpass', 4000, 7000, 0.8); break;
      case 'shatter':
        this._noise('accent', 0.002, 1, 0.3, 'highpass', 2500, 6000, 0.7);
        for (let i = 0; i < 10; i++) this._osc('sine', 1800 + Math.random() * 3200, null, 'accent', 0.001, 0.3, 0.07, Math.random() * 0.2); break;
      case 'frost': this._noise('accent', 0.08, 0.9, 0.6, 'bandpass', 900, 3200, 1.3); this._osc('sine', note(14), null, 'accent', 0.1, 0.2, 0.5, 0.1); break;
      case 'flap': this._noise('ui', 0.004, 1, 0.09, 'lowpass', 700, 300, 0.7); break;
      case 'takeoff': this._osc('sine', 300, 900, 'accent', 0.01, 0.6, 0.25); this._noise('accent', 0.02, 0.6, 0.2, 'bandpass', 600, 1800, 1); break;
      case 'land': this._osc('sine', 150, 60, 'ui', 0.003, 1, 0.16); break;
      case 'boing': this._osc('triangle', 520, 180, 'accent', 0.003, 0.6, 0.3); break;
      case 'goo': this._osc('sine', 260, 70, 'accent', 0.003, 1, 0.22); this._noise('accent', 0.004, 0.6, 0.16, 'lowpass', 700, 200, 0.8); break;
      case 'burn': for (let i = 0; i < 8; i++) this._noise('accent', 0.001, 0.45, 0.03, 'bandpass', 2000, null, 1, i * 0.06 + Math.random() * 0.03); break;
      case 'fluff': this._noise('soft', 0.03, 1, 0.3, 'highpass', 2000, 5000, 0.6); break;
      case 'zzz': this._osc('sine', 180, 150, 'soft', 0.15, 0.8, 0.6); break;
      case 'stamp': this._osc('sine', 140, 55, 'accent', 0.002, 1, 0.14); this._noise('accent', 0.001, 0.7, 0.08, 'lowpass', 1800, 400, 0.8); break;
      case 'zap':      // electric crackle
        this._osc('sawtooth', 140 * j, 90, 'accent', 0.003, 0.35, 0.18);
        for (let i = 0; i < 5; i++) this._noise('accent', 0.001, 0.5, 0.02, 'highpass', 3500, null, 0.8, Math.random() * 0.15); break;
      case 'shout':    // a cartoon holler: a squarish voice sweep
        this._osc('square', 330 * j, 520, 'accent', 0.02, 0.28, 0.24);
        this._noise('accent', 0.01, 0.35, 0.2, 'bandpass', 1200, 900, 2); break;
      case 'petals': this._noise('soft', 0.08, 0.8, 0.4, 'highpass', 3000, 6000, 0.6); [9, 11, 13].forEach((k, i) => this._pluck(note(k), 'accent', 0.35, i * 0.07)); break;
      case 'steam': this._noise('accent', 0.05, 0.9, 0.55, 'highpass', 2500, 4500, 0.7); break;
      case 'thud':     // rock family stomp / bonk: a heavy low thump with a little gravel
        this._osc('sine', 120, 42, 'accent', 0.002, 1, 0.24); this._noise('accent', 0.002, 0.7, 0.16, 'lowpass', 700, 160, 0.8); break;
      // oops mishaps (quiet, falling: PS-02)
      case 'crumble': for (let i = 0; i < 5; i++) this._noise('soft', 0.001, 0.5, 0.04, 'bandpass', 1300 - i * 120, null, 1.2, i * 0.05 + Math.random() * 0.02); break;
      case 'wilt': this._osc('triangle', note(9), note(4), 'soft', 0.02, 0.7, 0.5); break;
      case 'dim': this._osc('sine', note(12), note(6), 'soft', 0.01, 0.6, 0.45); break;
      case 'fizzle': for (let i = 0; i < 4; i++) this._noise('soft', 0.001, 0.45, 0.025, 'highpass', 3200, null, 0.8, i * 0.08); break;
      case 'clink': this._osc('sine', note(17), note(16), 'soft', 0.002, 0.55, 0.2); break;
      case 'squelch': this._osc('sine', 220, 70, 'soft', 0.003, 1, 0.2); this._noise('soft', 0.004, 0.5, 0.14, 'lowpass', 600, 200, 0.8); break;
      case 'yay': [7, 9, 12].forEach((k, i) => this._pluck(note(k), 'accent', 0.7, i * 0.07)); break;   // customer delighted (rising)
      case 'grumble':  // customer furious (falling, low, quieter than yay)
        this._osc('triangle', 220, 140, 'warn', 0.01, 0.7, 0.28); this._osc('triangle', 196, 120, 'warn', 0.01, 0.5, 0.3, 0.12); break;
      case 'win':       // PS-04 celebration frame: rising arpeggio and a held chord, brightest sound in the game
        [0, 1, 2, 3, 4, 5].forEach((k, i) => this._pluck(note(5 + k), 'hero', 0.8, i * 0.06));
        [5, 7, 9].forEach(k => this._osc('sine', note(k), null, 'hero', 0.05, 0.4, 1.4, 0.36));
        this._noise('hero', 0.01, 0.35, 0.6, 'highpass', 6000, 9000, 0.7, 0.36); break;
      case 'fail':      // falling, darker, quieter than win (PS-02)
        this._osc('triangle', note(7), note(5), 'warn', 0.01, 0.8, 0.22);
        this._osc('triangle', note(5), note(2), 'warn', 0.01, 0.8, 0.35, 0.22); break;
      default: break;
    }
  }
}
