import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { answer, type Call, cliWith, editRun, git, gitProject, realCommit, recorder, shippableRun, startRun } from './autopilot-fixture.js';

// Owner decision of 2026-11-24 (review finding 17): the push and the pull request refuse when there is nothing to ship.

const pushes = (calls: Call[]): Call[] => calls.filter((c) => c.cmd === 'git' && c.args[0] === 'push');
const ghCalls = (calls: Call[]): Call[] => calls.filter((c) => c.cmd === 'gh');
const fake = (cmd: string, args: string[]) => (cmd === 'git' && args[0] === 'push' ? answer() : cmd === 'gh' ? answer('https://github.com/o/r/pull/7\n') : undefined);

test('push and pr are refused when no story of the run is done: there is nothing to ship (AC-22)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  realCommit(dir);
  const rec = recorder(fake);
  const push = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
  assert.equal(push.code, 2, push.out);
  assert.match(push.err, /no story of run run-one is done \(QC PASS\): there is nothing to ship/);
  editRun(dir, 'run-one', (x) => { x.pushed = '2026-11-24T12:00:00.000Z'; });
  const pr = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(pr.code, 2, pr.out);
  assert.match(pr.err, /no story of run run-one is done \(QC PASS\): there is nothing to ship/);
  assert.deepEqual(pushes(rec.calls), []);
  assert.deepEqual(ghCalls(rec.calls), []);
});

test('push and pr are refused when the branch has no commit after its base: there is nothing new to push (AC-22)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  editRun(dir, 'run-one', (x) => { x.stories[0].state = 'done'; x.stories[0].commit = 'abcdef1'; x.pushed = '2026-11-24T12:00:00.000Z'; });
  const rec = recorder(fake);
  for (const sub of ['push', 'pr']) {
    const r = await cliWith(dir, ['autopilot', sub, 'run-one'], rec.run);
    assert.equal(r.code, 2, sub);
    assert.match(r.err, /autopilot\/run-one has no commit after its base [0-9a-f]{12}: there is nothing new to push/, sub);
  }
  assert.deepEqual(pushes(rec.calls), []);
  assert.deepEqual(ghCalls(rec.calls), []);
});

test('push is refused with uncommitted changes, naming the files, and ships once they are committed; pr is not held up by them (AC-22)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  writeFileSync(join(dir, 'stray.txt'), 'x\n');
  const rec = recorder(fake);
  const dirty = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
  assert.equal(dirty.code, 2, dirty.out);
  assert.match(dirty.err, /the working tree has 1 uncommitted change \(stray\.txt\): commit the story's files, or put the others aside, before pushing/);
  assert.deepEqual(pushes(rec.calls), []);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'the stray file');
  const clean = await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run);
  assert.equal(clean.code, 0, clean.err);
  assert.equal(pushes(rec.calls).length, 1);
  writeFileSync(join(dir, 'stray-again.txt'), 'y\n');
  const pr = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(pr.code, 0, pr.err);
  assert.equal(ghCalls(rec.calls).length, 1, 'the pull request ships nothing from the tree');
});

test('pr with a stored pull request link still refuses first when there is nothing new to push (review point 2)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  editRun(dir, 'run-one', (x) => { x.stories[0].state = 'done'; x.stories[0].commit = 'abcdef1'; x.pushed = '2026-11-24T12:00:00.000Z'; x.pr = 'https://github.com/o/r/pull/7'; });
  const rec = recorder(fake);
  const r = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(r.code, 2);
  assert.match(r.err, /there is nothing new to push/);
  assert.doesNotMatch(r.out, /already open/);
  assert.deepEqual(ghCalls(rec.calls), []);
});
