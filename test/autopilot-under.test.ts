import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { storyIsApproved } from '../src/hooks/core/item-contract.mjs';
import { cli, planFile, read, setPlanStatus, storyFile, write } from './item-fixture.js';
import { addItem, AT_TERMINAL, editRun, git, gitProject, OWNER, passQc, realCommit, runDirOf, startRun } from './autopilot-fixture.js';
import { addFinding, BY, qcFile, reviewFile, RECORD } from './findings-fixture.js';
import { readRun } from '../src/hooks/core/autopilot-run.mjs';
import { approvalLine, logBefore } from '../src/lib/autopilot-under.js';
import { realTarget } from '../src/lib/fs-safe.js';

const RUN = 'run-one';
const UNDER = `autopilot:${RUN}`;
const STAMP = `pre-authorized by ${OWNER} in run ${RUN}`;
const DATE = '\\d{4}-\\d{2}-\\d{2}';
const gate = (dir: string, text: string): string => read(planFile(dir)).split('\n').find((l) => l.includes(text)) ?? '';
const log = (dir: string, name: 'approvals' | 'decided'): Array<Record<string, unknown>> => (existsSync(join(runDirOf(dir), `${name}.jsonl`)) ? read(join(runDirOf(dir), `${name}.jsonl`)).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>) : []);
/** A project on a live run over `foo` (and `bar`, when asked), the story and the plan of foo approved by the run. */
async function running(stories = 'foo', approved = false): Promise<string> {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, RUN, stories);
  if (approved) {
    assert.equal((await cli(dir, ['approve', 'story', 'foo', '--under', UNDER])).code, 0);
    assert.equal((await cli(dir, ['approve', 'plan', 'foo', '--under', UNDER])).code, 0);
  }
  return dir;
}
/** Item foo with one review section for each sub-unit and a finding of each severity in sub-unit 1, on a live run. */
async function withFindings(): Promise<string> {
  const dir = await running('foo', true);
  for (const n of [1, 2]) assert.equal((await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', String(n), '--by', BY, '--text', 'checked the diff'])).code, 0);
  await addFinding(dir, 'review:1', 'Minor', 'a small thing in src/a.ts:1');
  await addFinding(dir, 'review:1', 'Important', 'a real problem in src/a.ts:2');
  await addFinding(dir, 'review:1', 'Critical', 'a serious problem in src/a.ts:3');
  await cli(dir, ['finding', 'add', 'foo', '--in', 'review:2', '--none']);
  write(join(dir, '.burhan', 'discovery', 'later.md'), '# later\n');
  return dir;
}
const row = (dir: string, n: number): string => read(join(dir, '.burhan', 'work', 'foo', 'reviews', 'foo-review.md')).split('\n').find((l) => l.startsWith(`| ${n} |`)) ?? '';

test('approve story under a run writes the stamp where the owner\'s name stood, ticks the gate, and every check reads it as approved (AC-03, AC-05)', async () => {
  const dir = await running();
  const r = await cli(dir, ['approve', 'story', 'foo', '--under', UNDER]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`story approved by ${STAMP}`));
  assert.match(read(storyFile(dir)), new RegExp(`\\*\\*Status:\\*\\* Approved — ${STAMP} · ${DATE}`));
  assert.equal(storyIsApproved(read(storyFile(dir))), true);
  assert.match(gate(dir, 'Story approved'), /^- \[x\]/);
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 0, check.out + check.err);
  const guide = await cli(dir, ['guide', 'foo']);
  assert.match(guide.out, /stage: plan draft/);
  assert.deepEqual(log(dir, 'approvals').map((l) => [l.item, l.gate, l.by]), [['foo', 'approve story', OWNER]]);
  const status = await cli(dir, ['autopilot', 'status', RUN]);
  assert.match(status.out, /approvals made under the authorization \(1\)[^\n]*\n {4}\S+ · foo · approve story/);
});

