import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cli, read } from './item-fixture.js';
import { addItem, answer, type Call, cliWith, editRun, git, gitProject, notInstalled, passQc, realCommit, recorder, runDirOf, runFile, shippableRun, startRun } from './autopilot-fixture.js';

const BRANCH = 'autopilot/run-one';
const pushes = (calls: Call[]): Call[] => calls.filter((c) => c.cmd === 'git' && c.args[0] === 'push');
const ghCalls = (calls: Call[]): Call[] => calls.filter((c) => c.cmd === 'gh');
const record = (dir: string): Record<string, any> => JSON.parse(read(runFile(dir))) as Record<string, any>;
const fakePush = (cmd: string, args: string[]) => (cmd === 'git' && args[0] === 'push' ? answer() : undefined);

test('push pushes the run\'s own branch to origin, never forced, and records when (AC-08, AC-09)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  const rec = recorder(fakePush);
  const r = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /autopilot push: autopilot\/run-one is pushed to origin \(never forced\); next: burhan autopilot pr run-one/);
  assert.deepEqual(pushes(rec.calls), [{ cmd: 'git', args: ['push', '--no-follow-tags', '--set-upstream', 'origin', `refs/heads/${BRANCH}:refs/heads/${BRANCH}`] }]);
  assert.match(record(dir).pushed, /^\d{4}-\d{2}-\d{2}T/);
  for (const c of rec.calls) assert.ok(!c.args.some((a) => /^(-f|--force.*|main|master|prod|production|\+.*)$/.test(a)), `${c.cmd} ${c.args.join(' ')}`);
});

test('push is refused, and pushes nothing, on another branch, after the kill switch or the deadline, for no run, and when git fails (AC-08, AC-09, AC-11)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  const rec = recorder(fakePush);
  const refused = async (args: string[], err: RegExp, what: string): Promise<void> => {
    const r = await cliWith(dir, args, rec.run);
    assert.equal(r.code, 2, what);
    assert.match(r.err, err, what);
    assert.deepEqual(pushes(rec.calls), [], what);
    assert.equal(record(dir).pushed, '', what);
  };
  await refused(['autopilot', 'push', 'run-nope'], /there is no run "run-nope"/, 'no such run');
  await refused(['autopilot', 'push'], /a run id is needed/, 'no run id');
  git(dir, 'checkout', '-q', 'main');
  await refused(['autopilot', 'push', 'run-one'], /git is on main, not autopilot\/run-one: a run ships its own branch only/, 'another branch');
  git(dir, 'checkout', '-q', BRANCH);
  editRun(dir, 'run-one', (x) => { x.deadline = '2020-01-01T00:00:00.000Z'; });
  await refused(['autopilot', 'push', 'run-one'], /run run-one may not ship: the deadline passed/, 'the deadline');
  editRun(dir, 'run-one', (x) => { x.deadline = '2099-01-01T00:00:00.000Z'; });
  assert.equal((await cli(dir, ['autopilot', 'stop', 'run-one'])).code, 0);
  await refused(['autopilot', 'push', 'run-one'], /run run-one may not ship: stopped: the kill-switch file STOP exists/, 'the kill switch');
  const dir2 = await gitProject();
  await startRun(dir2);
  await shippableRun(dir2);
  const failing = recorder((cmd, args) => (cmd === 'git' && args[0] === 'push' ? answer('', 1, 'remote rejected https://user:s3cret@example.com/o/r.git') : undefined));
  const failed = await cliWith(dir2, ['autopilot', 'push', 'run-one'], failing.run);
  assert.equal(failed.code, 2);
  assert.match(failed.err, /git push of autopilot\/run-one failed: remote rejected https:\/\/\*\*\*@example\.com\/o\/r\.git; nothing was recorded/);
  assert.doesNotMatch(failed.err, /s3cret/);
  assert.equal(JSON.parse(read(runFile(dir2))).pushed, '');
});

test('push is allowed at the end of a run: when every story is done or a limit is reached the work ships (AC-08)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  const rec = recorder(fakePush);
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run)).code, 0);
  assert.equal(pushes(rec.calls).length, 1);
});

