import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { cli, planFile, projectWithItem, read, write } from './item-fixture.js';
import { addFinding, finishable, OWNER, withReviews } from './findings-fixture.js';

const WHY = 'the reviewer named the fix and it keeps the approved intent';
const add = (dir: string, ...extra: string[]) => cli(dir, ['deviation', 'add', 'foo', '--unit', '1', '--what', 'review finding 1: a check repeated', '--where', 'src/a.ts:3', '--output', 'RED then GREEN', ...extra]);
const finish = (dir: string) => cli(dir, ['item', 'finish', 'foo', '--evidence', 'npm test: pass, run by hand']);
const rowLine = (dir: string, n: number): string => read(planFile(dir)).split('\n').find((l) => l.startsWith(`| ${n} | `)) ?? '';

/** Item foo with its plan approved, a review section for each sub-unit and finding #1 of Sub-unit 1 without a decision. */
async function withFinding(): Promise<string> {
  const dir = await withReviews([1, 2]);
  await cli(dir, ['approve', 'story', 'foo', '--by', OWNER]);
  const plan = await cli(dir, ['approve', 'plan', 'foo', '--by', OWNER]);
  if (plan.code !== 0) throw new Error(plan.err);
  await addFinding(dir, 'review:1', 'Minor', 'src/a.ts:3 a check is repeated');
  await cli(dir, ['finding', 'add', 'foo', '--in', 'review:2', '--none']);
  return dir;
}

