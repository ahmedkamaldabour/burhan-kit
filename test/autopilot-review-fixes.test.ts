import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { person } from '../src/lib/approve.js';
import { parseRun } from '../src/hooks/core/autopilot-run.mjs';
import { cli, read, write } from './item-fixture.js';
import { AT_TERMINAL, gitProject, OWNER, passQc, realCommit, runDirOf, runFile, startRun } from './autopilot-fixture.js';
import { notOnWindows } from './helpers.js';

// Review findings 2, 3 and 4 of sub-unit 1 (027-autopilot-mode).

test('a run record cut short is unreadable: status and the commands name it, nothing it holds is authorized, and stop ends it (review 2)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  write(runFile(dir), '{"version":1,"id":"run-one"');
  const status = await cli(dir, ['autopilot', 'status', 'run-one']);
  assert.equal(status.code, 0, status.err);
  assert.match(status.out, /unreadable run record/);
  const all = await cli(dir, ['autopilot', 'status']);
  assert.match(all.out, /run-one .*unreadable run record/);
  assert.doesNotMatch(all.out, /no run in this project/);
  const done = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', 'abcdef1']);
  assert.equal(done.code, 2);
  assert.match(done.err, /unreadable run record/);
  const park = await cli(dir, ['autopilot', 'park', 'run-one', 'foo', '--reason', 'a reason of three words']);
  assert.equal(park.code, 2);
  assert.match(park.err, /unreadable run record/);
  const next = await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', 'foo', '--id', 'run-two'], AT_TERMINAL);
  assert.equal(next.code, 2);
  assert.match(next.err, /unreadable run record/);
  const stop = await cli(dir, ['autopilot', 'stop', 'run-one', '--reason', 'the record is cut']);
  assert.equal(stop.code, 0, stop.err);
  assert.match(stop.out, /unreadable run record/);
  assert.ok(existsSync(join(runDirOf(dir), 'STOP')), 'the stop mark is written');
  assert.match((await cli(dir, ['autopilot', 'stop', 'run-one'])).out, /already stopped/);
});

test('a run record is changed under a lock: a record locked by another writer is refused and nothing is written (review 3)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  passQc(dir);
  const before = read(runFile(dir));
  // a lock held by another writer: its time is in the future, so it is never older than the stale age and the command waits out its wait and refuses
  const lock = join(runDirOf(dir), 'run.json.lock');
  write(lock, 'another writer 1 abc\n');
  const later = (Date.now() + 60_000) / 1000;
  utimesSync(lock, later, later);
  const r = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', realCommit(dir)]);
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /locked by another writer/);
  assert.equal(read(runFile(dir)), before);
});

test('a leftover run lock older than the stale age is taken over, so a crashed command does not block the run (review 3)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  passQc(dir);
  const lock = join(runDirOf(dir), 'run.json.lock');
  write(lock, 'a dead writer 1 abc\n');
  const old = (Date.now() - 60_000) / 1000;
  utimesSync(lock, old, old);
  const r = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', realCommit(dir)]);
  assert.equal(r.code, 0, r.err);
  assert.equal(existsSync(lock), false, 'the lock is released');
});

test('the run record is replaced by a rename, not written into: a read-only record is still replaced (review 3)', { skip: notOnWindows('file modes differ on Windows') || (process.getuid?.() === 0 ? 'root ignores file modes' : false) }, async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  passQc(dir);
  const { chmodSync } = await import('node:fs');
  chmodSync(runFile(dir), 0o444);
  const r = await cli(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', realCommit(dir)]);
  assert.equal(r.code, 0, r.err);
  assert.equal(parseRun(read(runFile(dir)))!.stories[0]!.state, 'done');
});

test('an owner name that carries the stamp word is refused anywhere in the name, in any case, spelling or width (review 4)', async () => {
  for (const by of ['Ahmed pre-authorized by X', 'Ahmed PRE-AUTHORIZED', 'Ahmed pre‑authorized', 'Ahmed ｐｒｅ-authorized', 'Ahmed pre authorized']) {
    const dir = await gitProject();
    const r = await cli(dir, ['autopilot', 'start', '--by', by, '--stories', 'foo', '--id', 'run-one'], AT_TERMINAL);
    assert.equal(r.code, 2, by);
    assert.match(r.err, /--by/, by);
    assert.equal(existsSync(runDirOf(dir)), false, by);
  }
});

test('an owner name is one to four words of letters, digits and . _ \' - (review 4)', async () => {
  const dir = await gitProject();
  const long = await cli(dir, ['autopilot', 'start', '--by', 'Ahmed Ali Hassan Nabil Saad', '--stories', 'foo', '--id', 'run-one'], AT_TERMINAL);
  assert.equal(long.code, 2);
  assert.match(long.err, /--by/);
  assert.equal(existsSync(runDirOf(dir)), false);
  const four = await cli(dir, ['autopilot', 'start', '--by', 'Ahmed Ali Hassan Nabil', '--stories', 'foo', '--id', 'run-one'], AT_TERMINAL);
  assert.equal(four.code, 0, four.err);
});

test('person() refuses the stamp word anywhere in a name, as the run record does (review 4)', () => {
  for (const by of ['Ahmed pre-authorized by x', 'pre-authorized by x in run y', 'Ahmed PRE‑AUTHORIZED']) {
    assert.throws(() => person(by), /stamp/, by);
  }
  assert.equal(person('Ahmed Ali'), 'Ahmed Ali');
});
