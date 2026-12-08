import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, read } from './item-fixture.js';
import { AT_TERMINAL, git, gitProject, passQc, realCommit, runDirOf, runFile, startRun } from './autopilot-fixture.js';

test('stop is durable: the stop is written in the run record too, so a stopped run stays stopped when the STOP file is deleted (AC-11)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  const r = await cli(dir, ['autopilot', 'stop', 'run-one', '--reason', 'the owner wants to look']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /run run-one is stopped; --under is refused from now on, and the stop is recorded in the run record too/);
  assert.match((JSON.parse(read(runFile(dir))) as { stoppedAt: string }).stoppedAt, /^\d{4}-\d{2}-\d{2}T/);
  rmSync(join(runDirOf(dir), 'STOP'));
  const status = await cli(dir, ['autopilot', 'status', 'run-one']);
  assert.match(status.out, /run run-one — stopped: the stop is recorded in the run record/);
  passQc(dir);
  const done = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', realCommit(dir)]);
  assert.equal(done.code, 2);
  assert.match(done.err, /run run-one is not live: stopped: the stop is recorded in the run record/);
  assert.match((await cli(dir, ['autopilot', 'stop', 'run-one'])).out, /already stopped/);
});

test('a STOP file made by hand is written into the record by the next stop; to go on the owner starts a new run (AC-11)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  writeFileSync(join(runDirOf(dir), 'STOP'), '');
  const again = await cli(dir, ['autopilot', 'stop', 'run-one']);
  assert.equal(again.code, 0, again.err);
  assert.doesNotMatch(again.out, /already stopped/);
  rmSync(join(runDirOf(dir), 'STOP'));
  assert.match((await cli(dir, ['autopilot', 'status'])).out, /^run-one — stopped: the stop is recorded in the run record/m);
  git(dir, 'checkout', '-q', 'main');
  const next = await cli(dir, ['autopilot', 'start', '--by', 'dev-dabour', '--stories', 'foo', '--id', 'run-two'], AT_TERMINAL);
  assert.equal(next.code, 0, next.err);
});