test('deviation add --finding writes the finding the row fixes in its own cell, and the header gets the column (AC-06)', async () => {
  const dir = await withFinding();
  const r = await add(dir, '--finding', '1', '--apply', WHY);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^deviation: row 1 fixes finding #1; a fixed decision on that finding points to it \(finding decide --entry "1 fixed deviation:1"\), and item finish waits for the owner's decision$/m);
  const plan = read(planFile(dir));
  assert.match(plan, /^\| # \| Sub-unit \| What \| Where \| Output \| Status \| Decision \| Carried out in \| Finding \|$/m);
  assert.match(plan, /^\|---\|----------\|------\|-------\|--------\|--------\|----------\|--------------\|-------\|$/m);
  assert.match(rowLine(dir, 1), /\| applied \| applied by the agent · \d{4}-\d{2}-\d{2} — the reviewer named the fix and it keeps the approved intent \|  \| #1 \|$/);
  const plain = await add(dir);
  assert.equal(plain.code, 0, plain.err);
  assert.match(rowLine(dir, 2), /\| open \|  \|  \|$/, 'a row with no finding keeps eight cells');
  assert.doesNotMatch((await cli(dir, ['item', 'check', 'foo'])).out, /deviation-row/, 'an eight-cell row under the nine-column header is not a problem');
  assert.equal((await cli(dir, ['deviation', 'resolve', 'foo', '2', '--approved', '--by', OWNER])).code, 0);
  assert.doesNotMatch(read(planFile(dir)), /\| Finding \| Finding \|/, 'the column is added once');
});

test('--finding names a finding the item has and that has no decision yet; it is an option of deviation add only (AC-06)', async () => {
  const dir = await withFinding();
  for (const [value, message] of [['x', /--finding is the number of the finding/], ['9', /the item has no finding #9 that is read/]] as const) {
    const r = await add(dir, '--finding', value);
    assert.equal(r.code, 2, value);
    assert.match(r.err, message, value);
  }
  await cli(dir, ['finding', 'decide', 'foo', '1', '--accepted', 'cosmetic only', '--by', OWNER]);
  const decided = await add(dir, '--finding', '1');
  assert.equal(decided.code, 2);
  assert.match(decided.err, /finding #1 is already decided \(accepted: cosmetic only\): a row that fixes it now would contradict that decision/);
  const resolve = await cli(dir, ['deviation', 'resolve', 'foo', '1', '--approved', '--by', OWNER, '--finding', '1']);
  assert.equal(resolve.code, 2);
  assert.match(resolve.err, /--finding is only for deviation add/);
});

test('item finish waits until the decision of the linked finding points back to the row, naming both (AC-06)', async () => {
  const dir = await withFinding();
  assert.equal((await add(dir, '--finding', '1', '--apply', WHY)).code, 0);
  await finishable(dir);
  const open = await finish(dir);
  assert.equal(open.code, 2);
  assert.match(open.err, /1 without a decision \(#1 Minor\)/);
  assert.match(open.err, /deviation-finding: line \d+: Deviations row 1 fixes finding #1 \(reviews\/foo-review\.md:\d+\), which has no decision: the owner decides it, and the decision that fits is fixed deviation:1/);
  assert.equal((await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'deviation:1', '--by', OWNER])).code, 0);
  const review = `${planFile(dir).replace(/foo-implementation-plan\.md$/, 'reviews/foo-review.md')}`;
  write(review, read(review).replace(/\| fixed \| deviation 1 \|/, '| fixed | unit 1 |')); // a decision that disagrees, by hand: finding decide refuses to write one
  const other = await finish(dir);
  assert.equal(other.code, 2);
  assert.match(other.err, /Deviations row 1 fixes finding #1 \(reviews\/foo-review\.md:\d+\), but that finding is decided fixed \(unit 1\), not fixed by deviation 1: the owner's decision and the row disagree/);
  write(review, read(review).replace(/\| fixed \| unit 1 \|/, '| fixed | deviation 1 |')); // the owner's decision put right (here by hand: a decision is not overwritten by the command)
  const ok = await finish(dir);
  assert.equal(ok.code, 0, ok.err);
});

test('resolve and done keep the finding cell; a Finding cell that is not "#<n>" is named by item check (AC-06, AC-02)', async () => {
  const dir = await withFinding();
  assert.equal((await add(dir, '--finding', '1')).code, 0);
  assert.equal((await cli(dir, ['deviation', 'resolve', 'foo', '1', '--approved', '--by', OWNER])).code, 0);
  assert.match(rowLine(dir, 1), /\| approved \| dev-dabour · \d{4}-\d{2}-\d{2} \|  \| #1 \|$/);
  assert.equal((await cli(dir, ['deviation', 'done', 'foo', '1', '--in', 'unit:1'])).code, 0);
  assert.match(rowLine(dir, 1), /\| unit:1 \| #1 \|$/);
  write(planFile(dir), read(planFile(dir)).replace('| unit:1 | #1 |', '| unit:1 | the first one |'));
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.match(check.out, /deviation-finding: line \d+: Deviations row 1: the Finding cell "the first one" is not "#<n>": deviation add --finding <n> writes it/);
});

test('a finding is fixed by one row: deviation add --finding refuses while another row that is not rejected names it, naming that row (AC-06, review finding 21)', async () => {
  const dir = await withFinding();
  assert.equal((await add(dir, '--finding', '1')).code, 0);
  const twice = await add(dir, '--finding', '1', '--apply', WHY);
  assert.equal(twice.code, 2);
  assert.match(twice.err, /Deviations row 1 already fixes finding #1: the owner's decision points to one row/);
  assert.equal(rowLine(dir, 2), '', 'nothing written');
  assert.equal((await cli(dir, ['deviation', 'resolve', 'foo', '1', '--rejected', '--by', OWNER])).code, 0);
  const again = await add(dir, '--finding', '1', '--apply', WHY);
  assert.equal(again.code, 0, again.err);
  assert.match(rowLine(dir, 2), /\| #1 \|$/, 'a rejected row frees the finding');
});

test('a rejected row\'s finding link neither blocks nor counts: item finish skips it (AC-06, review finding 22)', async () => {
  const dir = await withFinding();
  assert.equal((await add(dir, '--finding', '1')).code, 0);
  assert.equal((await cli(dir, ['deviation', 'resolve', 'foo', '1', '--rejected', '--by', OWNER])).code, 0);
  assert.equal((await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:1', '--by', OWNER])).code, 0);
  await finishable(dir);
  const done = await finish(dir);
  assert.equal(done.code, 0, done.err);
  assert.doesNotMatch(done.out + done.err, /Deviations row 1 fixes finding/);
});

test('an open row whose finding is decided otherwise (by hand) names the command that clears the link (AC-06)', async () => {
  const dir = await withFinding();
  assert.equal((await add(dir, '--finding', '1', '--apply', WHY)).code, 0);
  assert.equal((await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'deviation:1', '--by', OWNER])).code, 0);
  write(planFile(dir), read(planFile(dir)).replace(/\| applied \| applied by the agent · [^|]*\|  \| #1 \|/, '| open |  |  | #1 |'));
  const review = `${planFile(dir).replace(/foo-implementation-plan\.md$/, 'reviews/foo-review.md')}`;
  write(review, read(review).replace(/\| fixed \| deviation 1 \|/, '| fixed | unit 1 |'));
  await finishable(dir);
  const r = await finish(dir);
  assert.equal(r.code, 2);
  assert.match(r.err, /Deviations row 1 fixes finding #1 \(reviews\/foo-review\.md:\d+\), but that finding is decided fixed \(unit 1\), not fixed by deviation 1: the owner's decision and the row disagree; the row is open, so the owner's rejection clears it: burhan deviation resolve foo 1 --rejected --by <owner's name>/);
});

test('finding decide refuses a fixed decision that does not point to the row naming the finding, and writes nothing (AC-06, review finding 23)', async () => {
  const dir = await withFinding();
  const review = `${planFile(dir).replace(/foo-implementation-plan\.md$/, 'reviews/foo-review.md')}`;
  assert.equal((await add(dir, '--finding', '1', '--apply', WHY)).code, 0);
  const before = read(review);
  const one = await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:2', '--by', OWNER]);
  assert.equal(one.code, 2);
  assert.match(one.err, /Deviations row 1 fixes finding #1: a fixed decision on it points to that row \(--entry "1 fixed deviation:1"\); accepted or discovery stay the owner's choice; nothing was written/);
  assert.doesNotMatch(one.err, /--rejected/, 'an applied row is not rejected');
  const many = await cli(dir, ['finding', 'decide', 'foo', '--said', 'fixed in the second sub-unit', '--by', OWNER, '--entry', '1 fixed unit:2']);
  assert.equal(many.code, 2);
  assert.match(many.err, /entry 1 .*Deviations row 1 fixes finding #1: a fixed decision on it points to that row/);
  assert.equal(read(review), before, 'nothing written');
  const ok = await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'deviation:1', '--by', OWNER]);
  assert.equal(ok.code, 0, ok.err);
});

test('a linked row binds only a fixed decision: accepted and discovery stay the owner\'s choice, and item finish takes them, the row staying as history (AC-06, review finding 23)', async () => {
  for (const how of ['accepted', 'discovery', 'discover'] as const) {
    const dir = await withFinding();
    assert.equal((await add(dir, '--finding', '1', '--apply', WHY)).code, 0);
    if (how === 'discovery') {
      mkdirSync(join(dir, '.burhan', 'discovery'), { recursive: true });
      writeFileSync(join(dir, '.burhan', 'discovery', 'later.md'), '# later\n');
    }
    const r = how === 'accepted' ? await cli(dir, ['finding', 'decide', 'foo', '1', '--accepted', 'cosmetic only', '--by', OWNER])
      : how === 'discovery' ? await cli(dir, ['finding', 'decide', 'foo', '1', '--discovery', 'later.md', '--by', OWNER])
      : await cli(dir, ['finding', 'discover', 'foo', '--by', OWNER]);
    assert.equal(r.code, 0, `${how}: ${r.err}`);
    assert.match(rowLine(dir, 1), /\| #1 \|$/, `${how}: the row stays as history`);
    await finishable(dir);
    const done = await finish(dir);
    assert.equal(done.code, 0, `${how}: ${done.err}`);
    assert.doesNotMatch(done.out + done.err, /Deviations row 1 fixes finding/, how);
  }
});

test('an open row naming the finding: the refusal of a fixed decision elsewhere also names the rejection that frees it (AC-06)', async () => {
  const dir = await withFinding();
  assert.equal((await add(dir, '--finding', '1')).code, 0);
  const r = await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:2', '--by', OWNER]);
  assert.equal(r.code, 2);
  assert.match(r.err, /Deviations row 1 fixes finding #1: a fixed decision on it points to that row \(--entry "1 fixed deviation:1"\); accepted or discovery stay the owner's choice; the row is open: the owner approves it first \(burhan deviation resolve foo 1 --approved --by <owner's name>\), or rejects it to fix the finding another way \(burhan deviation resolve foo 1 --rejected --by <owner's name>\)/);
});
