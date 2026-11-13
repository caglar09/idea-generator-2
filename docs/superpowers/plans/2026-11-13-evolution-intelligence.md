# Faz 1: Evrim & Üretim Zekâsı Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mevcut fikir üretme, evrimsel seçilim ve otopilot döngüsünü veritabanı şemasını bozmadan ve ekstra arka plan maliyeti yaratmadan daha özgün, eleştiri-farkında ve çeşitli hale getirmek.

**Architecture:** Tarayıcı ve sunucu arasında paylaşılan saf ES modülleri (`public/js/lenses.js`, `public/js/evolve.js`) üzerinden lens rotasyonu, tamamlayıcılık puanlaması, kelime benzerliği kontrolü ve hedefli `refine` seçimi yürütülür. `server/llm.ts` ebeveynlerin O/F/I skorları, jüri gerekçeleri (`reason`) ve soy kütüğü (`lineage`) ile promptları zenginleştirir; `server/engine.ts` `refine` hamlesini şema değişikliği olmadan `kind: 'expand'` altında kaydeder ve `public/js/app.js` sağ panelde isteğe bağlı lens seçici ile "Keskinleştir" butonunu sunar.

**Tech Stack:** Node 25+ native TypeScript (`node --test`), SQLite (`node:sqlite`), Vanilla ES Modules, CSS.

**Spec:** [docs/superpowers/specs/2026-11-13-evolution-intelligence-design.md](file:///Users/caglar/Desktop/Frontend/idea-generator-2/docs/superpowers/specs/2026-11-13-evolution-intelligence-design.md)

## Global Constraints

- Node 25+ runs `server/*.ts` directly; frontend is vanilla ES modules; zero build step; no new npm dependencies.
- Text in DOM must go through `dom.js` text nodes (`h()`, `clear()`, `toast()`), never `innerHTML`.
- SQLite `ideas.kind` constraint remains `CHECK (kind IN ('seed', 'expand', 'combine', 'guest'))`; `refine` outputs are stored as `kind: 'expand'` with a single parent edge.
- Medal thresholds remain code-computed in `public/js/score.js` (bronze ≥ 9, silver ≥ 11, gold ≥ 13).
- Existing 50 tests in `npm test` must continue to pass without weakening assertions (`mutationRate: 0` in `nextMove` must keep returning `'combine'`).
- All code identifiers, comments, and commit messages are in English; UI copy covers `sv`, `en`, and `tr`.

## Review Focus

- **Unknown or malformed `lens` in `POST /api/ideas/:id/expand` (e.g. `"<script>"` or `"invalid"`):** Must never throw 500 or inject raw text into prompts; falls back to automatic rotation (`pickLens`). Covered in Task 1 and Task 4 tests.
- **Calling `refine` on an unjudged idea or one with an empty `reason`:** Manual `POST /api/ideas/:id/refine` must still succeed by tightening the core mechanism, while automatic `nextMove()` only selects judged 9–12 ideas with non-empty `reason`. Covered in Task 2 and Task 4 tests.
- **Partial idea fixtures in `evolve.js` (missing `keywords`, `originality`, `feasibility`, `impact`):** `complementarityScore()` and `nextMove()` must never produce `NaN` and must fall back cleanly to `0` bonus. Covered in Task 2 tests.
- **All generated ideas being near-duplicates during `combine` or `expand`:** Duplicate guard must cap retries at most 1 attempt and never enter an infinite loop or return an empty list. Covered in Task 4 tests.
- **Unicode characters in Turkish/Swedish ideas (`ğ, ü, ş, ı, ö, ç, å, ä`) during similarity comparison:** Tokenizer in `jaccardSimilarity()` must use Unicode letter/number matching (`\p{L}\p{N}`) so accented words are compared accurately. Covered in Task 2 tests.

---

### File Structure

- Create: `public/js/lenses.js` — Shared pure module defining the 5 creative lenses (`inversion`, `constraint`, `transfer`, `audience`, `mechanism`), localized labels (`sv`, `en`, `tr`), `getLens()`, and `pickLens()`.
- Create: `test/lenses.test.ts` — Unit tests for lens lookup, fallback, and non-repeating rotation.
- Modify: `public/js/evolve.js` — Add `jaccardSimilarity()`, `isNearDuplicate()`, `complementarityScore()`, complementarity-aware second-parent selection in `nextMove()`, and `refine` candidate selection when `mutationRate > 0`.
- Modify: `test/score-evolve.test.ts` — Unit tests for Unicode `jaccardSimilarity`, `complementarityScore`, missing-field resilience, and `refine` move selection vs `mutationRate: 0`.
- Modify: `server/llm.ts` — Add `formatIdeaWithVerdict()`, inject `lineage`, `reason`, O/F/I scores, and optional `lens` into `expand()` and `combine()`, and add `refine()`.
- Modify: `server/engine.ts` — Pass `lineage(id, 3)` to `expand`/`combine`, manage per-board lens rotation memory (`recentLenses`), add `refine(ideaId)`, add 1-retry near-duplicate guard on `combine`, and handle `move.type === 'refine'` in `autoStep()`.
- Modify: `server/app.ts` — Accept optional `{ lens }` in `POST /api/ideas/:id/expand` and add `POST /api/ideas/:id/refine`.
- Modify: `test/api.test.ts` & `test/autopilot.test.ts` — Integration tests for lineage/reason prompt injection, invalid lens fallback, `POST /api/ideas/:id/refine`, duplicate guard cap, and `autoStep` refine flow.
- Modify: `public/js/i18n.js`, `public/js/app.js`, `public/style.css` — Add localized lens labels + refine UI copy, `<select>` lens picker next to `expand`, and `✨ Refine` button in the idea detail panel.

---

### Task 1: Shared Creative Lenses Module (`public/js/lenses.js`)

**Files:**
- Create: `public/js/lenses.js`
- Create: `test/lenses.test.ts`

**Interfaces:**
- Produces:
  - `LENSES`: `readonly { id: string; labels: Record<'sv' | 'en' | 'tr', string>; prompt: string }[]`
  - `getLens(id?: string | null): Lens | null`
  - `pickLens(recentIds?: string[], rng?: () => number): Lens`

- [ ] **Step 1: Write the failing test in `test/lenses.test.ts`**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LENSES, getLens, pickLens } from '../public/js/lenses.js';

