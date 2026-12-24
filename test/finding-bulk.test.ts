import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cli, read } from './item-fixture.js';
import { addFinding, addQc, OWNER, qcFile, reviewFile, withReviews } from './findings-fixture.js';

const SAID = 'fix the first, accept the second, discovery for the third';
const bulk = (dir: string, ...args: string[]) => cli(dir, ['finding', 'decide', 'foo', ...args]);
const entries = (...e: string[]): string[] => e.flatMap((x) => ['--entry', x]);
const row = (dir: string, id: number, file = reviewFile(dir)): string => read(file).split('\n').find((l) => l.startsWith(`| ${id} |`)) ?? '';
const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const discovery = (dir: string, name: string): void => { mkdirSync(join(dir, '.burhan', 'discovery'), { recursive: true }); writeFileSync(join(dir, '.burhan', 'discovery', name), '# d\n'); };

/** Item foo with a review for sub-unit 1 and three findings: #1 Minor, #2 Important, #3 Critical. */
async function three(): Promise<string> {
  const dir = await withReviews([1]);
  await addFinding(dir, 'review:1', 'Minor', 'src/a.ts:1 minor');
  await addFinding(dir, 'review:1', 'Important', 'src/b.ts:2 important');
  await addFinding(dir, 'review:1', 'Critical', 'src/c.ts:3 critical');
  return dir;
}

