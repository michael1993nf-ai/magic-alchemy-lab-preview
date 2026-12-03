// Data tables — the single source of truth for materials, recipes, creatures and orders.
// Player-visible names and texts are translation keys (locale/<lang>.json): mat.<id>, cr.<id>.*, order.<id>, client.<id>.
// Checked by tools/check_data.mjs (every order solvable with what is unlocked by then, see docs/DATA_TABLES.md).
//
// Recipe = one creature seed + one or two magic ingredients (user decision 2026-12-01: every combination makes its
// own creature with its own art; 2026-12-01 evening: a third seed, the rock seed). Traits stack; opposite traits cancel each other, so adding more is not always better.

export const TRAITS = ['soft', 'fluffy', 'sturdy', 'glow', 'quiet', 'fire', 'cold', 'fly', 'active', 'electric', 'noisy', 'fragrant', 'clingy'];
export const OPPOSITES = [['fire', 'cold'], ['quiet', 'active'], ['quiet', 'noisy']];

// chip colours: base / dark (text & outline on light chips)
export const TRAIT_STYLE = {
  soft:     { base: '#ffc4a3', dark: '#9a4a24' },
  fluffy:   { base: '#fff0d4', dark: '#8a6a3a' },
  sturdy:   { base: '#ded4c8', dark: '#5b4b3d' },
  glow:     { base: '#ffe867', dark: '#8a6a00' },
  quiet:    { base: '#c9cfff', dark: '#3a3f9e' },
  fire:     { base: '#ff9b6a', dark: '#a52a0a' },
  cold:     { base: '#bdeeff', dark: '#1d6f95' },
  fly:      { base: '#e8fbff', dark: '#1f7f86' },
  active:   { base: '#c8f290', dark: '#3f7a10' },
  electric: { base: '#fff27a', dark: '#7a6400' },
  noisy:    { base: '#ffd2a0', dark: '#9a4a10' },
  fragrant: { base: '#ffd0c4', dark: '#a8402e' },
  clingy:   { base: '#ffc0c8', dark: '#a02a3e' },
};

// kind: 'seed' = 生物胚体 (body), 'magic' = 魔法材料. color = brew tint the ingredient gives the cauldron.
export const MATERIALS = [
  { id: 'slime',   kind: 'seed',  traits: ['soft'],                 color: '#bdeee8' },
  { id: 'fluff',   kind: 'seed',  traits: ['fluffy'],               color: '#ffe2b8' },
  { id: 'rock',    kind: 'seed',  traits: ['sturdy'],               color: '#b8aa98' },
  { id: 'moss',    kind: 'magic', traits: ['glow', 'quiet'],        color: '#6ff0b4' },
  { id: 'fire',    kind: 'magic', traits: ['glow', 'fire'],         color: '#ff6a2b' },
  { id: 'ice',     kind: 'magic', traits: ['cold'],                 color: '#8fdfff' },
  { id: 'feather', kind: 'magic', traits: ['fly', 'active'],        color: '#f4f8ff' },
  { id: 'storm',   kind: 'magic', traits: ['electric', 'noisy'],    color: '#ffe45c' },
  { id: 'petal',   kind: 'magic', traits: ['fragrant', 'clingy'],   color: '#ff9a85' },
];
export const MAT = Object.fromEntries(MATERIALS.map(m => [m.id, m]));
const MAGIC_ORDER = MATERIALS.filter(m => m.kind === 'magic').map(m => m.id);
export const sortMagics = ms => [...ms].sort((a, b) => MAGIC_ORDER.indexOf(a) - MAGIC_ORDER.indexOf(b));

// Traits of a recipe: union of the ingredients, then every opposite pair present cancels out.
export function traitsOf(seed, magics) {
  const all = new Set([...MAT[seed].traits, ...magics.flatMap(m => MAT[m].traits)]);
  const cancelled = OPPOSITES.filter(([a, b]) => all.has(a) && all.has(b));
  for (const [a, b] of cancelled) { all.delete(a); all.delete(b); }
  return { traits: TRAITS.filter(t => all.has(t)), cancelled };
}