test('pr needs the branch pushed, opens one draft pull request with gh and keeps its link, and a second call opens nothing (AC-08)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo,bar');
  passQc(dir);
  const commit = realCommit(dir);
  await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', commit]);
  await cli(dir, ['autopilot', 'park', 'run-one', 'bar', '--reason', 'the plan cannot be approved as written']);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'the parked plan');
  const rec = recorder((cmd, args) => (cmd === 'gh' ? answer('Creating draft pull request\nhttps://github.com/o/r/pull/7\n') : fakePush(cmd, args)));
  const early = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(early.code, 2);
  assert.match(early.err, /the branch is not pushed: burhan autopilot push run-one first/);
  assert.deepEqual(ghCalls(rec.calls), []);
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run)).code, 0);
  const r = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /the draft pull request is open: https:\/\/github\.com\/o\/r\/pull\/7\. It is never merged by the run: you decide\./);
  const gh = ghCalls(rec.calls);
  assert.equal(gh.length, 1);
  assert.deepEqual(gh[0]!.args.slice(0, 9), ['pr', 'create', '--draft', '--base', 'main', '--head', BRANCH, '--title', 'autopilot run-one: 1 of 2 stories done, 1 parked']);
  assert.equal(gh[0]!.args[9], '--body-file');
  assert.ok(gh[0]!.args[10]!.endsWith('pr-body.md'));
  assert.equal(record(dir).pr, 'https://github.com/o/r/pull/7');
  const body = read(join(runDirOf(dir), 'pr-body.md'));
  for (const part of ['# Autopilot run run-one — final report', '### 1. foo — done', `- **State:** done · commit \`${commit}\``, '### 2. bar — parked', ': the plan cannot be approved as written', '| Pull request | this one |', 'Review this draft pull request, then merge or close it: the run never does.', '## Story foo']) assert.ok(body.includes(part), part);
  assert.ok(!body.includes('burhan autopilot pr run-one'), 'the body of the pull request does not ask to open it');
  assert.match(body, /^### .+$/m, 'the story\'s own headings are put two levels down');
  assert.match(body, /^#### Review and QC$/m);
  assert.doesNotMatch(body, /^## Story bar$/m, 'only finished stories are described');
  const again = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.match(again.out, /the pull request is already open: https:\/\/github\.com\/o\/r\/pull\/7/);
  assert.equal(ghCalls(rec.calls).length, 1);
  assert.ok(ghCalls(rec.calls).every((c) => c.args[0] === 'pr' && c.args[1] === 'create'), 'gh is only ever asked to create a draft');
});

test('without gh the pull request is not opened and the command is left for the owner; a failing gh is an error (AC-08)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  await cliWith(dir, ['autopilot', 'push', 'run-one'], recorder(fakePush).run);
  const missing = await cliWith(dir, ['autopilot', 'pr', 'run-one'], recorder((cmd) => (cmd === 'gh' ? notInstalled : undefined)).run);
  assert.equal(missing.code, 0, missing.err);
  assert.match(missing.out, /gh is not installed, so the pull request was NOT opened\. The branch is pushed; open the draft yourself:\n {2}gh pr create --draft --base main --head autopilot\/run-one --title 'autopilot run-one: 1 of 1 stories done' --body-file \S+pr-body\.md/);
  assert.equal(record(dir).pr, '');
  const failing = await cliWith(dir, ['autopilot', 'pr', 'run-one'], recorder((cmd) => (cmd === 'gh' ? answer('', 1, 'boom') : undefined)).run);
  assert.equal(failing.code, 2);
  assert.match(failing.err, /gh pr create failed: boom; the pull request was NOT opened/);
  assert.equal(record(dir).pr, '');
});

test('pr is refused after the kill switch and the deadline, and push and pr are in the usage (AC-08, AC-11)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  editRun(dir, 'run-one', (x) => { x.pushed = '2026-11-24T12:00:00.000Z'; });
  assert.equal((await cli(dir, ['autopilot', 'stop', 'run-one'])).code, 0);
  const rec = recorder(() => undefined);
  const r = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(r.code, 2);
  assert.match(r.err, /may not ship: stopped/);
  assert.deepEqual(ghCalls(rec.calls), [], 'the recorder saw no gh call');
  assert.deepEqual(pushes(rec.calls), [], 'the recorder saw no push');
  const help = await cli(dir, ['autopilot', '--help']);
  assert.match(help.out, /^ {2}autopilot push <run id>$/m);
  assert.match(help.out, /^ {2}autopilot pr <run id> \[--docs <path>\]$/m);
  assert.match((await cli(dir, ['autopilot', 'launch'])).err, /autopilot needs a subcommand: start, status, stop, done, park, decided, report, push, pr, plan, resume, not "launch"/);
});

test('a stop is durable: with the STOP file deleted, a stopped run still ships nothing (AC-11)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  assert.equal((await cli(dir, ['autopilot', 'stop', 'run-one'])).code, 0);
  rmSync(join(runDirOf(dir), 'STOP'));
  const rec = recorder(fakePush);
  const r = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /run run-one may not ship: stopped: the stop is recorded in the run record/);
  const p = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(p.code, 2, p.out);
  assert.deepEqual(pushes(rec.calls), []);
  assert.deepEqual(ghCalls(rec.calls), []);
});

test('the recorder refuses an unfaked gh call and an unfaked git push before any process starts (review 16)', { skip: process.platform === 'win32' ? 'the shims are shell scripts' : false }, async () => {
  const shim = mkdtempSync(join(tmpdir(), 'autopilot-shim-'));
  const log = join(shim, 'calls.log');
  for (const name of ['gh', 'git']) {
    writeFileSync(join(shim, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\nexit 0\n`);
    chmodSync(join(shim, name), 0o755);
  }
  const saved = process.env.PATH;
  process.env.PATH = shim;
  try {
    const rec = recorder(() => undefined);
    assert.throws(() => rec.run('gh', ['pr', 'create', '--draft'], shim), /did not fake "gh pr create --draft"/);
    assert.throws(() => rec.run('git', ['push', '--set-upstream', 'origin', 'autopilot/run-one'], shim), /did not fake "git push --set-upstream origin autopilot\/run-one"/);
    assert.throws(() => rec.run('git', ['merge', 'main'], shim), /did not fake "git merge main"/);
    assert.equal(rec.calls.length, 3, 'each call is recorded, even a refused one');
    assert.equal(existsSync(log), false, 'no shim program was started');
  } finally {
    process.env.PATH = saved;
    rmSync(shim, { recursive: true, force: true });
  }
});

test('the copy-paste gh line quotes every value, so a hand-edited base branch runs nothing (review 18)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  editRun(dir, 'run-one', (x) => { x.base.branch = "ma in'7 $(x)"; });
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], recorder(fakePush).run)).code, 0);
  const missing = await cliWith(dir, ['autopilot', 'pr', 'run-one'], recorder((cmd) => (cmd === 'gh' ? notInstalled : undefined)).run);
  assert.equal(missing.code, 0, missing.err);
  assert.ok(missing.out.includes(`--base 'ma in'\\''7 $(x)' --head autopilot/run-one --title 'autopilot run-one: 1 of 1 stories done' --body-file `), missing.out);
});