test('one run decides several findings: the decision, the pointer with the owner\'s words, and the person with the date in each row (AC-05)', async () => {
  const dir = await three();
  discovery(dir, 'c.md');
  const r = await bulk(dir, '--said', SAID, '--by', OWNER, ...entries('1 fixed unit:1', '2 accepted the check is repeated on purpose', '3 discovery c.md | the code is in a module this item did not change'));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^finding decide: 3 findings decided by dev-dabour \(1 fixed, 1 discovery, 1 accepted\) from the owner's words: "fix the first, accept the second, discovery for the third"\. Every finding has a decision now\.$/m);
  assert.match(r.out, /^ {2}#3 Critical → discovery \(c\.md — outside this item: the code is in a module this item did not change\)$/m);
  assert.doesNotMatch(r.out, /^(skill|next):/m);
  assert.equal(row(dir, 1), `| 1 | Minor | src/a.ts:1 minor | fixed | unit 1 — owner said: "${SAID}" | ${OWNER} · ${today()} |`);
  assert.equal(row(dir, 2), `| 2 | Important | src/b.ts:2 important | accepted | the check is repeated on purpose — owner said: "${SAID}" | ${OWNER} · ${today()} |`);
  assert.equal(row(dir, 3), `| 3 | Critical | src/c.ts:3 critical | discovery | c.md — outside this item: the code is in a module this item did not change — owner said: "${SAID}" | ${OWNER} · ${today()} |`);
  assert.equal((await cli(dir, ['item', 'check', 'foo'])).code, 0);
  const list = (await cli(dir, ['finding', 'list', 'foo'])).out;
  assert.match(list, /3 findings, 0 without a decision \(3 decided\)/);
  assert.match(list, /owner said: "fix the first/);
});

test('one run writes the rows of a review section and of a QC report (AC-05)', async () => {
  const dir = await three();
  await addQc(dir, 'PASS');
  await addFinding(dir, 'qc', 'Minor', 'src/q.ts:7 a QC finding');
  const r = await bulk(dir, '--said', SAID, '--by', OWNER, ...entries('1 fixed unit:1', '4 accepted cosmetic only'));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /2 findings decided/);
  assert.match(r.out, /2 findings have no decision yet\./);
  assert.match(row(dir, 1), /\| fixed \| unit 1 — owner said: /);
  assert.match(row(dir, 4, qcFile(dir)), /\| accepted \| cosmetic only — owner said: /);
});

test('a quote with a double quote and a pipe is stored on one line and read back (AC-05)', async () => {
  const dir = await three();
  const r = await bulk(dir, '--said', 'he said "go" | then ok', '--by', OWNER, ...entries('1 fixed unit:1'));
  assert.equal(r.code, 0, r.err);
  assert.match(read(reviewFile(dir)), /\| fixed \| unit 1 — owner said: "he said 'go' \\\| then ok" \| dev-dabour · /);
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.doesNotMatch(check.out, /finding-row|finding-pointer/, 'the quoted row is read back whole'); // #2 and #3 are still undecided: item check names them (036 AC-01)
  assert.match(check.out, /finding-undecided: line \d+: finding #2/);
  assert.match((await cli(dir, ['finding', 'list', 'foo'])).out, /3 findings, 2 without a decision \(1 decided\)/);
});

test('an entry that is refused writes nothing and is named (AC-06)', async () => {
  const dir = await three();
  discovery(dir, 'c.md');
  assert.equal((await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:1', '--by', OWNER])).code, 0);
  const before = read(reviewFile(dir));
  const cases: Array<[string[], RegExp]> = [
    [['--said', SAID, '--by', OWNER, ...entries('2 fixed unit:1', '9 fixed unit:1')], /entry 2 \("9 fixed unit:1"\): the item has no finding #9 that is read/],
    [['--said', SAID, '--by', OWNER, ...entries('2 fixed unit:1', '1 fixed unit:1')], /entry 2 \("1 fixed unit:1"\): finding #1 is already decided \(fixed: unit 1\); a decision is not overwritten/],
    [['--said', SAID, '--by', OWNER, ...entries('2 fixed')], /entry 1 \("2 fixed"\): an entry is/],
    [['--said', SAID, '--by', OWNER, ...entries('2 fixed step:1')], /entry 1 \("2 fixed step:1"\): fixed takes unit:<N>/],
    [['--said', SAID, '--by', OWNER, ...entries('2 fixed unit:9')], /entry 1 \("2 fixed unit:9"\): the plan has no Sub-unit 9/],
    [['--said', SAID, '--by', OWNER, ...entries('2 discovery nope.md')], /entry 1 \("2 discovery nope\.md"\): the discovery file \.burhan\/discovery\/nope\.md does not exist/],
    [['--said', SAID, '--by', OWNER, ...entries('2 fixed unit:1', '2 fixed unit:1')], /entry 2 \("2 fixed unit:1"\): finding #2 is already in entry 1: one decision per finding/],
    [['--said', SAID, '--by', OWNER, ...entries('3 discovery c.md')], /entry 1 \("3 discovery c\.md"\): a Critical is a discovery only for code this item did not change/],
    [['--said', SAID, '--by', 'Claude', ...entries('2 fixed unit:1')], /--by must be the name of the person who decides/],
    [['--said', SAID, ...entries('2 fixed unit:1')], /--by is needed/],
    [['--said', '', '--by', OWNER, ...entries('2 fixed unit:1')], /--said is needed/],
    [['--said', '...', '--by', OWNER, ...entries('2 fixed unit:1')], /--said is needed/],
    [['--by', OWNER, ...entries('2 fixed unit:1')], /--said is needed/],
    [['--said', 'x'.repeat(401), '--by', OWNER, ...entries('2 fixed unit:1')], /--said is at most 400 characters/],
    [['--said', 'two\nlines', '--by', OWNER, ...entries('2 fixed unit:1')], /--said is one line/],
    [['--said', SAID, '--by', OWNER], /needs at least one --entry/],
  ];
  for (const [args, why] of cases) {
    const r = await bulk(dir, ...args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, why, args.join(' '));
    assert.equal(read(reviewFile(dir)), before, `the review file changed after: ${args.join(' ')}`);
  }
});

test('a Critical accepted is refused with the sentence of the single form, and an Important accepted with fewer than three words is refused (AC-07)', async () => {
  const dir = await three();
  const single = await cli(dir, ['finding', 'decide', 'foo', '3', '--accepted', 'a long and honest reason for leaving it', '--by', OWNER]);
  assert.equal(single.code, 2);
  const sentence = single.err.trim().replace(/^burhan: /, '');
  const r = await bulk(dir, '--said', SAID, '--by', OWNER, ...entries('3 accepted a long and honest reason for leaving it'));
  assert.equal(r.code, 2);
  assert.ok(r.err.includes(sentence), r.err);
  const few = await bulk(dir, '--said', SAID, '--by', OWNER, ...entries('2 accepted a few'));
  assert.equal(few.code, 2);
  assert.match(few.err, /at least one sentence \(an Important is not waved through with a word\)/);
  assert.equal(row(dir, 3), '| 3 | Critical | src/c.ts:3 critical |  |  |  |');
});

test('a bulk run writes nothing through a review file that is a link leaving the project (AC-06)', { skip: process.platform === 'win32' }, async () => {
  const dir = await three();
  const outside = join(mkdtempSync(join(tmpdir(), 'bulk-out-')), 'outside.md');
  const original = read(reviewFile(dir));
  writeFileSync(outside, original);
  rmSync(reviewFile(dir));
  symlinkSync(outside, reviewFile(dir));
  const r = await bulk(dir, '--said', SAID, '--by', OWNER, ...entries('1 fixed unit:1'));
  assert.equal(r.code, 2);
  assert.match(r.err, /entry 1 \("1 fixed unit:1"\): the item has no finding #1 that is read .*reviews\/foo-review\.md is a link and is not read/);
  assert.equal(read(outside), original);
});

test('the bulk form stands apart from the single one and from the other subcommands (AC-05)', async () => {
  const dir = await three();
  const before = read(reviewFile(dir));
  const cases: Array<[string[], RegExp]> = [
    [['decide', 'foo', '--said', 'x y', '--by', OWNER, '--fixed', 'unit:1', ...entries('1 fixed unit:1')], /--said and --entry stand apart from --fixed/],
    [['decide', 'foo', '1', '--said', 'x y', '--by', OWNER, ...entries('1 fixed unit:1')], /unexpected argument: 1/],
    [['list', 'foo', '--said', 'x y'], /--said and --entry are only for finding decide/],
    [['discover', 'foo', '--by', OWNER, '--entry', '1 fixed unit:1'], /--said and --entry are only for finding decide/],
    [['add', 'foo', '--in', 'review:1', '--none', '--entry', '1 fixed unit:1'], /--said and --entry are only for finding decide/],
  ];
  for (const [args, why] of cases) {
    const r = await cli(dir, ['finding', ...args]);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, why, args.join(' '));
  }
  assert.equal(read(reviewFile(dir)), before);
});

test('the single commands keep their rows, and an older review file is read and decided as before (AC-09, AC-11)', async () => {
  const dir = await three();
  const one = await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:1', '--by', OWNER]);
  assert.equal(one.code, 0, one.err);
  assert.equal(row(dir, 1), `| 1 | Minor | src/a.ts:1 minor | fixed | unit 1 | ${OWNER} · ${today()} |`);
  assert.doesNotMatch(one.out, /^(skill|next):/m);
  const disc = await cli(dir, ['finding', 'discover', 'foo', '--by', OWNER]);
  assert.equal(disc.code, 0, disc.err);
  assert.doesNotMatch(disc.out, /^(skill|next):/m);
  assert.match(row(dir, 2), /\| discovery \| /);
  assert.doesNotMatch(row(dir, 2), /owner said/);
  const last = await bulk(dir, '--said', SAID, '--by', OWNER, ...entries('3 fixed unit:1'));
  assert.equal(last.code, 0, last.err);
  assert.doesNotMatch(last.out, /^(skill|next):/m);
  assert.match(row(dir, 3), /\| fixed \| unit 1 — owner said: /);
  assert.doesNotMatch(row(dir, 1), /owner said/);
  assert.match((await cli(dir, ['finding', 'list', 'foo'])).out, /3 findings, 0 without a decision \(3 decided\)/);
});

test('--said and an entry reason refuse a comment mark or a fence marker anywhere, code spans included, and write nothing (Deviations rows 58-60)', async () => {
  const dir = await three();
  discovery(dir, 'c.md');
  const before = read(reviewFile(dir));
  const cases: [string[], RegExp][] = [
    [['--said', 'fix it <!-- later', '--by', OWNER, ...entries('1 fixed unit:1')], /--said holds an HTML comment opener: .*write the mark in words .*nothing was written/],
    [['--said', 'fix it, see `-->`', '--by', OWNER, ...entries('1 fixed unit:1')], /--said holds an HTML comment closer: /],
    [['--said', SAID, '--by', OWNER, ...entries('2 accepted the `~~~` is fine')], /entry 1 .*--accepted holds a tilde fence: /],
    [['--said', SAID, '--by', OWNER, ...entries('3 discovery c.md | outside, see ``` here')], /entry 1 .*--outside holds a backtick fence: /],
  ];
  for (const [args, err] of cases) {
    const r = await bulk(dir, ...args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, err);
    assert.equal(read(reviewFile(dir)), before, 'nothing was written');
  }
});
