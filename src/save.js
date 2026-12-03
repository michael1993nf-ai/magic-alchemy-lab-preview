// Progress save (localStorage, every access guarded: private mode / blocked storage must not break the game).
// done: finished order ids · codex: creature id -> { n: times brewed, first: order id or null } · cur: order being played.
import { ORDERS, CREATURES, MATERIALS } from './data.js';

const KEY = 'alchemylab.save.v2';   // v2: 3-slot recipes; orders are kept by id, so added orders keep old progress (v1 does not carry over)
const blankSettings = () => ({ lang: null, sfx: true, music: true, haptic: true });
const blank = () => ({ v: 2, done: [], codex: {}, cur: 0, intro: [], seenCodex: [], settings: blankSettings() });

// A save from an older build, or one edited by hand, may hold unknown ids or fields of the wrong type: keep only the
// well-formed parts, so one bad field can never stop the game on its loading screen.
const ORDER_IDS = new Set(ORDERS.map(o => o.id)), CREATURE_IDS = new Set(CREATURES.map(c => c.id)), MAT_IDS = new Set(MATERIALS.map(m => m.id));
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const ids = (x, known) => Array.isArray(x) ? [...new Set(x.filter(id => known.has(id)))] : [];
function clean(s) {
  const d = blank();
  d.done = ids(s.done, ORDER_IDS); d.seenCodex = ids(s.seenCodex, CREATURE_IDS); d.intro = ids(s.intro, MAT_IDS);
  if (Array.isArray(s.used)) d.used = ids(s.used, MAT_IDS);
  if (isObj(s.codex)) {
    for (const [id, c] of Object.entries(s.codex)) {
      if (CREATURE_IDS.has(id) && isObj(c) && c.n >= 1) d.codex[id] = { n: c.n | 0, first: typeof c.first === 'string' ? c.first : null };
    }
  }
  d.cur = Number.isFinite(s.cur) ? s.cur | 0 : 0;
  const st = isObj(s.settings) ? s.settings : {};
  for (const k of ['sfx', 'music', 'haptic']) if (typeof st[k] === 'boolean') d.settings[k] = st[k];
  if (typeof st.lang === 'string') d.settings.lang = st.lang;
  for (const k of ['slot2Intro', 'cancelTip']) if (s[k] === true) d[k] = true;
  return d;
}

export const save = {
  data: blank(),
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (isObj(s) && s.v === 2) this.data = clean(s);
    } catch (_) { this.data = blank(); }   // unreadable save: start fresh
    this.data.cur = Math.max(0, Math.min(this.data.cur, this.unlockedCount() - 1));
    return this.data;
  },
  write() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (_) { /* storage blocked */ } },
  reset() { const settings = this.data.settings; this.data = blank(); this.data.settings = settings; this.write(); },

  isDone(id) { return this.data.done.includes(id); },
  // orders unlock one after another: order i is open once order i-1 is done
  unlockedCount() {
    let n = 1;
    while (n < ORDERS.length && this.isDone(ORDERS[n - 1].id)) n++;
    return n;
  },
  firstOpen() {
    const i = ORDERS.findIndex(o => !this.isDone(o.id));
    return i < 0 ? ORDERS.length - 1 : i;
  },
  // Called once per brew, before any animation (PS-04: the result is saved first).
  recordBrew(creatureId, orderId, ok) {
    const c = this.data.codex[creatureId] || (this.data.codex[creatureId] = { n: 0, first: orderId });
    const isNew = c.n === 0;
    c.n++;
    let completed = false;
    if (ok && orderId && !this.isDone(orderId)) { this.data.done.push(orderId); completed = true; }
    this.write();
    return { isNew, completed };
  },
};
