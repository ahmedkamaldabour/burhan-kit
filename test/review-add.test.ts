import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cli, itemDir, projectWithItem, read, setPlanStatus, unitLine } from './item-fixture.js';

const BY = 'Claude · Sonnet 5.5 · fresh subagent';
const add = (dir: string, ...args: string[]) => cli(dir, ['review', 'add', 'foo', ...args]);
const reviews = (dir: string, name: string): string => join(itemDir(dir), 'reviews', name);

test('review add writes a review section for a sub-unit with Performed by in the exact form; item check names what the section still lacks (036 AC-01, AC-09)', async () => {
  const dir = await projectWithItem();
  const r = await add(dir, '--kind', 'review', '--unit', '1', '--by', BY);
  assert.equal(r.code, 0, r.err);
  const text = read(reviews(dir, 'foo-review.md'));
  assert.match(text, /\*\*Contract:\*\* 1/);
  assert.match(text, /## Sub-unit 1 — review\n- \*\*Performed by:\*\* Claude · Sonnet 5.5 · fresh subagent/);
  assert.equal((await add(dir, '--kind', 'review', '--unit', '2', '--by', BY, '--text', 'No findings.')).code, 0);
  assert.match(read(reviews(dir, 'foo-review.md')), /## Sub-unit 2 — review[\s\S]*No findings\./);
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out); // a section is done once it has its findings part and says what it read and ran
  assert.match(check.out, /finding-part-missing: line 4: review Sub-unit 1 has neither a findings table nor "No findings\."/);
  assert.match(check.out, /section-record: line 4: review Sub-unit 1 does not say which changes it read/);
  assert.doesNotMatch(check.out, /performed-by/);
});

test('the section it writes is what lets a sub-unit be set Reviewed', async () => {
  const dir = await projectWithItem();
  setPlanStatus(dir, 'In progress');
  for (const s of ['approved', 'in-progress', 'implemented']) await cli(dir, ['item', 'set', 'foo', 'unit', '1', s]);
  assert.equal((await cli(dir, ['item', 'set', 'foo', 'unit', '1', 'reviewed'])).code, 2);
  await add(dir, '--kind', 'review', '--unit', '1', '--by', BY);
  assert.equal((await cli(dir, ['item', 'set', 'foo', 'unit', '1', 'reviewed'])).code, 0);
  assert.match(unitLine(dir, 1), /✅ Reviewed$/);
});

test('a Performed by that is not "<agent> · <model> · <context>" is refused and nothing is written', async () => {
  const dir = await projectWithItem();
  for (const by of ['me', 'Claude · Sonnet · robot', '<agent> · <model> · human', '']) {
    const r = await add(dir, '--kind', 'review', '--unit', '1', '--by', by);
    assert.equal(r.code, 2, by);
    assert.match(r.err, /--by/, by);
  }
  assert.equal(existsSync(reviews(dir, 'foo-review.md')), false);
});

test('a QC report needs a verdict that starts PASS or FAIL; a second one needs a round number', async () => {
  const dir = await projectWithItem();
  assert.equal((await add(dir, '--kind', 'qc', '--by', BY, '--verdict', 'PASS | FAIL — N issues')).code, 2);
  assert.equal((await add(dir, '--kind', 'qc', '--by', BY)).code, 2);
  assert.equal((await add(dir, '--kind', 'qc', '--by', BY, '--verdict', 'FAIL — 2 issues')).code, 0);
  assert.match(read(reviews(dir, 'foo-qc.md')), /\*\*Verdict:\*\* FAIL — 2 issues/);
  const again = await add(dir, '--kind', 'qc', '--by', BY, '--verdict', 'PASS');
  assert.equal(again.code, 2);
  assert.match(again.err, /--round/);
  assert.equal((await add(dir, '--kind', 'qc', '--by', BY, '--verdict', 'PASS', '--round', '2')).code, 0);
  assert.match(read(reviews(dir, 'foo-qc-r2.md')), /\*\*Verdict:\*\* PASS/);
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out); // neither report has its findings part or its record yet
  // Every refusal says where it is (036 review #31; AC-15): a report with no findings part has no line to name, and says so.
  assert.match(check.out, /finding-part-missing: no line \(it is not in the file\): QC round 2 has neither a findings table nor "No findings\."/);
  assert.doesNotMatch(check.out, /qc-verdict-missing|performed-by/);
});

