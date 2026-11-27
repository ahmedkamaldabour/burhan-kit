import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realRunner, type Runner } from '../src/lib/autopilot-git.js';
import { cli, itemDir, planFile, read, write } from './item-fixture.js';
import { addItem, answer, type Call, cliWith, editRun, git, gitProject, passQc, realCommit, recorder, runFile, startRun } from './autopilot-fixture.js';
import { addRemote } from './autopilot-runners.js';

const BRANCH = 'autopilot/run-one';
const PUSH = ['push', '--no-follow-tags', '--set-upstream', 'origin', `refs/heads/${BRANCH}:refs/heads/${BRANCH}`];
const record = (dir: string): Record<string, any> => JSON.parse(read(runFile(dir))) as Record<string, any>;

/** A runner for the push: git goes to the real program (the remote is a bare repository on this machine), anything else, gh included, is refused before a process starts. */
function gitOnly(): { run: Runner; calls: Call[] } {
  const calls: Call[] = [];
  return { calls, run: (cmd, args, cwd) => {
    calls.push({ cmd, args });
    if (cmd !== 'git') throw new Error(`"${cmd} ${args.join(' ')}" must not run: a push uses git only`);
    if (args[0] === 'push' && args.join('\0') !== PUSH.join('\0')) throw new Error(`"git ${args.join(' ')}" must not run: the only push is the guarded one`);
    return realRunner(cmd, args, cwd);
  } };
}
test('the test runner refuses any push but the guarded one before a process starts', async () => {
  const dir = await gitProject();
  const rec = gitOnly();
  for (const args of [['push', '--force', 'origin', BRANCH], ['push', 'origin', 'main'], ['push']]) assert.throws(() => rec.run('git', args, dir), /the only push is the guarded one/);
  assert.throws(() => rec.run('gh', ['pr', 'list'], dir), /must not run/);
  assert.equal(rec.calls.length, 4, 'the calls were seen, none reached git');
});
/** Story `slug` made to read as QC PASS (a foo is made by passQc). */
function pass(dir: string, slug: string): void {
  if (slug === 'foo') { passQc(dir); return; }
  write(planFile(dir, slug), read(planFile(dir, slug)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** Completed'));
  write(join(itemDir(dir, slug), 'reviews', `${slug}-qc.md`), '# QC\n- **Verdict:** PASS\n- **Accepted by:** dev-dabour · 2026-11-24\n');
}
/** One finished story: QC PASS, a real commit on the run's branch, and `done` recorded with it. Returns the commit. */
async function finish(dir: string, slug: string): Promise<string> {
  pass(dir, slug);
  const sha = realCommit(dir);
  const r = await cli(dir, ['autopilot', 'done', 'run-one', slug, '--commit', sha]);
  assert.equal(r.code, 0, r.err);
  return git(dir, 'rev-parse', 'HEAD');
}

test('push after each story: the second and third push reach the remote, each new commit is there and the pushed time is rewritten; a push with nothing new is no error (AC-04)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await addItem(dir, 'baz');
  await startRun(dir, 'run-one', 'foo,bar,baz');
  const bare = addRemote(dir);
  const rec = gitOnly();
  const times: string[] = [];
  let count = 1;
  for (const slug of ['foo', 'bar', 'baz']) {
    const head = await finish(dir, slug);
    const r = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
    assert.equal(r.code, 0, `${slug}: ${r.err}`);
    assert.match(r.out, /autopilot push: autopilot\/run-one is pushed to origin \(never forced\)/);
    count += 1;
    assert.equal(git(bare, 'rev-parse', BRANCH), head, `${slug}: the remote branch holds the new commit`);
    assert.equal(git(bare, 'rev-list', '--count', BRANCH), String(count), `${slug}: the remote holds the base and every story so far`);
    const pushed = String(record(dir).pushed);
    assert.match(pushed, /^\d{4}-\d{2}-\d{2}T/);
    assert.ok(times.every((t) => t !== pushed), `${slug}: the pushed time was rewritten`);
    times.push(pushed);
  }
  const again = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
  assert.equal(again.code, 0, again.err);
  assert.equal(git(bare, 'rev-parse', BRANCH), git(dir, 'rev-parse', 'HEAD'), 'nothing new: the remote is as it was');
  assert.deepEqual(rec.calls.filter((c) => c.cmd === 'git' && c.args[0] === 'push'), [1, 2, 3, 4].map(() => ({ cmd: 'git', args: PUSH })), 'every push is the same guarded command, never forced');
  assert.deepEqual(rec.calls.filter((c) => c.cmd !== 'git'), [], 'no gh call, no check read');
  for (const c of rec.calls) assert.ok(!c.args.some((a) => /^(-f|--force.*|\+.*|main|master|prod|production)$/.test(a)), `${c.cmd} ${c.args.join(' ')}`);
});

test('every refusal of the first push holds on a repeated push, and each leaves the remote and the record as they were (AC-04, AC-09)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  const bare = addRemote(dir);
  await finish(dir, 'foo');
  const rec = gitOnly();
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run)).code, 0);
  const remote = git(bare, 'rev-parse', BRANCH);
  const pushed = record(dir).pushed as string;
  const pushes = (): number => rec.calls.filter((c) => c.args[0] === 'push').length;
  const refused = async (err: RegExp, what: string): Promise<void> => {
    const before = pushes();
    const r = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
    assert.equal(r.code, 2, what);
    assert.match(r.err, err, what);
    assert.equal(pushes(), before, `${what}: no push was tried`);
    assert.equal(git(bare, 'rev-parse', BRANCH), remote, `${what}: the remote is unchanged`);
    assert.equal(record(dir).pushed, pushed, `${what}: the record is unchanged`);
  };
  write(join(dir, 'loose.txt'), 'not committed\n');
  await refused(/the working tree has 1 uncommitted change \(loose\.txt\)/, 'a dirty working tree');
  rmSync(join(dir, 'loose.txt'));
  git(dir, 'checkout', '-q', 'main');
  await refused(/git is on main, not autopilot\/run-one: a run ships its own branch only/, 'another branch');
  git(dir, 'checkout', '-q', BRANCH);
  editRun(dir, 'run-one', (x) => { x.deadline = '2020-01-01T00:00:00.000Z'; });
  await refused(/run run-one may not ship: the deadline passed/, 'the deadline');
  editRun(dir, 'run-one', (x) => { x.deadline = '2099-01-01T00:00:00.000Z'; });
  assert.equal((await cli(dir, ['autopilot', 'stop', 'run-one'])).code, 0);
  await refused(/run run-one may not ship: stopped: the kill-switch file STOP exists/, 'the kill switch');
});

