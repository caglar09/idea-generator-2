// Evolution autopilot: decides the next move. Pure, no DOM, no network.
//
// Not random merging: parents are picked by tournament selection on the
// judge's score, so strong ideas get more children. Now and then it "mutates"
// instead, expanding a strong idea that has not been expanded yet, which
// brings new material into the pool.

import { fitness, scoreSum } from './score.js';

export const pairKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Tokenizes text into Unicode alphanumeric words of length >= 2. */
function tokenize(text) {
  if (typeof text !== 'string') return [];
  return text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
}

/**
 * Jaccard word similarity between two texts (0..1).
 * Returns 0 for disjoint or empty texts.
 */
export function jaccardSimilarity(a, b) {
  const tokensA = new Set(tokenize(a));
  const tokensB = new Set(tokenize(b));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Checks whether candidate idea is a near-duplicate of any existing idea
 * based on title + pitch similarity.
 */
export function isNearDuplicate(candidate, existing, threshold = 0.65) {
  if (!candidate || !Array.isArray(existing) || existing.length === 0) return false;
  const textOf = (item) => `${item?.title ?? ''} ${item?.pitch ?? ''}`.trim();
  const candText = textOf(candidate);
  if (!candText) return false;
  for (const ex of existing) {
    if (!ex) continue;
    const exText = textOf(ex);
    if (jaccardSimilarity(candText, exText) >= threshold) return true;
  }
  return false;
}

const CRITERIA = ['originality', 'feasibility', 'impact'];

/**
 * Computes complementarity score between two ideas:
 * - Keyword overlap: -1 if overlap > 0.5, +1.5 if both have keywords and overlap === 0.
 * - Axis complementarity: +1.5 if either idea's lowest criterion (<= 2) matches a >= 4 criterion on partner.
 * - Returns 0 if keywords or subscores are missing.
 */
export function complementarityScore(a, b) {
  if (!a || !b) return 0;
  if (!Array.isArray(a.keywords) || !Array.isArray(b.keywords)) return 0;
  if (a.keywords.length === 0 || b.keywords.length === 0) return 0;
  for (const c of CRITERIA) {
    if (!Number.isInteger(a[c]) || !Number.isInteger(b[c])) return 0;
  }

  // Keywords overlap
  const kwA = new Set(a.keywords.map((k) => String(k).toLowerCase()));
  const kwB = new Set(b.keywords.map((k) => String(k).toLowerCase()));

  let kwScore = 0;
  if (kwA.size > 0 && kwB.size > 0) {
    let inter = 0;
    for (const k of kwA) {
      if (kwB.has(k)) inter++;
    }
    const union = new Set([...kwA, ...kwB]).size;
    const overlap = union > 0 ? inter / union : 0;
    if (overlap > 0.5) {
      kwScore = -1;
    } else if (overlap === 0) {
      kwScore = 1.5;
    }
  }

  // Axis complementarity
  const minA = Math.min(a.originality, a.feasibility, a.impact);
  const minB = Math.min(b.originality, b.feasibility, b.impact);

  let compAxis = false;
  if (minA <= 2) {
    for (const c of CRITERIA) {
      if (a[c] === minA && b[c] >= 4) {
        compAxis = true;
        break;
      }
    }
  }
  if (!compAxis && minB <= 2) {
    for (const c of CRITERIA) {
      if (b[c] === minB && a[c] >= 4) {
        compAxis = true;
        break;
      }
    }
  }

  const axisScore = compAxis ? 1.5 : 0;
  return kwScore + axisScore;
}

/** Ideas that can breed: judged or hand-medalled. */
export function population(ideas) {
  return ideas.filter((i) => fitness(i) != null);
}

/** Pairs that must not be bred again: already combined, or parent and child. */
export function usedPairs(ideas, edges) {
  const kindOf = new Map(ideas.map((i) => [i.id, i.kind]));
  const parentsOf = new Map();
  const used = new Set();
  for (const e of edges) {
    used.add(pairKey(e.from, e.to));
    if (!parentsOf.has(e.to)) parentsOf.set(e.to, []);
    parentsOf.get(e.to).push(e.from);
  }
  for (const [child, parents] of parentsOf) {
    if (kindOf.get(child) === 'combine' && parents.length === 2) used.add(pairKey(parents[0], parents[1]));
  }
  return used;
}

/** Ideas that already have expand-children. */
export function expandedIds(ideas, edges) {
  const kindOf = new Map(ideas.map((i) => [i.id, i.kind]));
  const out = new Set();
  for (const e of edges) if (kindOf.get(e.to) === 'expand') out.add(e.from);
  return out;
}

function tournament(pool, k, rng, scoreFn = fitness) {
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < k; i++) {
    const c = pool[Math.floor(rng() * pool.length)];
    const score = scoreFn(c);
    if (!best || score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

/**
 * @param {Array} ideas  ideas on the board (with id, kind, scores)
 * @param {Array} edges  {from, to}
 * @param {object} opts  rng, busy (Set of ids being worked on), inFlight (Set of pair keys),
 *                       mutationRate, refineRate, k (tournament size)
 * @returns {{type:'combine', a, b} | {type:'expand', idea} | {type:'refine', idea} | null}
 */
export function nextMove(ideas, edges, opts = {}) {
  const {
    rng = Math.random,
    busy = new Set(),
    inFlight = new Set(),
    mutationRate = 0.2,
    refineRate = 0,
    k = 3,
  } = opts;
  const pool = population(ideas).filter((i) => !busy.has(i.id));
  const expanded = expandedIds(ideas, edges);
  const used = usedPairs(ideas, edges);

  const bestUnexpanded = () =>
    [...pool].sort((a, b) => fitness(b) - fitness(a)).find((i) => !expanded.has(i.id));

  if (pool.length >= 3 && mutationRate > 0 && rng() < refineRate) {
    const eligible = pool.filter((i) => {
      const sum = scoreSum(i);
      return (
        sum != null &&
        sum >= 9 &&
        sum <= 12 &&
        typeof i.reason === 'string' &&
        i.reason.trim().length > 0 &&
        !expanded.has(i.id)
      );
    });
    if (eligible.length > 0) {
      eligible.sort((a, b) => fitness(b) - fitness(a));
      return { type: 'refine', idea: eligible[0] };
    }
  }

  if (pool.length < 3 || rng() < mutationRate) {
    const idea = bestUnexpanded();
    if (idea) return { type: 'expand', idea };
  }

  if (pool.length >= 2) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const a = tournament(pool, k, rng);
      const rest = pool.filter((i) => i.id !== a.id);
      const b = tournament(rest, k, rng, (c) => fitness(c) + complementarityScore(a, c));
      const key = pairKey(a.id, b.id);
      if (used.has(key) || inFlight.has(key)) continue;
      return { type: 'combine', a, b };
    }
  }

  const idea = bestUnexpanded();
  return idea ? { type: 'expand', idea } : null;
}

/**
 * Has quality moved? Mean fitness of the first and the latest `window` bred
 * ideas (seeds and guests excluded: a bare topic scores low by design and
 * would flatter the climb, and guests were bred on another board), plus the best so far.
 */
export function evolutionStats(ideas, window = 8) {
  const bred = ideas
    .filter((i) => i.kind !== 'seed' && i.kind !== 'guest' && fitness(i) != null)
    .sort((a, b) => a.id - b.id);
  const mean = (xs) => (xs.length ? xs.reduce((s, i) => s + fitness(i), 0) / xs.length : null);
  const generation = ideas.reduce((g, i) => Math.max(g, i.generation || 0), 0);
  return {
    count: bred.length,
    generation,
    first: mean(bred.slice(0, window)),
    latest: bred.length > window ? mean(bred.slice(-window)) : null,
    best: bred.length ? Math.max(...bred.map(fitness)) : null,
  };
}
