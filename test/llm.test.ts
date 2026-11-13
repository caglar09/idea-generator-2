import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLLM, formatIdeaDetails, formatLineage } from '../server/llm.ts';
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
  assert.equal(seen.length, 1);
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
  assert.equal(seen[0].temperature, 0.7);
  assert.equal(out.idea.title, 'Sharper');
  assert.match(seen[0].user, /Hard to deploy\./);
});

test('combine includes details for both parents, lineages, and avoidHint when provided', async () => {
  const seen: ChatRequest[] = [];
  const llm = makeLLM(async (r) => {
    seen.push(r);
    return { value: { title: 'Hybrid', pitch: 'Combined pitch.' }, costUsd: 0.001 };
  });
  const out = await llm.combine({
    model: 'test:m',
    flow: { system: 'sys', expand: 'exp', combine: 'cmb' },
    board: { goal: 'Goal' },
    a: { title: 'Parent A', pitch: 'Pitch A', originality: 5, feasibility: 3, impact: 4, reason: 'High cost' } as any,
    b: { title: 'Parent B', pitch: 'Pitch B', originality: 3, feasibility: 5, impact: 3, reason: 'Lacks moat' } as any,
    existingTitles: ['Parent A', 'Parent B'],
    lang: 'sv',
    lineageA: [{ title: 'Root A', pitch: 'Ancestor A' }],
    lineageB: [{ title: 'Root B', pitch: 'Ancestor B' }],
    avoidHint: 'Too similar to existing idea "Clone". Produce a genuinely distinct mechanism.',
  });
  assert.equal(seen.length, 1);
  assert.equal(out.idea.title, 'Hybrid');
  assert.match(seen[0].user, /Parent A: Pitch A/);
  assert.match(seen[0].user, /Originality 5.*Feasibility 3.*Impact 4/i);
  assert.match(seen[0].user, /High cost/);
  assert.match(seen[0].user, /Parent B: Pitch B/);
  assert.match(seen[0].user, /Originality 3.*Feasibility 5.*Impact 3/i);
  assert.match(seen[0].user, /Lacks moat/);
  assert.match(seen[0].user, /Root A/);
  assert.match(seen[0].user, /Root B/);
  assert.match(seen[0].user, /AVOIDANCE GUIDANCE/);
  assert.match(seen[0].user, /Too similar to existing idea "Clone"/);
});

test('expand is backward compatible without lineage or lens', async () => {
  const seen: ChatRequest[] = [];
  const llm = makeLLM(async (r) => {
    seen.push(r);
    return { value: { ideas: [{ title: 'Plain', pitch: 'Idea' }] }, costUsd: 0 };
  });
  const res = await llm.expand({
    model: 'test:m',
    flow: { system: 'sys', expand: 'exp', combine: 'cmb' },
    board: { goal: 'Goal' },
    idea: { title: 'Basic', pitch: 'Simple' },
    existingTitles: [],
    lang: 'en',
  });
  assert.equal(res.ideas.length, 1);
  assert.match(seen[0].user, /Basic: Simple/);
  assert.doesNotMatch(seen[0].user, /Scores:/);
  assert.doesNotMatch(seen[0].user, /Lineage/);
  assert.doesNotMatch(seen[0].user, /Creative lens/);
});

test('formatIdeaDetails handles various combinations of scores and reasons', () => {
  assert.equal(formatIdeaDetails({ title: 'T', pitch: 'P' }), 'T: P');
  assert.equal(
    formatIdeaDetails({ title: 'T', pitch: 'P', originality: 4, feasibility: 3, impact: 5 }),
    'T: P\n(Scores: Originality 4/5, Feasibility 3/5, Impact 5/5)',
  );
  assert.equal(
    formatIdeaDetails({ title: 'T', pitch: 'P', reason: 'Needs work' }),
    'T: P\n(Scores: Jury note: Needs work)',
  );
  assert.equal(
    formatIdeaDetails({ title: 'T', pitch: 'P', originality: 4, feasibility: 3, impact: 5, reason: 'Great idea' }),
    'T: P\n(Scores: Originality 4/5, Feasibility 3/5, Impact 5/5 — Jury note: Great idea)',
  );
});

test('formatLineage caps at 3 items and ignores empty/undefined', () => {
  assert.equal(formatLineage(undefined), '');
  assert.equal(formatLineage([]), '');
  const items = [
    { title: 'Gen 1', pitch: 'First' },
    { title: 'Gen 2', pitch: 'Second' },
    { title: 'Gen 3', pitch: 'Third' },
    { title: 'Gen 4', pitch: 'Fourth' },
  ];
  const formatted = formatLineage(items);
  assert.doesNotMatch(formatted, /Gen 1/);
  assert.match(formatted, /Gen 2/);
  assert.match(formatted, /Gen 3/);
  assert.match(formatted, /Gen 4/);
});
