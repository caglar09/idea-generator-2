import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LENSES, getLens, pickLens } from '../public/js/lenses.js';

test('defines 5 distinct creative lenses with sv, en, and tr labels', () => {
  assert.equal(LENSES.length, 5);
  const ids = new Set(LENSES.map((l) => l.id));
  assert.equal(ids.size, 5);
  const expectedIds = ['inversion', 'constraint', 'transfer', 'audience', 'mechanism'];
  for (const expected of expectedIds) {
    assert.ok(ids.has(expected), `expected lens id ${expected} to be defined`);
  }
  for (const l of LENSES) {
    assert.ok(l.labels.sv && l.labels.en && l.labels.tr);
    assert.ok(l.prompt.length > 20);
  }
});

test('getLens returns matching lens or null for unknown/malformed ids', () => {
  assert.equal(getLens('inversion')?.id, 'inversion');
  assert.equal(getLens('constraint')?.id, 'constraint');
  assert.equal(getLens('transfer')?.id, 'transfer');
  assert.equal(getLens('audience')?.id, 'audience');
  assert.equal(getLens('mechanism')?.id, 'mechanism');
  assert.equal(getLens('unknown'), null);
  assert.equal(getLens('<script>'), null);
  assert.equal(getLens(null), null);
  assert.equal(getLens(undefined), null);
  assert.equal(getLens(''), null);
  // @ts-expect-error test non-string types
  assert.equal(getLens(123), null);
});

test('pickLens avoids recently used lenses and falls back cleanly when all were used', () => {
  const recent = LENSES.slice(0, 4).map((l) => l.id);
  const picked = pickLens(recent, () => 0);
  assert.equal(picked.id, LENSES[4].id);
  const full = LENSES.map((l) => l.id);
  assert.ok(getLens(pickLens(full, () => 0).id) !== null);

  // Default parameters check
  const randomPick = pickLens();
  assert.ok(getLens(randomPick?.id) !== null);
});