// 63 creatures: 3 seeds x (6 single ingredients + 15 ingredient pairs). One recipe, one creature, always.
// tint = brew colour at the reveal; lift (in body heights) = hovering creatures float above the counter.
const C = (id, seed, magics, tint, extra = {}) => ({ id, seed, magics: sortMagics(magics), tint, ...extra });
export const CREATURES = [
  C('lantern', 'slime', ['moss'], '#7ff0c8', { lift: 0.14 }),
  C('glowpuff', 'fluff', ['moss'], '#8fe8b0'),
  C('ember', 'slime', ['fire'], '#ff7a3c'),
  C('flametail', 'fluff', ['fire'], '#ffa04a'),
  C('frostgoo', 'slime', ['ice'], '#9fe6ff'),
  C('frostpuff', 'fluff', ['ice'], '#d6f3ff'),
  C('flan', 'slime', ['feather'], '#ffd66b'),
  C('hootling', 'fluff', ['feather'], '#a8e070'),
  C('zapjelly', 'slime', ['storm'], '#ffe45c'),
  C('staticpuff', 'fluff', ['storm'], '#fff0b0'),
  C('bloomgoo', 'slime', ['petal'], '#ff9a85'),
  C('dandelion', 'fluff', ['petal'], '#f4f8e0'),
  C('candleslime', 'slime', ['moss', 'fire'], '#ffe6b0'),
  C('glowmochi', 'slime', ['moss', 'ice'], '#bfefff'),
  C('fireflyjelly', 'slime', ['moss', 'feather'], '#b8f27a', { lift: 0.1 }),
  C('neoneel', 'slime', ['moss', 'storm'], '#2fb5a8', { lift: 0.06 }),
  C('lotuslamp', 'slime', ['moss', 'petal'], '#ffe89a'),
  C('steambun', 'slime', ['fire', 'ice'], '#ffc08a'),
  C('phoenixjelly', 'slime', ['fire', 'feather'], '#ff8a4a', { lift: 0.1 }),
  C('volcanojelly', 'slime', ['fire', 'storm'], '#c9322a'),
  C('firerose', 'slime', ['fire', 'petal'], '#ff9a6a'),
  C('frostbutterfly', 'slime', ['ice', 'feather'], '#9be7ff', { lift: 0.1 }),
  C('hailcloud', 'slime', ['ice', 'storm'], '#8fa6c8', { lift: 0.1 }),
  C('blossomcone', 'slime', ['ice', 'petal'], '#c8f5e0'),
  C('zapkite', 'slime', ['feather', 'storm'], '#ffe45c', { lift: 0.1 }),
  C('bloomhummer', 'slime', ['feather', 'petal'], '#ff9a85', { lift: 0.12 }),
  C('trumpetbloom', 'slime', ['storm', 'petal'], '#ff8f7a'),
  C('hearthcat', 'fluff', ['moss', 'fire'], '#e9a86a'),
  C('snowbunny', 'fluff', ['moss', 'ice'], '#f7fbff'),
  C('glowmoth', 'fluff', ['moss', 'feather'], '#f5eed8', { lift: 0.1 }),
  C('bulblamb', 'fluff', ['moss', 'storm'], '#fff3a0'),
  C('budhedgehog', 'fluff', ['moss', 'petal'], '#ffb3a0'),
  C('steamalpaca', 'fluff', ['fire', 'ice'], '#ffc9a0'),
  C('blazegriffin', 'fluff', ['fire', 'feather'], '#ffb04a'),
  C('crackerraccoon', 'fluff', ['fire', 'storm'], '#a9a4b8'),
  C('sunflowercub', 'fluff', ['fire', 'petal'], '#e8a05a'),
  C('frostglider', 'fluff', ['ice', 'feather'], '#b8d4ea', { lift: 0.08 }),
  C('blizzardseal', 'fluff', ['ice', 'storm'], '#f4faff'),
  C('snowfawn', 'fluff', ['ice', 'petal'], '#fff6ec'),
  C('thunderchick', 'fluff', ['feather', 'storm'], '#8fa0c8'),
  C('petalbat', 'fluff', ['feather', 'petal'], '#c98a5a', { lift: 0.1 }),
  C('cheerpom', 'fluff', ['storm', 'petal'], '#ff9a85'),
  C('mossturtle', 'rock', ['moss'], '#8fd8a8'),
  C('lavadillo', 'rock', ['fire'], '#ff8a2e'),
  C('geodecrab', 'rock', ['ice'], '#bfe6ff'),
  C('gargoyle', 'rock', ['feather'], '#a8b4cc'),
  C('thunderrhino', 'rock', ['storm'], '#f2d27a'),
  C('bloomsnail', 'rock', ['petal'], '#ffb3a0'),
  C('kilntoad', 'rock', ['moss', 'fire'], '#e0a070'),
  C('frostpangolin', 'rock', ['moss', 'ice'], '#bfe0f0'),
  C('glowmanta', 'rock', ['moss', 'feather'], '#7fc8c0', { lift: 0.12 }),
  C('voltbeetle', 'rock', ['moss', 'storm'], '#b8ff6a'),
  C('bloomlion', 'rock', ['moss', 'petal'], '#f0d8a8'),
  C('hotspringcapy', 'rock', ['fire', 'ice'], '#ffd0b0'),
  C('lavadrake', 'rock', ['fire', 'feather'], '#ff7a3c', { lift: 0.1 }),
  C('thunderanky', 'rock', ['fire', 'storm'], '#c9502a'),
  C('incensepot', 'rock', ['fire', 'petal'], '#d8c0e8'),
  C('frostpuffin', 'rock', ['ice', 'feather'], '#d6f0ff'),
  C('thunderwalrus', 'rock', ['ice', 'storm'], '#9fb4d0'),
  C('frostkoala', 'rock', ['ice', 'petal'], '#e0e6f8'),
  C('thundertotem', 'rock', ['feather', 'storm'], '#ffe45c', { lift: 0.1 }),
  C('bloompiggy', 'rock', ['feather', 'petal'], '#ffb0bc', { lift: 0.08 }),
  C('rockstar', 'rock', ['storm', 'petal'], '#e8a0a8'),
];
for (const c of CREATURES) Object.assign(c, traitsOf(c.seed, c.magics));
export const CR = Object.fromEntries(CREATURES.map(c => [c.id, c]));

