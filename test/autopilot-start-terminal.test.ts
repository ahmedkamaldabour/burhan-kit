import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cli } from './item-fixture.js';
import { AT_TERMINAL, git, gitProject, OWNER, runDirOf, startRun } from './autopilot-fixture.js';

const REFUSED = /^burhan: autopilot start needs a person at a terminal: stdin and stdout are not both a terminal here, so the command may come from an agent's shell, and nothing was recorded\. The owner runs it in their own terminal: burhan autopilot start --by (\S+|"[^"]+"|<owner name>) --stories \S+$/m;

test('autopilot start with no terminal is refused, writes nothing, stays on the branch, and prints the command the owner runs (AC-03)', async () => {
  const dir = await gitProject();
  const r = await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', 'foo', '--id', 'run-one']);
  assert.equal(r.code, 2);
  assert.match(r.err, REFUSED);
  assert.match(r.err, /The owner runs it in their own terminal: burhan autopilot start --by dev-dabour --stories foo$/m);
  assert.equal(r.out, '');
  assert.equal(existsSync(runDirOf(dir)), false, 'no run record');
  assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'no branch made or checked out');
  assert.equal(git(dir, 'branch', '--list', 'autopilot/*'), '');
});

test('the refusal comes first, whatever else is wrong, and names a placeholder for a name or a list it cannot print (AC-03)', async () => {
  const dir = await gitProject();
  const none = await cli(dir, ['autopilot', 'start']);
  assert.equal(none.code, 2);
  assert.match(none.err, /burhan autopilot start --by <owner name> --stories <id,id,…>$/m);
  const spaced = await cli(dir, ['autopilot', 'start', '--by', 'Ahmed Ali', '--stories', 'foo,bar']);
  assert.match(spaced.err, /burhan autopilot start --by "Ahmed Ali" --stories foo,bar$/m);
  const odd = await cli(dir, ['autopilot', 'start', '--by', 'x"; rm -rf /', '--stories', 'foo; echo']);
  assert.match(odd.err, /burhan autopilot start --by <owner name> --stories <id,id,…>$/m);
  for (const r of [none, spaced, odd]) assert.match(r.err, REFUSED);
  assert.equal(existsSync(runDirOf(dir)), false);
});

test('autopilot start at a terminal works as before (AC-03)', async () => {
  const dir = await gitProject();
  const r = await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', 'foo', '--id', 'run-one'], AT_TERMINAL);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /autopilot start: run run-one authorized by dev-dabour/);
  assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'autopilot/run-one');
});

test('autopilot plan, status, resume and stop need no terminal (AC-03)', async () => {
  const dir = await gitProject();
  const plan = await cli(dir, ['autopilot', 'plan', '--stories', 'foo']);
  assert.equal(plan.code, 0, plan.err);
  assert.match(plan.out, /you run: burhan autopilot start --by <your name> --stories foo/);
  const id = await startRun(dir);
  for (const args of [['autopilot', 'status'], ['autopilot', 'status', id], ['autopilot', 'resume', id], ['autopilot', 'stop', id]]) {
    const r = await cli(dir, args);
    assert.equal(r.code, 0, `${args.join(' ')}: ${r.err}`);
    assert.doesNotMatch(r.err, /needs a person at a terminal/, args.join(' '));
  }
});
