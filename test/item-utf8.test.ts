import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cli, itemDir, planFile, project, projectWithItem, read, setPlanStatus, storyFile, write, STATE } from './item-fixture.js';
import { addFinding, addQc, BY, qcDecided, qcFile, reviewFile, withReviews } from './findings-fixture.js';
import { gitProject, startRun } from './autopilot-fixture.js';

// AC-08 and AC-09: an item writer that is handed a file that is not valid UTF-8 refuses and writes nothing; the readers go on.

const OWNER = 'dev-dabour';
/** Latin-1 "café" appended to a file: the byte E9 is not valid UTF-8, and reading the file as text would turn it into U+FFFD. */
const spoil = (path: string): void => writeFileSync(path, Buffer.concat([readFileSync(path), Buffer.from('café\n', 'latin1')]));

/** Every file of the project (the work folder, the state file, the discovery folder) as bytes: two snapshots are equal only when nothing was written. */
function bytes(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const visit = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = join(d, e.name);
      if (e.isDirectory()) visit(p); else out.set(relative(dir, p), readFileSync(p).toString('hex'));
    }
  };
  visit(dir);
  return out;
}

/** One writer: how to bring the item to the state where the command would work, which files to spoil, and the command. */
interface Case { name: string; prepare: (dir: string) => Promise<string[]> | string[]; args: string[]; start?: () => Promise<string> }
const planOnly = (dir: string): string[] => [planFile(dir)];