// The same recipe always gives the same creature, wherever it is brewed and in whatever slot order.
export function brew(seedId, magicIds) {
  const ms = sortMagics([...new Set(magicIds.filter(Boolean))]);
  return CREATURES.find(c => c.seed === seedId && c.magics.length === ms.length && c.magics.every((m, i) => m === ms[i])) || null;
}

// 30 orders; every customer comes back with a harder request (six of them a third time for the rock seed). unlock =
// ingredients that become available here, slot2 = the second magic slot opens here. Rhythm: 1–4 one ingredient;
// 5 two ingredients stack; 6–7 new ingredient + three needs; 8 the first "No"; 10 storm + a cancelled trait that helps;
// 13 the rock seed (sturdy); 17 petal; 22 "no rocks!" turns sturdy into a trap; 30 the one-recipe finale.
// ids are stable save keys, so the rock orders o25–o30 sit between the older ones in play order.
export const ORDERS = [
  { id: 'o01', client: 'watchman',   need: ['glow'],                   forbid: [],                          unlock: ['slime', 'moss'] },
  { id: 'o02', client: 'lulu',       need: ['fluffy'],                 forbid: [],                          unlock: ['fluff'] },
  { id: 'o03', client: 'grill',      need: ['fire'],                   forbid: [],                          unlock: ['fire'] },
  { id: 'o04', client: 'icecream',   need: ['soft', 'cold'],           forbid: [],                          unlock: ['ice'] },
  { id: 'o05', client: 'polar',      need: ['fluffy', 'glow', 'cold'], forbid: [],                          unlock: [], slot2: true },
  { id: 'o06', client: 'postmaster', need: ['soft', 'glow', 'fly'],    forbid: [],                          unlock: ['feather'] },
  { id: 'o07', client: 'grill',      need: ['fluffy', 'fire', 'fly'],  forbid: [],                          unlock: [] },
  { id: 'o08', client: 'curtain',    need: ['fluffy', 'glow'],         forbid: ['fire'],                    unlock: [] },
  { id: 'o09', client: 'lulu',       need: ['soft', 'glow', 'cold'],   forbid: [],                          unlock: [] },
  { id: 'o10', client: 'watchman',   need: ['glow', 'electric'],       forbid: ['noisy'],                   unlock: ['storm'] },
  { id: 'o11', client: 'icecream',   need: ['cold', 'fly'],            forbid: ['fluffy'],                  unlock: [] },
  { id: 'o12', client: 'party',      need: ['fire', 'noisy'],          forbid: ['soft'],                    unlock: [] },
  { id: 'o25', client: 'grill',      need: ['sturdy', 'fire'],         forbid: [],                          unlock: ['rock'] },
  { id: 'o13', client: 'courier',    need: ['fly', 'electric'],        forbid: ['fluffy'],                  unlock: [] },
  { id: 'o14', client: 'astronomer', need: ['glow', 'fly'],            forbid: ['fire', 'active', 'fluffy'], unlock: [] },
  { id: 'o26', client: 'watchman',   need: ['sturdy', 'glow', 'quiet'], forbid: ['fire'],                   unlock: [] },
  { id: 'o15', client: 'granny',     need: ['fluffy', 'fragrant', 'glow'], forbid: ['fire'],                unlock: ['petal'] },
  { id: 'o16', client: 'catlady',    need: ['clingy'],                 forbid: ['fluffy', 'noisy', 'fire'], unlock: [] },
  { id: 'o27', client: 'icecream',   need: ['sturdy', 'cold'],         forbid: ['noisy'],                   unlock: [] },
  { id: 'o17', client: 'postmaster', need: ['fly', 'fragrant'],        forbid: ['soft'],                    unlock: [] },
  { id: 'o18', client: 'party',      need: ['electric', 'noisy', 'fragrant'], forbid: ['soft'],             unlock: [] },
  { id: 'o28', client: 'lulu',       need: ['glow', 'fly'],            forbid: ['sturdy'],                  unlock: [] },
  { id: 'o19', client: 'polar',      need: ['fluffy', 'cold', 'electric'], forbid: [],                      unlock: [] },
  { id: 'o20', client: 'curtain',    need: ['glow', 'fragrant'],       forbid: ['fire'],                    unlock: [] },
  { id: 'o29', client: 'postmaster', need: ['sturdy', 'fly'],          forbid: ['noisy'],                   unlock: [] },
  { id: 'o21', client: 'courier',    need: ['fire', 'fly'],            forbid: ['fluffy'],                  unlock: [] },
  { id: 'o22', client: 'granny',     need: ['soft', 'glow', 'quiet', 'fire'], forbid: [],                   unlock: [] },
  { id: 'o23', client: 'catlady',    need: ['fluffy', 'glow'],         forbid: ['quiet', 'fire'],           unlock: [] },
  { id: 'o24', client: 'astronomer', need: ['glow', 'electric'],       forbid: ['fluffy', 'noisy'],         unlock: [] },
  { id: 'o30', client: 'party',      need: ['sturdy', 'noisy', 'fragrant'], forbid: [],                     unlock: [] },
];

export function availableAt(orderIndex) {
  const s = new Set();
  for (let i = 0; i <= orderIndex; i++) ORDERS[i].unlock.forEach(m => s.add(m));
  return MATERIALS.filter(m => s.has(m.id)).map(m => m.id);
}
export const magicSlotsAt = orderIndex => (ORDERS.slice(0, orderIndex + 1).some(o => o.slot2) ? 2 : 1);

// Pure trait judgement: every need present, no forbidden trait present. Any creature that passes is correct.
export function judge(order, creature) {
  const has = new Set(creature.traits);
  const met = order.need.filter(t => has.has(t));
  const missing = order.need.filter(t => !has.has(t));
  const violated = order.forbid.filter(t => has.has(t));
  return { ok: missing.length === 0 && violated.length === 0, met, missing, violated };
}

export function reachable(orderIndex) {
  const avail = new Set(availableAt(orderIndex)), slots = magicSlotsAt(orderIndex);
  return CREATURES.filter(c => avail.has(c.seed) && c.magics.length <= slots && c.magics.every(m => avail.has(m)));
}
export function solutions(orderIndex) { return reachable(orderIndex).filter(c => judge(ORDERS[orderIndex], c).ok); }