test('approve plan under a run needs the approved story as ever, moves the plan to Approved and says in the plan that the run approved it (AC-03)', async () => {
  const dir = await running();
  const early = await cli(dir, ['approve', 'plan', 'foo', '--under', UNDER]);
  assert.equal(early.code, 2);
  assert.match(early.err, /story is not approved yet/);
  await cli(dir, ['approve', 'story', 'foo', '--under', UNDER]);
  const r = await cli(dir, ['approve', 'plan', 'foo', '--under', UNDER]);
  assert.equal(r.code, 0, r.err);
  assert.match(read(planFile(dir)), /\*\*Overall status:\*\* Approved/);
  assert.match(read(planFile(dir)), new RegExp(`^- \\*\\*Approved under:\\*\\* ${STAMP} · ${DATE}$`, 'm'));
  assert.match(gate(dir, 'Plan approved'), /^- \[x\]/);
  assert.equal((await cli(dir, ['item', 'check', 'foo'])).code, 0);
  assert.deepEqual(log(dir, 'approvals').map((l) => l.gate), ['approve story', 'approve plan']);
});

test('approve qc under a run is refused for a QC that is not a PASS or has findings undecided, as ever, and accepts a PASS (AC-03, AC-12)', async () => {
  const dir = await running('foo', true);
  assert.equal((await cli(dir, ['approve', 'qc', 'foo', '--under', UNDER])).code, 2); // no report
  await cli(dir, ['review', 'add', 'foo', '--kind', 'qc', '--by', BY, '--verdict', 'FAIL — 1 issue', '--text', RECORD]);
  const fail = await cli(dir, ['approve', 'qc', 'foo', '--under', UNDER]);
  assert.equal(fail.code, 2);
  assert.match(fail.err, /verdict is not PASS/);
  await cli(dir, ['finding', 'add', 'foo', '--in', 'qc:1', '--none']);
  await cli(dir, ['review', 'add', 'foo', '--kind', 'qc', '--by', BY, '--verdict', 'PASS', '--round', '2', '--text', RECORD]);
  await addFinding(dir, 'qc:2', 'Minor', 'a small thing in src/a.ts:9');
  const open = await cli(dir, ['approve', 'qc', 'foo', '--under', UNDER]);
  assert.equal(open.code, 2);
  assert.match(open.err, /cannot accept the QC: findings are not all decided/);
  await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:1', '--under', UNDER]);
  const ok = await cli(dir, ['approve', 'qc', 'foo', '--under', UNDER]);
  assert.equal(ok.code, 0, ok.err);
  assert.match(read(qcFile(dir, 2)), new RegExp(`^- \\*\\*Accepted by:\\*\\* ${STAMP} · ${DATE}$`, 'm'));
  assert.deepEqual(log(dir, 'approvals').map((l) => l.gate).slice(-2), ['finding decide #1 fixed', 'approve qc']);
});

test('--by keeps refusing an agent\'s name, and --by with --under, and a name that starts like the stamp; nothing is written (AC-03)', async () => {
  const dir = await running();
  for (const [args, err] of [
    [['--by', 'Claude'], /--by must be the name of the person/],
    [['--by', OWNER, '--under', UNDER], /--by and --under together/],
    [['--by', `pre-authorized by ${OWNER} in run ${RUN}`], /is the stamp of an autopilot run/],
    [['--under', 'run-one'], /--under is autopilot:<run id>/],
    [['--under', 'autopilot:'], /--under is autopilot:<run id>/],
  ] as Array<[string[], RegExp]>) {
    const r = await cli(dir, ['approve', 'story', 'foo', ...args]);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, err, args.join(' '));
  }
  assert.equal(storyIsApproved(read(storyFile(dir))), false);
  assert.deepEqual(log(dir, 'approvals'), []);
});

