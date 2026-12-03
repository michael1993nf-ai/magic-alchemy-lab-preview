// Reused studio module (迷宫填色 src/i18n.js). All player-visible text goes through t(key) (LOC-2). Tables: locale/<lang>.json; missing keys fall back to English.
export const LANGS = ['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'es', 'pt-BR', 'fr', 'de', 'id', 'ru'];
// each language named in itself (endonyms are shown as is in every language, so they are not translation keys)
export const LANG_NAMES = { en: 'English', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', ja: '日本語', ko: '한국어', es: 'Español',
  'pt-BR': 'Português (Brasil)', fr: 'Français', de: 'Deutsch', id: 'Bahasa Indonesia', ru: 'Русский' };
let lang = 'en', asked = 0;
const tables = { en: {} };

export function detectLang(saved) {
  if (saved && LANGS.includes(saved)) return saved;
  for (const c of navigator.languages || [navigator.language || 'en']) {
    const l = c.toLowerCase();
    if (l.startsWith('zh')) return /tw|hk|mo|hant/.test(l) ? 'zh-Hant' : 'zh-Hans';
    if (l.startsWith('pt')) return 'pt-BR';
    const base = l.split('-')[0] === 'in' ? 'id' : l.split('-')[0];
    const hit = LANGS.find(x => x.toLowerCase() === base);
    if (hit) return hit;
  }
  return 'en';
}

async function fetchTable(l) {
  // status 0: the iOS app (Capacitor) answers local files with status 0
  try { const r = await fetch(`locale/${l}.json`); if (r.ok || r.status === 0) return await r.json(); } catch (_) { /* missing table */ }
  return null;
}

// The old language stays until the new table is there; when picks overlap (slow network) the last one wins.
// Resolves true once this pick is in effect, false when a later pick took over.
export async function setLang(l) {
  const n = ++asked, want = LANGS.includes(l) ? l : 'en';
  if (!tables.en.title) tables.en = (await fetchTable('en')) || {};
  if (want !== 'en' && !tables[want]) { const tb = await fetchTable(want); if (tb) tables[want] = tb; }
  if (!tables.en.title && !tables[want]) throw new Error('no language table');   // nothing to show: the boot screen offers a reload
  if (n !== asked) return false;
  lang = tables[want] ? want : 'en';        // its table failed to load: English
  document.documentElement.lang = lang;
  return true;
}
export const getLang = () => lang;

export function t(key, vars) {
  let s = (tables[lang] && tables[lang][key]) ?? tables.en[key] ?? key;
  if (vars) for (const k in vars) s = s.replace(`{${k}}`, vars[k]);
  return s;
}
