import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scrub } from '../src/lib/autopilot-git.js';
import { cli, itemDir, planFile, projectWithItem, read, setPlanStatus, storyFile, write } from './item-fixture.js';
import { addItem, AT_TERMINAL, editRun, git, gitProject, OWNER, passQc, realCommit, runDirOf, runFile, startRun } from './autopilot-fixture.js';

const start = (dir: string, ...args: string[]) => cli(dir, ['autopilot', 'start', ...args], AT_TERMINAL);
const branch = (dir: string): string => git(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
const record = (dir: string, id = 'run-one'): Record<string, any> => JSON.parse(read(runFile(dir, id))) as Record<string, any>;

test('start writes the authorization, creates the run branch from the base and prints the record and what the kit cannot refuse (AC-01)', async () => {
  const dir = await gitProject();
  const base = git(dir, 'rev-parse', 'HEAD');
  const r = await start(dir, '--by', OWNER, '--stories', 'foo', '--id', 'run-one', '--hours', '6', '--max-failures', '3');
  assert.equal(r.code, 0, r.err);
  const run = record(dir);
  assert.equal(run.version, 1);
  assert.equal(run.id, 'run-one');
  assert.equal(run.by, OWNER);
  assert.equal(run.branch, 'autopilot/run-one');
  assert.deepEqual(run.base, { branch: 'main', sha: base });
  assert.deepEqual(run.limits, { items: 1, failures: 3, hours: 6 });
  assert.deepEqual(run.stories.map((s: { id: string; state: string }) => [s.id, s.state]), [['foo', 'pending']]);
  assert.equal(Date.parse(run.deadline) - Date.parse(run.started), 6 * 3600000);
  assert.equal(branch(dir), 'autopilot/run-one', 'the branch is checked out');
  assert.equal(git(dir, 'rev-parse', 'HEAD'), base, 'created from the base commit');
  for (const part of ['run run-one authorized by dev-dabour', '.burhan/local/autopilot/run-one/run.json', 'autopilot/run-one, created from main at', '1. foo', '1 item · 3 failures in a row · 6 hours', '--under autopilot:run-one', 'burhan autopilot push run-one', 'burhan autopilot pr run-one', 'git commit', 'plain `git push origin main`', 'nothing stops it', 'permission rules']) {
    assert.ok(r.out.includes(part), part);
  }
});

test('start without --id makes a run id from the local date, the stories and the owner (AC-01; the form is item 035\'s, test/autopilot-run-name.test.ts)', async () => {
  const dir = await gitProject();
  const r = await start(dir, '--by', OWNER, '--stories', 'foo');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /run \d{4}-\d{2}-\d{2}-foo-dev-dabour authorized by/);
});

test('start is refused, and writes nothing, for a name that is not a person (AC-02)', async () => {
  const dir = await gitProject();
  for (const by of ['Claude', 'agent', '<name>', 'pre-authorized by x in run y', 'Ahmed (the owner), now']) {
    const r = await start(dir, '--by', by, '--stories', 'foo', '--id', 'run-one');
    assert.equal(r.code, 2, by);
    assert.match(r.err, /--by/, by);
  }
  const none = await start(dir, '--stories', 'foo', '--id', 'run-one');
  assert.equal(none.code, 2);
  assert.match(none.err, /--by is needed/);
  assert.equal(existsSync(runDirOf(dir)), false);
  assert.equal(branch(dir), 'main');
});

test('start is refused, and writes nothing, for the stories it cannot take (AC-02)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  const cases: Array<[string, string[], RegExp]> = [
    ['no list', [], /--stories is needed/],
    ['an empty list', ['--stories', ' , '], /--stories is needed/],
    ['a story that is not in the docs location', ['--stories', 'nope'], /item "nope" has no folder/],
    ['a story twice', ['--stories', 'foo,foo'], /listed twice/],
    ['eleven stories', ['--stories', 'a,b,c,d,e,f,g,h,i,j,k'], /at most 10 stories/],
  ];
  for (const [what, args, err] of cases) {
    const r = await start(dir, '--by', OWNER, '--id', 'run-one', ...args);
    assert.equal(r.code, 2, what);
    assert.match(r.err, err, what);
  }
  setPlanStatus(dir, 'Paused');
  const paused = await start(dir, '--by', OWNER, '--stories', 'foo', '--id', 'run-one');
  assert.equal(paused.code, 2);
  assert.match(paused.err, /story foo is Paused/);
  assert.equal(existsSync(runDirOf(dir)), false);
  assert.equal(branch(dir), 'main');
});