const CASES: Case[] = [
  { name: 'approve story (the story)', args: ['approve', 'story', 'foo', '--by', OWNER], prepare: (d) => [storyFile(d)] },
  { name: 'approve story (the plan it ticks)', args: ['approve', 'story', 'foo', '--by', OWNER], prepare: planOnly },
  { name: 'approve plan', args: ['approve', 'plan', 'foo', '--by', OWNER], prepare: async (d) => { await cli(d, ['approve', 'story', 'foo', '--by', OWNER]); return planOnly(d); } },
  { name: 'approve qc (the QC report)', args: ['approve', 'qc', 'foo', '--by', OWNER], prepare: async (d) => { await addQc(d); await qcDecided(d); return [qcFile(d)]; } },
  { name: 'gate tick', args: ['gate', 'tick', 'foo', 'completion claim', '--evidence', 'npm test: 12 pass'], prepare: planOnly },
  { name: 'item set unit', args: ['item', 'set', 'foo', 'unit', '1', 'in-progress'], prepare: (d) => { setPlanStatus(d, 'Approved'); write(planFile(d), read(planFile(d)).replace(/· ⬜ Draft$/gm, '· 🟡 Approved')); return planOnly(d); } },
  { name: 'item set plan', args: ['item', 'set', 'foo', 'plan', 'paused'], prepare: (d) => { setPlanStatus(d, 'In progress'); return planOnly(d); } },
  { name: 'deviation add', args: ['deviation', 'add', 'foo', '--unit', '1', '--what', 'a', '--where', 'b', '--output', 'c'], prepare: (d) => { setPlanStatus(d, 'In progress'); return planOnly(d); } },
  { name: 'deviation add --apply', args: ['deviation', 'add', 'foo', '--unit', '1', '--what', 'a', '--where', 'b', '--output', 'c', '--apply', 'known answer, no decision is needed'], prepare: (d) => { setPlanStatus(d, 'In progress'); return planOnly(d); } },
  { name: 'deviation resolve', args: ['deviation', 'resolve', 'foo', '1', '--approved', '--by', OWNER], prepare: async (d) => { setPlanStatus(d, 'In progress'); await cli(d, ['deviation', 'add', 'foo', '--unit', '1', '--what', 'a', '--where', 'b', '--output', 'c']); return planOnly(d); } },
  { name: 'deviation done', args: ['deviation', 'done', 'foo', '1', '--in', 'unit:1'], prepare: async (d) => { setPlanStatus(d, 'In progress'); await cli(d, ['deviation', 'add', 'foo', '--unit', '1', '--what', 'a', '--where', 'b', '--output', 'c']); await cli(d, ['deviation', 'resolve', 'foo', '1', '--approved', '--by', OWNER]); return planOnly(d); } },
  { name: 'review add (appending to the review file)', args: ['review', 'add', 'foo', '--kind', 'review', '--unit', '2', '--by', BY], prepare: async (d) => { await cli(d, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY]); return [reviewFile(d)]; } },
  { name: 'finding add', args: ['finding', 'add', 'foo', '--in', 'review:1', '--severity', 'Minor', '--text', 'a.ts:1 a problem'], prepare: async (d) => { await cli(d, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY]); return [reviewFile(d)]; } },
  { name: 'finding add --none', args: ['finding', 'add', 'foo', '--in', 'review:1', '--none'], prepare: async (d) => { await cli(d, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY]); return [reviewFile(d)]; } },
  { name: 'finding decide', args: ['finding', 'decide', 'foo', '1', '--fixed', 'unit:1', '--by', OWNER], prepare: async (d) => { await cli(d, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY]); await addFinding(d, 'review:1', 'Minor', 'a.ts:1 a problem'); return [reviewFile(d)]; } },
  { name: 'finding decide --entry', args: ['finding', 'decide', 'foo', '--said', 'fix it', '--by', OWNER, '--entry', '1 fixed unit:1'], prepare: async (d) => { await cli(d, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY]); await addFinding(d, 'review:1', 'Minor', 'a.ts:1 a problem'); return [reviewFile(d)]; } },
  { name: 'finding discover', args: ['finding', 'discover', 'foo', '--by', OWNER], prepare: async (d) => { await cli(d, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY]); await addFinding(d, 'review:1', 'Minor', 'a.ts:1 a problem'); return [reviewFile(d)]; } },
  { name: 'item finish', args: ['item', 'finish', 'foo', '--evidence', 'checked by hand'], prepare: (d) => { write(planFile(d), read(planFile(d)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** In progress').replace(/· ⬜ Draft$/gm, '· ✅ Reviewed').replace(/- \[ \]/g, '- [x]')); return planOnly(d); } },
];

for (const c of CASES) {
  test(`AC-08 ${c.name}: a file that is not valid UTF-8 is refused, the message names it, and every file is byte-identical`, async () => {
    const dir = await withReviews([]);
    const spoiled = await c.prepare(dir);
    for (const f of spoiled) spoil(f);
    const before = bytes(dir);
    const r = await cli(dir, c.args);
    assert.equal(r.code, 2, `${r.out}${r.err}`);
    const named = spoiled.some((f) => r.err.includes(f));
    assert.ok(named, `the message names the file: ${r.err}`);
    assert.match(r.err, /is not valid UTF-8: nothing was written/);
    assert.deepEqual(bytes(dir), before, 'a file was written');
  });
}

test('AC-08 item set findings concluded: a findings file that is not valid UTF-8 is refused and nothing is written', async () => {
  const dir = project();
  const made = await cli(dir, ['item', 'new', 'bar', '--type', 'investigation', '--scope', 'bounded']);
  assert.equal(made.code, 0, made.err);
  const file = join(itemDir(dir, 'bar'), 'bar-findings.md');
  spoil(file);
  const before = bytes(dir);
  const r = await cli(dir, ['item', 'set', 'bar', 'findings', 'concluded']);
  assert.equal(r.code, 2, r.out);
  assert.ok(r.err.includes(file) && /is not valid UTF-8: nothing was written/.test(r.err), r.err);
  assert.deepEqual(bytes(dir), before);
});

test('AC-08 approve story: a plan that is not valid UTF-8 stops it before the story is written (no half done approval)', async () => {
  const dir = await projectWithItem();
  spoil(planFile(dir));
  const story = readFileSync(storyFile(dir));
  const r = await cli(dir, ['approve', 'story', 'foo', '--by', OWNER]);
  assert.equal(r.code, 2);
  assert.deepEqual(readFileSync(storyFile(dir)), story, 'the story is still a Draft');
});

const FILE = ['# State', '', '## Now', '', '### alpha', '- **Route:** refactor / bounded · **Mode:** step', '- **Next action:** one', '', '## Waiting on you', '- nothing', ''].join('\n');
test('AC-08 state close: a plan that is not valid UTF-8 stops it before the closed line is written', async () => {
  const dir = project();
  write(join(dir, STATE), FILE);
  const plan = join(itemDir(dir, 'alpha'), 'alpha-implementation-plan.md');
  write(plan, '# p\n- **Route:** refactor / bounded\n- **Overall status:** Completed\n- **Contract:** 1\n');
  spoil(plan);
  const before = bytes(dir);
  const r = await cli(dir, ['state', 'close', 'alpha', '--outcome', 'Done (no QC)', '--commit', '5ae9a09', '--folder', '.burhan/work/alpha']);
  assert.equal(r.code, 2, r.out);
  assert.ok(r.err.includes(plan) && /is not valid UTF-8: nothing was written/.test(r.err), r.err);
  assert.deepEqual(bytes(dir), before, 'the state file and the plan are as they were');
});

test('AC-08 autopilot park: a plan that is not valid UTF-8 stops it before the run is changed', async () => {
  const dir = await gitProject();
  await startRun(dir);
  spoil(planFile(dir));
  const before = bytes(dir);
  const r = await cli(dir, ['autopilot', 'park', 'run-one', 'foo', '--reason', 'it cannot be built as written']);
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /is not valid UTF-8: nothing was written/);
  assert.deepEqual(bytes(dir), before);
});

test('AC-08 a valid UTF-8 plan with non-ASCII text is written back byte-identically outside the line the command changes', async () => {
  const dir = await projectWithItem();
  const cafe = read(planFile(dir)) + '\nCafé — naïve — 日本語 — العربية\n';
  write(planFile(dir), cafe);
  const r = await cli(dir, ['gate', 'tick', 'foo', 'completion claim', '--evidence', 'npm test: 12 pass']);
  assert.equal(r.code, 0, r.err);
  const after = read(planFile(dir)).split('\n');
  const was = cafe.split('\n');
  assert.equal(after.length, was.length);
  const changed = after.map((l, i) => (l === was[i] ? -1 : i)).filter((i) => i >= 0);
  assert.equal(changed.length, 1, 'one line changed');
  assert.match(after[changed[0]!]!, /^- \[x\].*completion claim.* — npm test: 12 pass$/);
  assert.ok(after.includes('Café — naïve — 日本語 — العربية'), 'the non-ASCII line is intact');
});

test('AC-09 the read-only commands on a plan and a story that are not valid UTF-8 do not crash and do not write', async () => {
  const dir = await projectWithItem();
  spoil(planFile(dir));
  spoil(storyFile(dir));
  const before = bytes(dir);
  for (const args of [['guide', 'foo'], ['item', 'check', 'foo'], ['evidence', '--item', 'foo'], ['status'], ['item', 'list']]) {
    const r = await cli(dir, args);
    assert.ok(r.code === 0 || r.code === 1 || r.code === 2, `${args.join(' ')} ended with ${r.code}`);
    assert.doesNotMatch(r.err, /\bat .*\.js:\d+/, `${args.join(' ')} printed a stack trace`);
  }
  assert.deepEqual(bytes(dir), before, 'a read-only command wrote');
  assert.ok(statSync(planFile(dir)).size > 0);
});
