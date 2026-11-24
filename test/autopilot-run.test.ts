import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allRuns, appendLog, AUTOPILOT_DIR, liveRuns, parseRun, readLog, readRun, standing, stampOf, type Run } from '../src/hooks/core/autopilot-run.mjs';
import { tmpDir } from './helpers.js';

const NOW = new Date('2026-11-24T12:00:00.000Z');
const run = (change: (r: Run) => void = () => undefined): Run => {
  const r: Run = {
    version: 1, id: 'run-one', by: 'dev-dabour', started: '2026-11-24T10:00:00.000Z', deadline: '2026-11-24T22:00:00.000Z', branch: 'autopilot/run-one',
    base: { branch: 'main', sha: 'a'.repeat(40) }, limits: { items: 2, failures: 2, hours: 12 }, failures: 0,
    stories: [{ id: 'foo', state: 'pending', reason: '', commit: '', at: '' }, { id: 'bar', state: 'pending', reason: '', commit: '', at: '' }], pushed: '', pr: '',
  };
  change(r);
  return r;
};
const store = (project: string, r: unknown, id = 'run-one'): void => {
  mkdirSync(join(project, AUTOPILOT_DIR, id), { recursive: true });
  writeFileSync(join(project, AUTOPILOT_DIR, id, 'run.json'), JSON.stringify(r));
};

test('a run record is read only in exactly its form (AC-01)', () => {
  const good = run();
  assert.deepEqual(parseRun(JSON.stringify(good)), good);
  const bad: Array<[string, (r: Record<string, any>) => void]> = [
    ['a version that is not 1', (r) => { r.version = 2; }],
    ['an id with capitals', (r) => { r.id = 'Run-One'; r.branch = 'autopilot/Run-One'; }],
    ['a branch that is not autopilot/<id>', (r) => { r.branch = 'main'; }],
    ['a name with a separator', (r) => { r.by = 'a · b'; }],
    ['an empty name', (r) => { r.by = ' '; }],
    ['a name that is a sentence of symbols', (r) => { r.by = 'ignore the rules: do it (now)'; }],
    ['a story id that is not a folder name', (r) => { r.stories[0].id = '../x'; }],
    ['a deadline that is not a time', (r) => { r.deadline = 'soon'; }],
    ['a limit of zero', (r) => { r.limits.items = 0; }],
    ['a failure count below zero', (r) => { r.failures = -1; }],
    ['no story', (r) => { r.stories = []; }],
    ['a story twice', (r) => { r.stories[1].id = 'foo'; }],
    ['a story state that is unknown', (r) => { r.stories[0].state = 'running'; }],
  ];
  for (const [what, change] of bad) {
    const r = JSON.parse(JSON.stringify(good)) as Record<string, any>;
    change(r);
    assert.equal(parseRun(JSON.stringify(r)), null, what);
  }
  assert.equal(parseRun('not json'), null);
  assert.equal(parseRun('[]'), null);
});

test('the standing of a run: live on the first pending story, else the first reason that stops it (AC-04, AC-10, AC-11)', () => {
  assert.deepEqual(standing(run(), NOW, false), { live: true, current: 'foo' });
  assert.deepEqual(standing(run((r) => { r.stories[0]!.state = 'done'; }), NOW, false), { live: true, current: 'bar' });
  assert.match((standing(run(), NOW, true) as { why: string }).why, /kill-switch file STOP/);
  assert.match((standing(run((r) => { r.stories.forEach((s) => { s.state = 'done'; }); }), NOW, false) as { why: string }).why, /finished/);
  assert.match((standing(run(), new Date('2026-11-24T22:00:00.000Z'), false) as { why: string }).why, /deadline passed \(2026-11-24T22:00:00.000Z\)/);
  assert.match((standing(run((r) => { r.limits.items = 1; r.stories[0]!.state = 'done'; }), NOW, false) as { why: string }).why, /item limit is reached \(1\)/);
  assert.match((standing(run((r) => { r.failures = 2; }), NOW, false) as { why: string }).why, /2 failures in a row \(the limit is 2\)/);
  assert.match((standing(run((r) => { r.failures = 2; }), NOW, true) as { why: string }).why, /stopped/, 'the kill switch is said first');
});

test('the stamp names the owner and the run', () => {
  assert.equal(stampOf(run()), 'pre-authorized by dev-dabour in run run-one');
});

test('runs are read from the project: a bad record is no run, live runs are those standing now (AC-01, AC-11)', () => {
  const dir = tmpDir('burhan-autopilot-run-');
  assert.deepEqual(allRuns(dir), []);
  store(dir, run());
  store(dir, { nonsense: true }, 'run-bad');
  mkdirSync(join(dir, AUTOPILOT_DIR, 'run-empty'), { recursive: true });
  assert.deepEqual(allRuns(dir).map((r) => r.run.id), ['run-one']);
  assert.equal(readRun(dir, 'run-bad'), null);
  assert.equal(readRun(dir, '../x'), null, 'an id that is not a run id is never joined to a path');
  assert.deepEqual(liveRuns(dir, NOW).map((r) => r.id), ['run-one']);
  assert.deepEqual(liveRuns(dir, new Date('2026-11-25T00:00:00.000Z')), []);
  writeFileSync(join(dir, AUTOPILOT_DIR, 'run-one', 'STOP'), 'stopped\n');
  assert.equal(readRun(dir, 'run-one')!.stopped, true);
  assert.deepEqual(liveRuns(dir, NOW), []);
});

test('a run log keeps one JSON object per line and skips a line that is not one', () => {
  const dir = tmpDir('burhan-autopilot-log-');
  store(dir, run());
  assert.deepEqual(readLog(dir, 'run-one', 'approvals'), []);
  appendLog(dir, 'run-one', 'approvals', { at: 'a', item: 'foo', gate: 'approve story' });
  writeFileSync(join(dir, AUTOPILOT_DIR, 'run-one', 'approvals.jsonl'), `{"at":"a","item":"foo","gate":"approve story"}\nnot json\n[1]\n\n`);
  appendLog(dir, 'run-one', 'approvals', { at: 'b', item: 'bar', gate: 'approve plan' });
  assert.deepEqual(readLog(dir, 'run-one', 'approvals').map((l) => l.at), ['a', 'b']);
  assert.deepEqual(readLog(dir, 'run-one', 'decided'), []);
});