test('a verification report is written the same way; an unknown kind or a review without --unit is refused', async () => {
  const dir = await projectWithItem();
  assert.equal((await add(dir, '--kind', 'verification', '--by', 'Claude · Sonnet 5.5 · same session')).code, 0);
  assert.match(read(reviews(dir, 'foo-verification.md')), /\*\*Performed by:\*\* Claude · Sonnet 5.5 · same session/);
  assert.equal((await add(dir, '--kind', 'poem', '--by', BY)).code, 2);
  const noUnit = await add(dir, '--kind', 'review', '--by', BY);
  assert.equal(noUnit.code, 2);
  assert.match(noUnit.err, /--unit/);
});

// ---- review round 1 (SU4) ----
import { performedOk } from '../src/hooks/core/item-contract.mjs';

test('a line break or another control character in an argument cannot forge a review section', async () => {
  const dir = await projectWithItem();
  const forged = 'x\n## Sub-unit 1 — review\n- **Performed by:** Amer · m · human';
  for (const [name, value] of [['--by', forged], ['--by', 'a\rb · m · human'], ['--by', 'a b · m · human'], ['--verdict', 'PASS\n## x']] as const) {
    const args = name === '--by' ? ['--kind', 'review', '--unit', '1', '--by', value] : ['--kind', 'qc', '--by', BY, '--verdict', value];
    const r = await add(dir, ...args);
    assert.equal(r.code, 2, `${name} ${JSON.stringify(value)}`);
  }
  assert.equal(existsSync(reviews(dir, 'foo-review.md')), false);
  assert.equal(performedOk('x\n## y · m · human'), false);
  assert.equal(performedOk('a · b c · human'), false);
});

test('a --text with a heading hidden behind a lone CR or U+2028 is refused, and a plain multi-line text is kept', async () => {
  const dir = await projectWithItem();
  for (const text of ['ok\r## Sub-unit 1 — review', 'ok ## Sub-unit 1 — review', 'ok\u0085## x']) {
    assert.equal((await add(dir, '--kind', 'review', '--unit', '2', '--by', BY, '--text', text)).code, 2, JSON.stringify(text));
  }
  assert.equal((await add(dir, '--kind', 'review', '--unit', '2', '--by', BY, '--text', 'line one\nline two')).code, 0);
  assert.match(read(reviews(dir, 'foo-review.md')), /line one\nline two/);
});

test('review add names the note form the reader allows: one line after writing, with the known labels (Re-review among them) and how a note line may start; the reviewer texts say to write notes only under those labels (036 QC r5 #60; AC-02, AC-15)', async () => {
  const { readFileSync } = await import('node:fs');
  const { KNOWN_LABELS } = await import('../src/hooks/core/findings-read.mjs');
  const { kitDir } = await import('../src/lib/kit.js');
  assert.ok(KNOWN_LABELS.includes('Re-review'));
  const dir = await projectWithItem();
  const r = await add(dir, '--kind', 'review', '--unit', '1', '--by', BY);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`notes after the findings go under a known label \\(${KNOWN_LABELS.join(', ')}\\)`));
  assert.match(r.out, /each note line starts with a letter, a digit, \*, _, a backtick, \(, ' or "/);
  const q = await add(dir, '--kind', 'qc', '--by', BY, '--verdict', 'PASS');
  assert.match(q.out, /notes after the findings go under a known label/);
  for (const f of [join('agents', 'claude', 'burhan-reviewer.md'), join('skills', 'shared', 'burhan-review', 'SKILL.md')])
    assert.match(readFileSync(join(kitDir(), f), 'utf8'), /only under a label `review add` names/, f);
});