test('defines 5 distinct creative lenses with sv, en, and tr labels', () => {
  assert.equal(LENSES.length, 5);
  const ids = new Set(LENSES.map((l) => l.id));
  assert.equal(ids.size, 5);
  for (const l of LENSES) {
    assert.ok(l.labels.sv && l.labels.en && l.labels.tr);
    assert.ok(l.prompt.length > 20);
  }
});

test('getLens returns matching lens or null for unknown/malformed ids', () => {
  assert.equal(getLens('inversion')?.id, 'inversion');
  assert.equal(getLens('unknown'), null);
  assert.equal(getLens('<script>'), null);
  assert.equal(getLens(null), null);
});

test('pickLens avoids recently used lenses and falls back cleanly when all were used', () => {
  const recent = LENSES.slice(0, 4).map((l) => l.id);
  const picked = pickLens(recent, () => 0);
  assert.equal(picked.id, LENSES[4].id);
  const full = LENSES.map((l) => l.id);
  assert.ok(getLens(pickLens(full, () => 0).id) !== null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/lenses.test.ts`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../public/js/lenses.js`

- [ ] **Step 3: Implement `public/js/lenses.js`**

Create the pure module exporting `LENSES` (`inversion`, `constraint`, `transfer`, `audience`, `mechanism`), `getLens(id)`, and `pickLens(recentIds = [], rng = Math.random)` with no DOM or Node-only imports so both server and browser import it directly.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/lenses.test.ts`
Expected: PASS (3/3 tests passing)

- [ ] **Step 5: Commit**

```bash
git add public/js/lenses.js test/lenses.test.ts
git commit -m "feat: add shared creative lenses module for expand rotation"
```

---

### Task 2: Diversity-Aware Selection, Duplicate Similarity, and `refine` Move (`public/js/evolve.js`)

**Files:**
- Modify: `public/js/evolve.js:1-104`
- Modify: `test/score-evolve.test.ts:1-113`

**Interfaces:**
- Consumes: `fitness`, `scoreSum` from `public/js/score.js`
- Produces in `public/js/evolve.js`:
  - `jaccardSimilarity(a: string, b: string): number`
  - `isNearDuplicate(candidate: { title: string; pitch?: string }, existing: { title: string; pitch?: string }[], threshold?: number): boolean`
  - `complementarityScore(a: IdeaLike, b: IdeaLike): number`
  - Updated `nextMove(ideas, edges, opts?: { rng?: () => number; busy?: Set<number>; inFlight?: Set<string>; mutationRate?: number; refineRate?: number; k?: number }): { type: 'combine', a, b } | { type: 'expand', idea } | { type: 'refine', idea } | null`

- [ ] **Step 1: Write failing tests in `test/score-evolve.test.ts`**

Add tests covering:
1. `jaccardSimilarity` handles Unicode (`'Şehir içi gürültü azaltma'` vs `'Şehir içi gürültü önleme'`) accurately (`> 0.4` and `< 1`) and returns `0` for disjoint or empty texts.
2. `isNearDuplicate` detects near-identical title+pitch pairs at threshold `0.65` while allowing distinct ones.
3. `complementarityScore` returns `0` when `keywords` or subscores (`originality`, `feasibility`, `impact`) are missing (no `NaN`), rewards disjoint keywords + complementary weak/strong axes (`> 0`), and penalizes identical keywords (`< 0`).
4. `nextMove` with `mutationRate: 0` still always returns `'combine'` on a 9–12 pool (preserving existing contract), while with default `mutationRate > 0` and `refineRate: 1`, a judged idea scoring 9–12 with non-empty `reason` and not yet in `expandedIds` is returned as `{ type: 'refine', idea }`; unjudged or empty-`reason` ideas are skipped for automatic `refine`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/score-evolve.test.ts`
Expected: FAIL with missing exports (`jaccardSimilarity`, `complementarityScore`, `isNearDuplicate`)

- [ ] **Step 3: Implement `jaccardSimilarity`, `isNearDuplicate`, `complementarityScore`, and update `nextMove` in `public/js/evolve.js`**

- Tokenize using `text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []`.
- In `complementarityScore(a, b)`: compute keyword overlap ratio (`-1` if overlap > 0.5, `+1.5` if both have keywords and overlap === 0) plus `+1.5` if either idea's lowest criterion (`<= 2`) matches a `>= 4` criterion on the partner. Guard every field check with `Number.isInteger` and `Array.isArray` so missing fields return `0`.
- In `nextMove`:
  - Only consider `{ type: 'refine', idea }` when `pool.length >= 3 && mutationRate > 0 && rng() < refineRate`. Eligible candidates have `9 <= scoreSum(i) <= 12`, non-empty `i.reason?.trim()`, and `!expanded.has(i.id)`. Pick highest `fitness` candidate.
  - When picking partner `b` in `combine`, run `k` tournament candidates for `b` and pick the highest `fitness(c) + complementarityScore(a, c)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/score-evolve.test.ts`
Expected: PASS (all existing + new tests passing)

- [ ] **Step 5: Commit**

```bash
git add public/js/evolve.js test/score-evolve.test.ts
git commit -m "feat(evolve): add complementarity scoring, duplicate detection, and refine move"
```

---

### Task 3: Critique, Lineage, Lens, and `refine()` Prompts (`server/llm.ts`)

**Files:**
- Modify: `server/llm.ts:1-243`
- Modify: `test/api.test.ts` (or add focused unit assertions in `test/llm.test.ts` — preferred: `test/llm.test.ts` with fake `ChatFn` so `api.test.ts` stays clean and fast)

**Interfaces:**
- Consumes: `Lens` shape (`{ id, prompt }`)
- Produces in `server/llm.ts`:
  - Updated `expand({ model, flow, board, idea, existingTitles, lang, lineage?, lens? })`
  - Updated `combine({ model, flow, board, a, b, existingTitles, lang, lineageA?, lineageB?, avoidHint? })`
  - New `refine({ model, flow, board, idea, existingTitles, lang, lineage? }) -> Promise<{ idea: Pitch; costUsd: number }>` (uses `schemaName: 'refine'`, `schema: PITCH_SCHEMA`)

- [ ] **Step 1: Write the failing test in `test/llm.test.ts`**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLLM } from '../server/llm.ts';
import type { ChatRequest } from '../server/providers.ts';

test('expand includes jury scores, reason, lineage, and lens prompt when provided', async () => {
  const seen: ChatRequest[] = [];
  const llm = makeLLM(async (r) => {
    seen.push(r);
    return { value: { ideas: [{ title: 'A', pitch: 'B' }] }, costUsd: 0 };
  });
  await llm.expand({
    model: 'test:m',
    flow: { system: 'sys', expand: 'exp', combine: 'cmb' },
    board: { goal: 'Goal' },
    idea: { title: 'Parent', pitch: 'Pitch', originality: 5, feasibility: 2, impact: 4, reason: 'Too expensive.' } as any,
    lineage: [{ title: 'Grandparent', pitch: 'Root pitch' }] as any,
    lens: { id: 'inversion', prompt: 'Flip who pays for the service.' },
    existingTitles: ['Parent'],
    lang: 'en',
  });
  assert.match(seen[0].user, /Too expensive\./);
  assert.match(seen[0].user, /Originality 5.*Feasibility 2.*Impact 4/i);
  assert.match(seen[0].user, /Grandparent/);
  assert.match(seen[0].user, /Flip who pays/);
});

test('refine sends schemaName refine and targets the jury weakness', async () => {
  const seen: ChatRequest[] = [];
  const llm = makeLLM(async (r) => {
    seen.push(r);
    return { value: { title: 'Sharper', pitch: 'Cheaper mechanism.' }, costUsd: 0 };
  });
  const out = await llm.refine({
    model: 'test:m',
    flow: { system: 'sys', expand: 'exp', combine: 'cmb' },
    board: { goal: 'Goal' },
    idea: { title: 'Draft', pitch: 'Rough', originality: 4, feasibility: 2, impact: 4, reason: 'Hard to deploy.' } as any,
    existingTitles: ['Draft'],
    lang: 'tr',
  });
  assert.equal(seen[0].schemaName, 'refine');
  assert.equal(out.idea.title, 'Sharper');
  assert.match(seen[0].user, /Hard to deploy\./);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/llm.test.ts`
Expected: FAIL (`llm.refine is not a function` and missing verdict/lens strings in `expand`)

- [ ] **Step 3: Update `server/llm.ts`**

- Add `formatIdeaDetails(i: Pitch & Partial<{ originality: number | null; feasibility: number | null; impact: number | null; reason: string | null }>)` to format `title: pitch` plus `(Scores: Originality X/5, Feasibility Y/5, Impact Z/5 — Jury note: ...)` whenever scores/reason exist.
- Add `formatLineage(lineage?: Pitch[])` (at most 3 items) when provided and non-empty.
- Update `expand()` to include `formatIdeaDetails(a.idea)`, `formatLineage(a.lineage)`, and `a.lens ? \`Creative lens (${a.lens.id}): ${a.lens.prompt}\` : ''`.
- Update `combine()` to include `formatIdeaDetails(a.a)`, `formatIdeaDetails(a.b)`, optional `lineageA`/`lineageB`, and optional `avoidHint` (used on duplicate retry).
- Add `refine()` using `PITCH_SCHEMA`, `schemaName: 'refine'`, `temperature: 0.7`, explicitly instructing the model to keep the core mechanism while fixing the jury's critique (or tightening clarity/feasibility when `reason` is empty).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/llm.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/llm.ts test/llm.test.ts
git commit -m "feat(llm): enrich expand/combine with critique and lineage, add refine prompt"
```

---

### Task 4: Engine Operations, Duplicate Guard, Autopilot `refine`, and HTTP Routes (`server/engine.ts`, `server/app.ts`)

**Files:**
- Modify: `server/engine.ts:76-295,440-474`
- Modify: `server/app.ts:268-276`
- Modify: `test/api.test.ts`
- Modify: `test/autopilot.test.ts`

**Interfaces:**
- Consumes: `getLens`, `pickLens` from `public/js/lenses.js`; `isNearDuplicate` from `public/js/evolve.js`; `llm.refine` from `server/llm.ts`
- Produces:
  - `engine.expand(ideaId: number, opts?: { lens?: string })`
  - `engine.refine(ideaId: number)`
  - `engine.autoStep(boardId: number)` returning `{ did: 'idle' | 'judge' | 'expand' | 'combine' | 'refine', ... }`
  - `POST /api/ideas/:id/expand` accepting `{ lens?: string }`
  - `POST /api/ideas/:id/refine` returning `{ idea, edges }`

- [ ] **Step 1: Write failing tests in `test/api.test.ts` and `test/autopilot.test.ts`**

In `test/api.test.ts`:
1. `POST /api/ideas/:id/expand` with `{ lens: 'constraint' }` injects the constraint lens prompt; `{ lens: 'bogus<script>' }` safely falls back to a valid rotated lens without error; `{ lens: 'none' }` injects no lens.
2. `POST /api/ideas/:id/refine` creates 1 child stored with `kind === 'expand'`, `generation === parent.generation + 1`, single edge `[parent.id -> child.id]`, queues background judgement, and returns `{ idea, edges }` (also works on an unjudged seed with no `reason`).
3. Duplicate guard in `combine`: if `fakeChat` returns an identical title+pitch to an existing board idea on first attempt, `combine` retries at most once with an `avoidHint` (total 2 LLM calls, never loops forever even if second attempt is still identical).

In `test/autopilot.test.ts`:
4. Update fake chat to handle `r.schemaName === 'refine'` and verify `autoStep()` executes `'refine'` when `nextMove` selects a 9–12 idea with a `reason`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/api.test.ts test/autopilot.test.ts`
Expected: FAIL (404 on `/refine`, lens not passed, no duplicate retry)

- [ ] **Step 3: Implement changes in `server/engine.ts` and `server/app.ts`**

- In `server/engine.ts`:
  - Keep `const recentLenses = new Map<number, string[]>()` inside `createEngine`.
  - Helper `resolveLens(boardId: number, requested?: string)`:
    - If `requested === 'none'` return `undefined`.
    - If `requested && requested !== 'auto'`, return `getLens(requested) ?? pickLens(recentLenses.get(boardId))`.
    - Otherwise pick via `pickLens(recentLenses.get(boardId))`, append to `recentLenses` (cap length at 3).
  - In `doExpand(parentId, opts)`: fetch `lineage = repo.lineage(parent.id, 3)`, resolve lens, pass `{ ..., lineage, lens }` to `llm.expand`.
  - In `doCombine(boardId, aId, bId)`: fetch `lineageA = repo.lineage(a.id, 2)`, `lineageB = repo.lineage(c.id, 2)`, `existing = repo.listIdeas(board.id)`. Call `llm.combine`; if `isNearDuplicate(idea, existing, 0.72)`, perform at most 1 retry passing `avoidHint: \`Too similar to existing idea "${idea.title}". Produce a genuinely distinct mechanism.\``.
  - Add `doRefine(parentId)` & exported `refine(ideaId)`: calls `llm.refine`, places at `arcPositions(parent, grandparent, 1)[0]`, inserts via `repo.insertIdea({ ..., kind: 'expand', generation: parent.generation + 1 }, [parent.id])`, emits `'ideas'` and `'edges'`, and `queueJudge([created.id])`.
  - In `autoStep(boardId)`: handle `move.type === 'refine'` by calling `doRefine(move.idea.id)` and `judgeAll([r.idea.id])`, returning `{ did: 'refine', ids: [r.idea.id] }`.
- In `server/app.ts`:
  - Update `POST /api/ideas/:id/expand` to pass `{ lens: typeof b?.lens === 'string' ? b.lens : undefined }`.
  - Add `['POST', /^\/api\/ideas\/(\d+)\/refine$/, ([id]) => engine.refine(+id)]`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/api.test.ts test/autopilot.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/engine.ts server/app.ts test/api.test.ts test/autopilot.test.ts
git commit -m "feat(engine,api): wire lens rotation, duplicate guard, and refine endpoint"
```

---

### Task 5: Right Panel UI (Lens Picker + Refine Button + i18n) (`public/js/app.js`, `public/js/i18n.js`, `public/style.css`)

**Files:**
- Modify: `public/js/i18n.js`
- Modify: `public/js/app.js:198-212,413-420`
- Modify: `public/style.css`

**Interfaces:**
- Consumes: `LENSES` from `./lenses.js` (relative to `public/js/app.js`)
- Uses `dom.js` (`h()`, `toast()`) exclusively — no `innerHTML`.

- [ ] **Step 1: Add i18n strings for `sv`, `en`, and `tr` in `public/js/i18n.js`**

Add keys in all three language dictionaries:
- `lensAuto` (`'Auto (rotera)'` / `'Auto (rotate)'` / `'Otomatik (döndür)'`)
- `lensNone` (`'Ingen lins'` / `'No lens'` / `'Lens yok'`)
- `refine` (`'Förfina'` / `'Refine'` / `'Keskinleştir'`)
- `refineHint` (`'Skapa en skarpare version som löser juryns kritik'` / `'Create a sharper version that fixes the jury critique'` / `'Jüri eleştirisini çözen daha keskin bir sürüm üret'`)

- [ ] **Step 2: Update `public/js/app.js` and `public/style.css`**

- Import `{ LENSES } from './lenses.js'` and `{ getLang }` (already imported) in `public/js/app.js`.
- Update `expand(id, lens)` to send `{ ...(lens ? { lens } : {}) }` to `POST /api/ideas/${id}/expand`.
- Add `refine(id)` mirroring `expand(id)`'s busy/ghost pattern and calling `POST /api/ideas/${id}/refine`, adding returned `r.idea` and `r.edges` to `S.ideas` and `graph`.
- In `renderPanel()` (around lines 413–419):
  - Pair the `＋ expand` button with a compact `<select id="expand-lens" class="lens-select">` containing `auto`, each `LENSES` entry (`l.labels[getLang()] ?? l.labels.en`), and `none`.
  - Add `✨ refine` button (`onclick: () => refine(idea.id)`, `title: t('refineHint')`).
- Add clean compact `.expand-row` and `.lens-select` styles in `public/style.css` matching existing `.btn` height and dark canvas theme.

- [ ] **Step 3: Run full test suite and syntax check**

Run: `npm test && node --check public/js/app.js && node --check public/js/i18n.js && node --check public/js/lenses.js && node --check public/js/evolve.js`
Expected: All tests in `npm test` PASS with 0 failures and all frontend ES modules pass syntax check.

- [ ] **Step 4: Commit**

```bash
git add public/js/i18n.js public/js/app.js public/style.css
git commit -m "feat(ui): add creative lens selector and refine action to idea panel"
```

---

## Self-Review Check (Plan Verification)
- **Spec coverage:** Creative lenses (`Task 1`, `Task 4`, `Task 5`), critique + lineage context (`Task 3`, `Task 4`), complementarity selection & duplicate guard (`Task 2`, `Task 4`), zero-migration `refine` (`Task 2`, `Task 3`, `Task 4`, `Task 5`). No gaps.
- **Type & signature consistency:** `LENSES`, `getLens`, `pickLens`, `jaccardSimilarity`, `isNearDuplicate`, `complementarityScore`, `llm.refine`, `engine.refine`, `POST /api/ideas/:id/refine` match identically across all 5 tasks.
- **Global constraints respected:** Zero build step, no new npm packages, no DB schema migration, no `innerHTML`, `mutationRate: 0` test preserved.