test('a story already in another live run is refused, and so is a run id that exists (AC-02)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo');
  const twice = await start(dir, '--by', OWNER, '--stories', 'foo,bar', '--id', 'run-two');
  assert.equal(twice.code, 2);
  assert.match(twice.err, /story foo is already in the live run run-one/);
  assert.equal(existsSync(runDirOf(dir, 'run-two')), false);
  git(dir, 'checkout', '-q', 'main');
  const same = await start(dir, '--by', OWNER, '--stories', 'bar', '--id', 'run-one');
  assert.equal(same.code, 2);
  assert.match(same.err, /run run-one already exists/);
});

test('start is refused for a limit that is not a whole number in range, and for an id that is not an id (AC-02, AC-10)', async () => {
  const dir = await gitProject();
  for (const [args, err] of [
    [['--hours', '0'], /--hours is a whole number from 1 to 48/], [['--hours', 'abc'], /--hours is a whole number/], [['--hours', '49'], /--hours/],
    [['--max-items', '2'], /--max-items is a whole number from 1 to 1/], [['--max-failures', '9'], /--max-failures is a whole number from 1 to 5/], [['--max-failures', '1.5'], /--max-failures/],
    [['--id', 'Bad Id'], /--id is 3 to 80 lowercase letters/],
  ] as Array<[string[], RegExp]>) {
    const r = await start(dir, '--by', OWNER, '--stories', 'foo', ...(args[0] === '--id' ? [] : ['--id', 'run-one']), ...args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, err, args.join(' '));
  }
  assert.equal(existsSync(runDirOf(dir)), false);
});

test('start is refused where git cannot make the run branch: no repository, a detached head, a branch that exists, a run branch as the base (AC-02)', async () => {
  const bare = await projectWithItem();
  const no = await start(bare, '--by', OWNER, '--stories', 'foo', '--id', 'run-one');
  assert.equal(no.code, 2);
  assert.match(no.err, /not a git repository/);
  assert.equal(existsSync(runDirOf(bare)), false);

  const dir = await gitProject();
  git(dir, 'branch', 'autopilot/run-taken');
  const taken = await start(dir, '--by', OWNER, '--stories', 'foo', '--id', 'run-taken');
  assert.equal(taken.code, 2);
  assert.match(taken.err, /branch autopilot\/run-taken already exists/);
  assert.equal(existsSync(runDirOf(dir, 'run-taken')), false);

  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo');
  const nested = await start(dir, '--by', OWNER, '--stories', 'bar', '--id', 'run-two');
  assert.equal(nested.code, 2);
  assert.match(nested.err, /git is on autopilot\/run-one, the branch of a run/);
  assert.equal(existsSync(runDirOf(dir, 'run-two')), false);

  git(dir, 'checkout', '-q', '--detach');
  const loose = await start(dir, '--by', OWNER, '--stories', 'bar', '--id', 'run-three');
  assert.equal(loose.code, 2);
  assert.match(loose.err, /detached head/);
  assert.equal(existsSync(runDirOf(dir, 'run-three')), false);
});