test('--under is refused, and nothing is written, when the run does not exist, is stopped, is past its deadline or a limit, or the item or the branch is wrong (AC-04)', async () => {
  const dir = await running('foo,bar');
  const refused = async (args: string[], err: RegExp, what: string): Promise<void> => {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, what);
    assert.match(r.err, err, what);
    assert.equal(storyIsApproved(read(storyFile(dir))), false, what);
  };
  const approve = ['approve', 'story', 'foo', '--under'];
  await refused([...approve, 'autopilot:run-nope'], /there is no run "run-nope"/, 'a run that does not exist');
  await refused(['approve', 'story', 'bar', '--under', UNDER], /run run-one is on foo: one story at a time/, 'a story that is not the one the run is on');
  git(dir, 'checkout', '-q', 'main');
  await refused([...approve, UNDER], /git is on main, not autopilot\/run-one/, 'the wrong branch');
  await refused(['approve', 'story', 'bar', '--under', UNDER], /git is on main, not autopilot\/run-one/, 'the wrong branch comes before the story that is not current');
  git(dir, 'checkout', '-q', 'autopilot/run-one');
  editRun(dir, RUN, (r) => { r.failures = 2; });
  await refused([...approve, UNDER], /run run-one is not live: 2 failures in a row/, 'a limit');
  editRun(dir, RUN, (r) => { r.failures = 0; r.deadline = '2020-01-01T00:00:00.000Z'; });
  await refused([...approve, UNDER], /not live: the deadline passed/, 'a deadline');
  editRun(dir, RUN, (r) => { r.deadline = '2099-01-01T00:00:00.000Z'; });
  assert.equal((await cli(dir, ['autopilot', 'stop', RUN])).code, 0);
  await refused([...approve, UNDER], /not live: stopped: the kill-switch file STOP exists/, 'the kill switch');
  assert.equal(existsSync(join(runDirOf(dir), 'approvals.jsonl')), false);
});

test('--under is refused for a story that is parked or already done in the run (AC-04, AC-15)', async () => {
  const dir = await running('foo,bar');
  await cli(dir, ['autopilot', 'park', RUN, 'foo', '--reason', 'it cannot be built as written']);
  const parked = await cli(dir, ['approve', 'story', 'foo', '--under', UNDER]);
  assert.equal(parked.code, 2);
  assert.match(parked.err, /foo is parked \(Paused\) in run run-one/);
  const dir2 = await running('foo,bar');
  passQc(dir2);
  await cli(dir2, ['autopilot', 'done', RUN, 'foo', '--commit', realCommit(dir2)]);
  const done = await cli(dir2, ['approve', 'qc', 'foo', '--under', UNDER]);
  assert.equal(done.code, 2);
  assert.match(done.err, /foo is already done in run run-one/);
});

