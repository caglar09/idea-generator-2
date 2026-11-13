// Creative lenses shared by the server, the browser, and the tests.
// Pure vanilla ES module: no DOM, no Node-only imports.
//
// When expanding an idea, applying a creative lens injects a distinct divergent
// perspective into the prompt, avoiding repetitive expansions.

/**
 * @typedef {Object} Lens
 * @property {string} id
 * @property {Record<'sv' | 'en' | 'tr', string>} labels
 * @property {string} prompt
 */

/**
 * 5 distinct creative lenses for idea expansion.
 * @type {readonly Lens[]}
 */
export const LENSES = Object.freeze([
  Object.freeze({
    id: 'inversion',
    labels: Object.freeze({
      sv: 'Vänd på antagandet',
      en: 'Invert the Assumption',
      tr: 'Varsayımı Tersine Çevir',
    }),
    prompt:
      'Invert a core assumption of the parent idea: identify what everyone takes for granted in this domain and design a variation that assumes the exact opposite.',
  }),
  Object.freeze({
    id: 'constraint',
    labels: Object.freeze({
      sv: 'Extrem begränsning',
      en: 'Extreme Constraint',
      tr: 'Aşırı Kısıtlama',
    }),
    prompt:
      'Apply an extreme constraint to the idea: what if this had zero budget, had to be testable within 48 hours, or had to operate without any central servers or infrastructure?',
  }),
  Object.freeze({
    id: 'transfer',
    labels: Object.freeze({
      sv: 'Domänöverföring',
      en: 'Cross-Domain Transfer',
      tr: 'Alanlar Arası Transfer',
    }),
    prompt:
      'Transfer a proven mechanism from an entirely different industry, biological system, or gaming mechanic into this problem space to solve it in an unexpected way.',
  }),
  Object.freeze({
    id: 'audience',
    labels: Object.freeze({
      sv: 'Alternativ målgrupp',
      en: 'Shift the Audience',
      tr: 'Hedef Kitleyi Değiştir',
    }),
    prompt:
      'Shift the target audience or paying customer dramatically: who is currently excluded, ignored, or would value this solution 10x more if reframed for their needs?',
  }),
  Object.freeze({
    id: 'mechanism',
    labels: Object.freeze({
      sv: 'Kärnmekanism',
      en: 'Reinvent the Mechanism',
      tr: 'Mekanizmayı Yeniden Kur',
    }),
    prompt:
      'Strip away the surface product format and rebuild the core value proposition using an entirely different underlying delivery mechanism or business model.',
  }),
]);

const LENS_MAP = new Map(LENSES.map((lens) => [lens.id, lens]));

/**
 * Returns matching lens or null for unknown/malformed ids.
 * @param {string | null | undefined} id
 * @returns {Lens | null}
 */
export function getLens(id) {
  if (typeof id !== 'string') return null;
  return LENS_MAP.get(id) || null;
}

/**
 * Picks a creative lens, avoiding recently used lenses when possible.
 * If all lenses were recently used or recentIds is invalid/exhausted,
 * falls back cleanly to the full set of lenses.
 *
 * @param {string[]} [recentIds=[]]
 * @param {() => number} [rng=Math.random]
 * @returns {Lens}
 */
export function pickLens(recentIds = [], rng = Math.random) {
  const recentSet = new Set(Array.isArray(recentIds) ? recentIds : []);
  const available = LENSES.filter((lens) => !recentSet.has(lens.id));
  const pool = available.length > 0 ? available : LENSES;
  const randFn = typeof rng === 'function' ? rng : Math.random;
  const rawIndex = Math.floor(randFn() * pool.length);
  const index = Math.min(pool.length - 1, Math.max(0, rawIndex));
  return pool[index];
}