test('status lists the runs, and one run in full with its standing, limits and stories (AC-05, AC-10)', async () => {
  const dir = await gitProject();
  assert.match((await cli(dir, ['autopilot', 'status'])).out, /no run in this project/);
  await startRun(dir, 'run-one', 'foo');
  const all = await cli(dir, ['autopilot', 'status']);
  assert.match(all.out, /^run-one — live, on foo — authorized by dev-dabour — 0 done, 0 parked, 1 waiting$/m);
  const one = await cli(dir, ['autopilot', 'status', 'run-one']);
  assert.equal(one.code, 0, one.err);
  for (const part of ['run run-one — live, on foo', 'authorized by dev-dabour', 'branch autopilot/run-one (base main at', 'pushed no · pull request not opened', '1 items · 2 failures in a row (now 0) · 12 hours', '1. foo — current', 'approvals made under the authorization (0)', 'decided by the agent, autopilot-decided (0)']) {
    assert.ok(one.out.includes(part), part);
  }
  const missing = await cli(dir, ['autopilot', 'status', 'run-nope']);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /there is no run "run-nope"/);
});

test('a limit that is reached, a deadline that passed and the kill switch each stop the run and status says which (AC-10, AC-11)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  const standing = async (): Promise<string> => (await cli(dir, ['autopilot', 'status', 'run-one'])).out.split('\n')[0]!;
  assert.match(await standing(), /live, on foo/);
  editRun(dir, 'run-one', (r) => { r.failures = 2; });
  assert.match(await standing(), /2 failures in a row \(the limit is 2\)/);
  editRun(dir, 'run-one', (r) => { r.failures = 0; r.deadline = '2020-01-01T00:00:00.000Z'; });
  assert.match(await standing(), /the deadline passed \(2020-01-01T00:00:00.000Z\)/);
  editRun(dir, 'run-one', (r) => { r.deadline = '2099-01-01T00:00:00.000Z'; });
  assert.match(await standing(), /live, on foo/);
  const stop = await cli(dir, ['autopilot', 'stop', 'run-one', '--reason', 'the owner wants to look']);
  assert.equal(stop.code, 0, stop.err);
  assert.match(stop.out, /run run-one is stopped; --under is refused from now on/);
  assert.match(read(join(runDirOf(dir), 'STOP')), /^stopped .*the owner wants to look$/m);
  assert.match(await standing(), /stopped: the kill-switch file STOP exists/);
  assert.match((await cli(dir, ['autopilot', 'stop', 'run-one'])).out, /already stopped/);
});

test('the kill switch is a file anyone may create by hand, and it is checked each time the run is read (AC-11)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  mkdirSync(runDirOf(dir), { recursive: true });
  write(join(runDirOf(dir), 'STOP'), '');
  assert.match((await cli(dir, ['autopilot', 'status', 'run-one'])).out, /stopped: the kill-switch file STOP exists/);
});

test('done needs the story to be QC PASS and the run to be on it, and moves the run to the next story (AC-12, AC-15)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo,bar');
  const sha = realCommit(dir);
  const early = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', sha]);
  assert.equal(early.code, 2);
  assert.match(early.err, /story foo is "Draft": it is done only when it is QC PASS/);
  passQc(dir);
  const order = await cli(dir, ['autopilot', 'done', 'run-one', 'bar', '--commit', sha]);
  assert.match(order.err, /run run-one is on foo: one story at a time, in the listed order/);
  const form = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', 'nothex']);
  assert.match(form.err, /--commit is the commit that holds the story/);
  const ok = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', sha]);
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.out, new RegExp(`foo is done in run run-one \\(${sha}\\); 1 done, 0 parked, 1 waiting\\n {2}next story: bar`));
  assert.equal(record(dir).stories[0].state, 'done');
  assert.equal(record(dir).failures, 0);
});