test('a branch with nothing after its base is refused on a repeated push (AC-04)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  addRemote(dir);
  await finish(dir, 'foo');
  const rec = gitOnly();
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run)).code, 0);
  git(dir, 'reset', '-q', '--hard', record(dir).base.sha as string);
  const r = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
  assert.equal(r.code, 2);
  assert.match(r.err, /autopilot\/run-one has no commit after its base [0-9a-f]{12}: there is nothing new to push/);
  assert.equal(rec.calls.filter((c) => c.args[0] === 'push').length, 1, 'only the first push was tried');
});

test('a push that fails leaves the story done and the record as it was, and the next push goes through (AC-04)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo,bar');
  const bare = addRemote(dir);
  await finish(dir, 'foo');
  const failing = recorder((cmd, args) => (cmd === 'git' && args[0] === 'push' ? answer('', 1, 'could not read from the remote') : undefined));
  const failed = await cliWith(dir, ['autopilot', 'push', 'run-one'], failing.run);
  assert.equal(failed.code, 2);
  assert.match(failed.err, /git push of autopilot\/run-one failed: could not read from the remote; nothing was recorded/);
  assert.equal(record(dir).pushed, '');
  assert.equal(record(dir).stories[0].state, 'done', 'the story stays done');
  const head = await finish(dir, 'bar');
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], gitOnly().run)).code, 0);
  assert.equal(git(bare, 'rev-parse', BRANCH), head, 'the push after the next story carries both stories');
  assert.equal(git(bare, 'rev-list', '--count', BRANCH), '3');
});

test('no command of the autopilot code reads a pull request\'s checks, waits for them or calls gh for anything but one draft (AC-05, AC-09)', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const files = readdirSync(join(root, 'src/lib')).filter((n) => /^autopilot[a-z-]*\.ts$/.test(n));
  assert.ok(files.includes('autopilot.ts') && files.includes('autopilot-plan.ts') && files.includes('autopilot-resume.ts'), files.join(' '));
  let gh = 0;
  for (const f of files) {
    const text = readFileSync(join(root, 'src/lib', f), 'utf8');
    gh += (text.match(/run\('gh'/g) ?? []).length;
    for (const word of ["'merge'", "'checks'", "'--watch'", "'api'", "'run', 'list'", "'pr', 'view'", "'pr', 'status'", "'pr', 'ready'", 'setTimeout', 'setInterval', 'sleep', 'Atomics.wait']) assert.ok(!text.includes(word), `${f} holds ${word}`);
  }
  assert.equal(gh, 1, 'one gh call in all the autopilot code');
  assert.ok(readFileSync(join(root, 'src/lib/autopilot.ts'), 'utf8').includes("const args = ['pr', 'create', '--draft',"), 'and it creates a draft');
});