test('under a run a finding is fixed or, when it is not a Critical, left to a discovery; accepted and a Critical discovery are refused (AC-13)', async () => {
  const dir = await withFindings();
  const accepted = await cli(dir, ['finding', 'decide', 'foo', '2', '--accepted', 'it is fine as it is here', '--under', UNDER]);
  assert.equal(accepted.code, 2);
  assert.match(accepted.err, /finding #2: accepted is the owner's alone/);
  const critical = await cli(dir, ['finding', 'decide', 'foo', '3', '--discovery', 'later.md', '--outside', 'the code is outside this item', '--under', UNDER]);
  assert.equal(critical.code, 2);
  assert.match(critical.err, /finding #3 is Critical: under an autopilot run it is fixed, or the story is parked/);
  assert.match(row(dir, 2), /\|\s*\|\s*\|\s*\|$/, 'a refused decision writes nothing');
  const fixed = await cli(dir, ['finding', 'decide', 'foo', '3', '--fixed', 'unit:1', '--under', UNDER]);
  assert.equal(fixed.code, 0, fixed.err);
  assert.match(row(dir, 3), new RegExp(`\\| fixed \\| unit 1 \\| ${STAMP} · ${DATE} \\|$`));
  const discovery = await cli(dir, ['finding', 'decide', 'foo', '1', '--discovery', 'later.md', '--under', UNDER]);
  assert.equal(discovery.code, 0, discovery.err);
  assert.match(row(dir, 1), new RegExp(`\\| discovery \\| later.md \\| ${STAMP} · ${DATE} \\|$`));
  assert.deepEqual(log(dir, 'approvals').slice(-2).map((l) => l.gate), ['finding decide #3 fixed', 'finding decide #1 discovery']);
});

test('several findings are decided under a run in one command, by policy, with no owner\'s words (AC-13)', async () => {
  const dir = await withFindings();
  const said = await cli(dir, ['finding', 'decide', 'foo', '--under', UNDER, '--said', 'go on', '--entry', '1 fixed unit:1']);
  assert.equal(said.code, 2);
  assert.match(said.err, /--said is the owner's own words, and under an autopilot run there are none/);
  const bad = await cli(dir, ['finding', 'decide', 'foo', '--under', UNDER, '--entry', '1 fixed unit:1', '--entry', '2 accepted a reason of several words']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /entry 2 .*accepted is the owner's alone/);
  assert.match(row(dir, 1), /\|\s*\|\s*\|\s*\|$/, 'one refused entry writes nothing');
  const r = await cli(dir, ['finding', 'decide', 'foo', '--under', UNDER, '--entry', '1 fixed unit:1', '--entry', '2 discovery later.md', '--entry', '3 fixed deviation:9']);
  assert.equal(r.code, 2, 'a deviation that does not exist is refused as ever');
  const ok = await cli(dir, ['finding', 'decide', 'foo', '--under', UNDER, '--entry', '1 fixed unit:1', '--entry', '2 discovery later.md', '--entry', '3 fixed unit:2']);
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.out, /3 findings decided by pre-authorized by dev-dabour in run run-one \(2 fixed, 1 discovery\) by policy\./);
  assert.match(row(dir, 2), new RegExp(`\\| discovery \\| later.md — by policy, ${STAMP} \\| ${STAMP} · ${DATE} \\|$`));
});

test('finding discover under a run opens a discovery for every finding that is not a Critical and says the run did it (AC-13)', async () => {
  const dir = await withFindings();
  const r = await cli(dir, ['finding', 'discover', 'foo', '--under', UNDER]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /2 discovery files opened/);
  assert.match(r.out, /Critical findings are never opened this way \(#3\)/);
  assert.match(row(dir, 1), new RegExp(`\\| discovery \\| \\S+-finding-1.md \\| ${STAMP} · ${DATE} \\|$`));
  assert.match(row(dir, 3), /\|\s*\|\s*\|\s*\|$/);
  const file = read(join(dir, '.burhan', 'discovery', r.out.match(/(\d{4}-\d{2}-\d{2}-foo-finding-1\.md)/)![1]!));
  assert.match(file, /Left to a discovery by autopilot run run-one on /);
});

test('deviation resolve under a run needs the agent\'s recommendation in words, writes the stamp and lists the choice as autopilot-decided (AC-03, AC-14)', async () => {
  const dir = await running('foo', true);
  assert.equal((await cli(dir, ['deviation', 'add', 'foo', '--unit', '1', '--what', 'the helper moved', '--where', 'src/a.ts:3', '--output', 'the test names the old place'])).code, 0);
  const bare = await cli(dir, ['deviation', 'resolve', 'foo', '1', '--approved', '--under', UNDER]);
  assert.equal(bare.code, 2);
  assert.match(bare.err, /--decision is needed/);
  const short = await cli(dir, ['deviation', 'resolve', 'foo', '1', '--approved', '--under', UNDER, '--decision', 'fine']);
  assert.equal(short.code, 2);
  assert.match(short.err, /agent's recommendation and why, in a sentence/);
  const ok = await cli(dir, ['deviation', 'resolve', 'foo', '1', '--approved', '--under', UNDER, '--decision', 'approve it: the move keeps the behaviour']);
  assert.equal(ok.code, 0, ok.err);
  assert.match(read(planFile(dir)), new RegExp(`\\| approved \\| ${STAMP} · ${DATE} — approve it: the move keeps the behaviour \\|`));
  assert.deepEqual(log(dir, 'approvals').slice(-1).map((l) => l.gate), ['deviation resolve 1 approved']);
  const decided = log(dir, 'decided');
  assert.equal(decided.length, 1);
  assert.equal(decided[0]!.chosen, 'approved');
  assert.deepEqual(decided[0]!.options, ['approved', 'rejected']);
  assert.match(String(decided[0]!.question), /Deviation row 1 of sub-unit 1: the helper moved/);
  assert.equal((await cli(dir, ['item', 'check', 'foo'])).code, 0);
});

test('--under is only for the commands that take it', async () => {
  const dir = await running();
  for (const [args, err] of [
    [['deviation', 'add', 'foo', '--under', UNDER], /--under is only for deviation resolve/],
    [['finding', 'add', 'foo', '--under', UNDER], /--under is only for finding decide and finding discover/],
    [['finding', 'list', 'foo', '--under', UNDER], /--under is only for finding decide and finding discover/],
  ] as Array<[string[], RegExp]>) {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, err, args.join(' '));
  }
});

test('nothing under a run skips item finish: a plan approved by the run is finished only when every sub-unit is Reviewed and the gates are ticked (AC-12)', async () => {
  const dir = await running('foo', true);
  assert.equal((await cli(dir, ['item', 'set', 'foo', 'unit', '1', 'in-progress'])).code, 0);
  const r = await cli(dir, ['item', 'finish', 'foo']);
  assert.equal(r.code, 2);
  assert.match(r.err, /cannot finish foo: .*not every sub-unit is Reviewed/);
  assert.match(read(planFile(dir)), /\*\*Overall status:\*\* In progress/);
});

test('--under refuses a story whose plan the owner paused or superseded by hand, though the run lists the story pending, and writes nothing (AC-04)', async () => {
  for (const status of ['Paused', 'Superseded']) {
    const dir = await running();
    setPlanStatus(dir, status);
    const r = await cli(dir, ['approve', 'story', 'foo', '--under', UNDER]);
    assert.equal(r.code, 2, status);
    assert.match(r.err, new RegExp(`the plan of foo is ${status}: --under is refused`), status);
    assert.equal(storyIsApproved(read(storyFile(dir))), false, status);
    assert.deepEqual(log(dir, 'approvals'), [], status);
  }
});

test('--by refuses a lookalike of the stamp word (Cyrillic or Greek letters, an accent, authorised) and keeps a normal name (AC-03)', async () => {
  const dir = await gitProject();
  for (const name of ['Ahmed \u0440re-authorized', 'pre-authorised by X', 'pr\u0435authorized', 'pr\u00e9authorized', 'pre-\u0430uthorized']) {
    const r = await cli(dir, ['approve', 'story', 'foo', '--by', name]);
    assert.equal(r.code, 2, name);
    assert.match(r.err, /is the stamp of an autopilot run/, name);
    assert.equal(storyIsApproved(read(storyFile(dir))), false, name);
  }
  const ok = await cli(dir, ['approve', 'story', 'foo', '--by', 'Ahmed']);
  assert.equal(ok.code, 0, ok.err);
});

test('the run log line is written before the row: a row that cannot be written leaves a void line and no claim; a log that cannot be written writes no row (AC-14)', async () => {
  const dir = await running();
  const before = read(storyFile(dir));
  chmodSync(storyFile(dir), 0o444);
  // A row that cannot be written is refused, or its write error reaches the caller: either way no row stands.
  const failRow = await cli(dir, ['approve', 'story', 'foo', '--under', UNDER]).catch((e: Error) => ({ code: 1, out: '', err: e.message }));
  chmodSync(storyFile(dir), 0o644);
  assert.notEqual(failRow.code, 0);
  assert.equal(read(storyFile(dir)), before);
  const lines = log(dir, 'approvals');
  assert.equal(lines.length, 2);
  assert.equal(lines[0]!.gate, 'approve story');
  assert.equal(lines[1]!.voidOf, lines[0]!.id);
  const status = await cli(dir, ['autopilot', 'status', RUN]);
  assert.match(status.out, /approvals made under the authorization \(0\)/);
  const other = await running();
  const logPath = join(runDirOf(other), 'approvals.jsonl');
  mkdirSync(logPath);
  const beforeOther = read(storyFile(other));
  const failLog = await cli(other, ['approve', 'story', 'foo', '--under', UNDER]);
  assert.equal(failLog.code, 2);
  assert.match(failLog.err, /the run's list of approvals cannot be written/);
  assert.equal(read(storyFile(other)), beforeOther);
  assert.equal(storyIsApproved(read(storyFile(other))), false);
});

test('autopilot start says in one sentence that the kit cannot check the recommended decision (AC-14)', async () => {
  const dir = await gitProject();
  const r = await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', 'foo', '--id', RUN], AT_TERMINAL);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /the kit cannot check that the agent applies only the recommended decision: it refuses accepted and a Critical left to a discovery, and the rest is the owner's review of the run report\./);
});

/** The run's approvals log is a folder, so every line of it fails to be written (a log that cannot be written). */
const blockLog = (dir: string, name = 'approvals'): void => { const p = join(runDirOf(dir), `${name}.jsonl`); rmSync(p, { force: true }); mkdirSync(p); };
/** The approvals the status of the run counts. */
const approvalCount = async (dir: string): Promise<string> => (/approvals made under the authorization \((\d+)\)/.exec((await cli(dir, ['autopilot', 'status', RUN])).out) ?? [])[1] ?? '';
/** A failing row write: the file is read-only while the command writes it, so the command refuses or its write error reaches the caller. */
const withReadOnly = async (file: string, run: () => Promise<{ code: number; out: string; err: string }>): Promise<{ code: number; out: string; err: string }> => {
  chmodSync(file, 0o444);
  try { return await run().catch((e: Error) => ({ code: 1, out: '', err: e.message })); } finally { chmodSync(file, 0o644); }
};

test('logBefore writes its lines in order, and the undo voids them: a voided line is not counted by autopilot status (AC-14)', async () => {
  const dir = await running();
  const { run } = readRun(dir, RUN)!;
  const under = { run, stamp: STAMP, project: realTarget(dir) };
  const undo = logBefore(under, [approvalLine(under, 'foo', 'gate one'), approvalLine(under, 'foo', 'gate two')]);
  assert.deepEqual(log(dir, 'approvals').map((l) => l.gate), ['gate one', 'gate two']);
  undo();
  assert.equal(log(dir, 'approvals').length, 4);
  assert.equal(await approvalCount(dir), '0');
});

test('finding discover under a run: a log that cannot be written refuses, and leaves no discovery folder, file or row (AC-14)', async () => {
  const dir = await running('foo', true);
  assert.equal((await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY, '--text', 'checked the diff'])).code, 0);
  await addFinding(dir, 'review:1', 'Minor', 'a small thing in src/a.ts:1');
  const review = read(reviewFile(dir));
  blockLog(dir);
  const r = await cli(dir, ['finding', 'discover', 'foo', '--under', UNDER]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /the run's list of approvals cannot be written/);
  assert.equal(existsSync(join(dir, '.burhan', 'discovery')), false);
  assert.equal(read(reviewFile(dir)), review);
});

test('finding discover under a run: a row that cannot be written leaves a void line, no discovery file, and autopilot status shows no approval (AC-14)', async () => {
  const dir = await running('foo', true);
  assert.equal((await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY, '--text', 'checked the diff'])).code, 0);
  await addFinding(dir, 'review:1', 'Minor', 'a small thing in src/a.ts:1');
  const review = read(reviewFile(dir));
  const folder = join(dir, '.burhan', 'discovery');
  mkdirSync(join(folder, 'README.md'), { recursive: true }); // the index cannot be written: a folder stands where it goes
  const r = await cli(dir, ['finding', 'discover', 'foo', '--under', UNDER]);
  assert.equal(r.code, 2, r.out + r.err);
  const lines = log(dir, 'approvals');
  assert.equal(lines.length, 4); // the two approvals of the set-up, then the line of this command and its void line
  assert.equal(lines[2]!.gate, 'finding discover #1');
  assert.equal(lines[3]!.voidOf, lines[2]!.id);
  assert.deepEqual(readdirSync(folder), ['README.md']);
  assert.equal(read(reviewFile(dir)), review);
  assert.equal(await approvalCount(dir), '2'); // the two set-up approvals stand; this command's line is void
});

test('finding decide under a run: a log that cannot be written refuses and writes no row (AC-14)', async () => {
  const dir = await withFindings();
  const review = read(reviewFile(dir));
  blockLog(dir);
  const r = await cli(dir, ['finding', 'decide', 'foo', '3', '--fixed', 'unit:1', '--under', UNDER]);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /the run's list of approvals cannot be written/);
  assert.equal(read(reviewFile(dir)), review);
});

test('finding decide under a run: a row that cannot be written leaves a void line, and autopilot status counts no approval for it (AC-14)', async () => {
  const dir = await withFindings();
  const before = await approvalCount(dir);
  const review = read(reviewFile(dir));
  const r = await withReadOnly(reviewFile(dir), () => cli(dir, ['finding', 'decide', 'foo', '3', '--fixed', 'unit:1', '--under', UNDER]));
  assert.notEqual(r.code, 0, r.out + r.err);
  assert.equal(read(reviewFile(dir)), review);
  const lines = log(dir, 'approvals');
  assert.equal(lines[lines.length - 2]!.gate, 'finding decide #3 fixed');
  assert.equal(lines[lines.length - 1]!.voidOf, lines[lines.length - 2]!.id);
  assert.equal(await approvalCount(dir), before);
});

test('finding decide --said-less bulk under a run: a log that cannot be written refuses and writes no row (AC-14)', async () => {
  const dir = await withFindings();
  const review = read(reviewFile(dir));
  blockLog(dir);
  const r = await cli(dir, ['finding', 'decide', 'foo', '--under', UNDER, '--entry', '1 fixed unit:1', '--entry', '2 discovery later.md']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /the run's list of approvals cannot be written/);
  assert.equal(read(reviewFile(dir)), review);
});

test('deviation resolve under a run: a log that cannot be written refuses and writes no row (AC-14)', async () => {
  const dir = await running('foo', true);
  assert.equal((await cli(dir, ['deviation', 'add', 'foo', '--unit', '1', '--what', 'the helper moved', '--where', 'src/a.ts:3', '--output', 'the test names the old place'])).code, 0);
  const plan = read(planFile(dir));
  blockLog(dir);
  const r = await cli(dir, ['deviation', 'resolve', 'foo', '1', '--approved', '--under', UNDER, '--decision', 'approve it: the move keeps the behaviour']);
  assert.equal(r.code, 2, r.out + r.err);
  assert.match(r.err, /the run's list of approvals cannot be written/);
  assert.equal(read(planFile(dir)), plan);
});

test('deviation resolve under a run: a row that cannot be written leaves void lines in both logs, and autopilot status counts neither choice (AC-14)', async () => {
  const dir = await running('foo', true);
  assert.equal((await cli(dir, ['deviation', 'add', 'foo', '--unit', '1', '--what', 'the helper moved', '--where', 'src/a.ts:3', '--output', 'the test names the old place'])).code, 0);
  const before = await approvalCount(dir);
  const plan = read(planFile(dir));
  const r = await withReadOnly(planFile(dir), () => cli(dir, ['deviation', 'resolve', 'foo', '1', '--approved', '--under', UNDER, '--decision', 'approve it: the move keeps the behaviour']));
  assert.notEqual(r.code, 0, r.out + r.err);
  assert.equal(read(planFile(dir)), plan);
  const approvals = log(dir, 'approvals');
  assert.equal(approvals[approvals.length - 2]!.gate, 'deviation resolve 1 approved');
  assert.equal(approvals[approvals.length - 1]!.voidOf, approvals[approvals.length - 2]!.id);
  const decided = log(dir, 'decided');
  assert.equal(decided.length, 2);
  assert.equal(decided[1]!.voidOf, decided[0]!.id);
  assert.equal(await approvalCount(dir), before);
  const status = await cli(dir, ['autopilot', 'status', RUN]);
  assert.match(status.out, /decided by the agent, autopilot-decided \(0\)/);
});