test('park pauses the plan, parks a story that depends on it, counts one failure and goes on (AC-15)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await addItem(dir, 'baz');
  write(storyFile(dir), read(storyFile(dir)).replace('**Depends on:** ok', '**Depends on:** bar'));
  await startRun(dir, 'run-one', 'bar,foo,baz');
  const short = await cli(dir, ['autopilot', 'park', 'run-one', 'bar', '--reason', 'blocked']);
  assert.equal(short.code, 2);
  assert.match(short.err, /at least 3 words/);
  const r = await cli(dir, ['autopilot', 'park', 'run-one', 'bar', '--reason', 'the tests cannot pass without a decision']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /bar is parked in run run-one: the tests cannot pass without a decision/);
  assert.match(r.out, /bar: its plan was Draft and is now Paused/);
  assert.match(r.out, /parked with it, because they depend on it: foo/);
  assert.match(r.out, /commit what is on the branch as "parked: bar", then: burhan state close bar --outcome Paused/);
  assert.match(r.out, /0 done, 2 parked, 1 waiting; 1 failure in a row; next story: baz/);
  const run = record(dir);
  assert.deepEqual(run.stories.map((s: { id: string; state: string }) => [s.id, s.state]), [['bar', 'parked'], ['foo', 'parked'], ['baz', 'pending']]);
  assert.equal(run.stories[1].reason, 'depends on bar, which is parked');
  assert.equal(run.failures, 1, 'the parked story that depends on another is no second failure');
  assert.match(read(planFile(dir)), /\*\*Overall status:\*\* Paused/);
  assert.match(read(join(itemDir(dir, 'bar'), 'bar-implementation-plan.md')), /\*\*Overall status:\*\* Paused/);
  const again = await cli(dir, ['autopilot', 'park', 'run-one', 'bar', '--reason', 'parked a second time by mistake']);
  assert.equal(again.code, 2);
  assert.match(again.err, /run run-one is on baz/);
});

test('park with a dependent plan that is not valid UTF-8 refuses before any write: every file stays as it was', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await addItem(dir, 'baz');
  write(storyFile(dir), read(storyFile(dir)).replace('**Depends on:** ok', '**Depends on:** bar'));
  await startRun(dir, 'run-one', 'bar,foo,baz');
  writeFileSync(planFile(dir), Buffer.concat([Buffer.from(read(planFile(dir)), 'utf8'), Buffer.from([0xff, 0xfe, 0x0a])]));
  const barPlan = join(itemDir(dir, 'bar'), 'bar-implementation-plan.md');
  const files = [runFile(dir, 'run-one'), barPlan, planFile(dir)];
  const before = files.map((f) => readFileSync(f));
  const r = await cli(dir, ['autopilot', 'park', 'run-one', 'bar', '--reason', 'the tests cannot pass without a decision']);
  assert.equal(r.code, 2);
  assert.match(r.err, /not valid UTF-8: nothing was written/);
  files.forEach((f, i) => assert.ok(readFileSync(f).equals(before[i]!), `${f} is byte-identical`));
});

test('two parks in a row end the run, and nothing is accepted after it (AC-10, AC-15)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await addItem(dir, 'baz');
  await startRun(dir, 'run-one', 'foo,bar,baz');
  await cli(dir, ['autopilot', 'park', 'run-one', 'foo', '--reason', 'the first story cannot be built']);
  const second = await cli(dir, ['autopilot', 'park', 'run-one', 'bar', '--reason', 'the second story cannot be built']);
  assert.match(second.out, /2 failures in a row/);
  assert.match(second.out, /the run ends here \(2 failures in a row \(the limit is 2\)\): write the final report with burhan autopilot report run-one/);
  const after = await cli(dir, ['autopilot', 'park', 'run-one', 'baz', '--reason', 'a third park after the stop']);
  assert.equal(after.code, 2);
  assert.match(after.err, /run run-one is not live: 2 failures in a row/);
});

test('decided records a choice the agent made, with the options, the one chosen and why, and refuses a choice that is not one of them (AC-14)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  const ok = await cli(dir, ['autopilot', 'decided', 'run-one', '--story', 'foo', '--ac', 'AC-03', '--question', 'Where does the log live?', '--options', 'in the item folder | in the local folder', '--chosen', 'in the local folder', '--why', 'it must not be committed']);
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.out, /recorded for foo \(AC-03\): "in the local folder"\. This is the agent's recommendation applied, not the owner's decision/);
  const line = JSON.parse(read(join(runDirOf(dir), 'decided.jsonl')).trim()) as Record<string, unknown>;
  assert.deepEqual(line.options, ['in the item folder', 'in the local folder']);
  assert.equal(line.item, 'foo');
  assert.equal(line.chosen, 'in the local folder');
  const base = ['autopilot', 'decided', 'run-one', '--story', 'foo', '--question', 'Q?', '--options', 'a | b', '--chosen', 'a', '--why', 'a short reason here'];
  for (const [flag, value, err] of [['--chosen', 'c', /--chosen is one of the options/], ['--options', 'only one', /at least two/], ['--why', 'no', /--why is the recommendation/], ['--story', 'nope', /has no folder/]] as Array<[string, string, RegExp]>) {
    const args = [...base];
    args[args.indexOf(flag) + 1] = value;
    const r = await cli(dir, args);
    assert.equal(r.code, 2, flag);
    assert.match(r.err, err, flag);
  }
  editRun(dir, 'run-one', (r) => { r.deadline = '2020-01-01T00:00:00.000Z'; });
  assert.match((await cli(dir, base)).err, /run run-one is not live: the deadline passed/);
});

test('report writes the final report: stories, commits, what the agent decided, what waits and what was not measured, and says what to read first (AC-16)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo,bar');
  passQc(dir);
  const sha = realCommit(dir);
  await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', sha]);
  await cli(dir, ['autopilot', 'decided', 'run-one', '--story', 'bar', '--ac', 'AC-01', '--question', 'Which name?', '--options', 'one | two', '--chosen', 'two', '--why', 'it reads better']);
  await cli(dir, ['autopilot', 'park', 'run-one', 'bar', '--reason', 'the plan cannot be approved as written']);
  await cli(dir, ['autopilot', 'stop', 'run-one']);
  const r = await cli(dir, ['autopilot', 'report', 'run-one']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /written to \.burhan\/local\/autopilot\/run-one\/report\.md/);
  assert.match(r.out, /Read first: 1 of 2 stories done, 1 parked, 0 not finished · 1 choice made for you · 0 findings waiting for you\./);
  const text = read(join(runDirOf(dir), 'report.md'));
  for (const part of ['# Autopilot run run-one — final report', '| Authorized by | dev-dabour |', '| Ended | stopped by the kill switch (the file STOP) |', `- **State:** done · commit \`${sha}\``, '### 2. bar — parked', ': the plan cannot be approved as written', '**Choices made for you (1)**', '| 1 | AC-01: Which name? | (a) one · (b) two | (b) | it reads better |', '**Findings waiting for you:** none.', '**Approvals made under the run:** none.', '## Not measured', 'CI was not measured: the kit does not read checks; the owner looks at the pull request.', 'Tokens spent']) {
    assert.ok(text.includes(part), part);
  }
});

test('autopilot answers --help with its own usage lines, and an unknown subcommand or option is refused', async () => {
  const dir = await gitProject();
  const help = await cli(dir, ['autopilot', '--help']);
  assert.equal(help.code, 0);
  for (const form of ['autopilot start', 'autopilot status', 'autopilot stop', 'autopilot done', 'autopilot park', 'autopilot decided', 'autopilot report']) assert.ok(help.out.includes(`  ${form} `), form);
  const one = await cli(dir, ['autopilot', 'park', '--help']);
  assert.match(one.out, /^ {2}autopilot park <run id> <slug> --reason <text>$/m);
  assert.doesNotMatch(one.out, /autopilot start/);
  const bad = await cli(dir, ['autopilot', 'launch']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /autopilot needs a subcommand: .*not "launch"/);
  const option = await cli(dir, ['autopilot', 'status', '--by', OWNER]);
  assert.equal(option.code, 2);
  assert.match(option.err, /--by is not an option of autopilot status/);
  const extra = await cli(dir, ['autopilot', 'status', 'a', 'b']);
  assert.match(extra.err, /unexpected argument: b/);
});

test('a credential in a URL is never printed in an error: the user and token of a remote are replaced (AC-09)', () => {
  assert.equal(scrub('fatal: unable to access \'https://user:s3cret@example.com/o/r.git/\': nope'), 'fatal: unable to access \'https://***@example.com/o/r.git/\': nope');
  assert.equal(scrub('ssh://git@example.com/o/r.git and https://example.com/x'), 'ssh://***@example.com/o/r.git and https://example.com/x');
  assert.equal(scrub('no url here'), 'no url here');
});
