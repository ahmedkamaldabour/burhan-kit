import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { autopilotRuns } from '../src/hooks/core/autopilot-cmds.mjs';
import { warningOf } from '../src/lib/autopilot-plan.js';
import { cli, planFile, read, setPlanStatus, storyFile, write } from './item-fixture.js';
import { AT_TERMINAL, gitProject, OWNER, runFile, startRun } from './autopilot-fixture.js';
import { gitState, snapshot } from './autopilot-readonly.js';

/** A feature item as `item new` makes it, its routing reason set to `reason`. */
async function story(dir: string, slug: string, scope: 'bounded' | 'architectural', reason: string): Promise<void> {
  const r = await cli(dir, ['item', 'new', slug, '--type', 'feature', '--scope', scope]);
  assert.equal(r.code, 0, r.err);
  write(storyFile(dir, slug), read(storyFile(dir, slug)).replace(/^- \*\*Routing reason:\*\*.*$/m, `- **Routing reason:** ${reason}`));
}
const warnings = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('WARNING'));

test('plan lists the batch in order with route and state, and warns on an architectural story and on one whose reason names an escalator (AC-01)', async () => {
  const dir = await gitProject();
  await story(dir, 'small', 'bounded', 'a local change to one label');
  await story(dir, 'money', 'bounded', 'it changes how an invoice total is rounded, money correctness');
  await story(dir, 'wide', 'architectural', 'a new public API and an irreversible migration');
  const r = await cli(dir, ['autopilot', 'plan', '--stories', 'foo,small,money,wide']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^autopilot plan: 4 stories, in this order; nothing was written, and this is not an authorization$/m);
  assert.match(r.out, /^ {2}1\. foo — feature \/ architectural — Draft$/m);
  assert.match(r.out, /^ {2}2\. small — feature \/ bounded — Draft$/m);
  assert.deepEqual(warnings(r.out), [
    'WARNING foo: architectural, no escalator named',
    'WARNING money: bounded, but its routing reason names: money or accounting',
    'WARNING wide: architectural; its routing reason names: persistent data model or migration, external integration contract or public API, irreversible behaviour',
  ]);
  assert.match(r.out, /^warnings: 3 of 4\./m);
  assert.match(r.out, /^to authorize this run, you run: burhan autopilot start --by <your name> --stories foo,small,money,wide {3}\(the agent never runs start\)$/m);
  const lines = r.out.split('\n');
  assert.ok(lines[lines.findIndex((l) => l.startsWith('  1. foo')) + 1]!.startsWith('WARNING foo'), 'the warning is the line under its story');
  assert.ok(!lines.some((l) => l.startsWith('WARNING small')), 'a bounded story that names no escalator has no warning');
});

test('warningOf reads a routing reason by keyword, and warns when the scope is not known (AC-01)', () => {
  assert.equal(warningOf('feature / bounded', null), null);
  assert.equal(warningOf('feature / bounded', 'rename one function'), null);
  assert.equal(warningOf('feature / architectural', null), 'architectural, no escalator named');
  assert.equal(warningOf('feature / architectural', 'adds a column to the orders table'), 'architectural, no escalator named', 'a miss is still warned');
  assert.equal(warningOf('change / bounded', 'security impact and concurrency'), 'bounded, but its routing reason names: security or privacy, concurrency or transaction rules');
  assert.equal(warningOf('bug / bounded', 'who may see a record: visibility rules'), 'bounded, but its routing reason names: authorization or visibility rules');
  assert.equal(warningOf('—', 'anything'), 'no exact route is written, so its scope is not known');
  assert.equal(warningOf('feature / architectural', 'derived state shared across modules'), 'architectural; its routing reason names: derived state shared across modules');
});

test('plan writes nothing: no run folder, no branch, no file, no change to git, and it needs no --by (AC-01, AC-09)', async () => {
  const dir = await gitProject();
  await story(dir, 'small', 'bounded', 'one label');
  const before = snapshot(dir);
  const git = gitState(dir);
  const r = await cli(dir, ['autopilot', 'plan', '--stories', 'foo,small']);
  assert.equal(r.code, 0, r.err);
  assert.equal(snapshot(dir), before, 'no file was written, changed or removed');
  assert.equal(gitState(dir), git, 'no ref, no commit, no branch, no status change');
  assert.equal(existsSync(join(dir, '.burhan', 'local', 'autopilot')), false, 'no run folder');
  const by = await cli(dir, ['autopilot', 'plan', '--by', OWNER, '--stories', 'foo']);
  assert.equal(by.code, 2);
  assert.match(by.err, /--by is not an option of autopilot plan/);
});

test('plan refuses an unknown story, a story listed twice, one that is over, a list that is empty and one that is too long, and writes nothing (AC-01, AC-09)', async () => {
  const dir = await gitProject();
  await story(dir, 'small', 'bounded', 'one label');
  await story(dir, 'gone', 'bounded', 'one label');
  write(planFile(dir, 'gone'), read(planFile(dir, 'gone')).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** Paused'));
  const before = snapshot(dir);
  const git = gitState(dir);
  const refused = async (stories: string | undefined, err: RegExp): Promise<void> => {
    const r = await cli(dir, stories === undefined ? ['autopilot', 'plan'] : ['autopilot', 'plan', '--stories', stories]);
    assert.equal(r.code, 2, `${stories}: ${r.out}`);
    assert.match(r.err, err, String(stories));
    assert.equal(r.out, '', `${stories}: nothing is printed as a plan`);
  };
  await refused('foo,nope', /item "nope" has no folder under the docs location/);
  await refused('foo,foo', /story foo is listed twice/);
  await refused('foo,small,foo', /story foo is listed twice/);
  await refused('foo,gone', /story gone is Paused: a run takes stories that are still open/);
  await refused(undefined, /--stories is needed/);
  await refused(' , ', /--stories is needed/);
  await refused('a,b,c,d,e,f,g,h,i,j,k', /a run takes at most 10 stories: 11 are listed/);
  assert.equal(snapshot(dir), before);
  assert.equal(gitState(dir), git);
  setPlanStatus(dir, 'Paused');
  assert.match((await cli(dir, ['autopilot', 'plan', '--stories', 'foo'])).err, /story foo is Paused/, 'the same refusal as start');
  assert.match((await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', 'foo'], AT_TERMINAL)).err, /story foo is Paused/);
});

test('plan refuses a story that a live run already holds, as start does, and a stopped run holds nothing (AC-01)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  const held = await cli(dir, ['autopilot', 'plan', '--stories', 'foo']);
  assert.equal(held.code, 2);
  assert.match(held.err, /story foo is already in the live run run-one/);
  assert.equal(held.out, '');
  assert.equal((await cli(dir, ['autopilot', 'stop', 'run-one'])).code, 0);
  assert.equal((await cli(dir, ['autopilot', 'plan', '--stories', 'foo'])).code, 0, 'a stopped run holds no story');
});

test('start prints the same WARNING lines before its record and never refuses because of one (AC-01)', async () => {
  const dir = await gitProject();
  await story(dir, 'small', 'bounded', 'one label');
  const planned = await cli(dir, ['autopilot', 'plan', '--stories', 'foo,small']);
  const r = await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', 'foo,small', '--id', 'run-one'], AT_TERMINAL);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(warnings(r.out), warnings(planned.out));
  assert.deepEqual(warnings(r.out), ['WARNING foo: architectural, no escalator named']);
  assert.ok(r.out.indexOf('WARNING foo') < r.out.indexOf('autopilot start: run run-one authorized by'), 'the warnings come before the record output');
  const quiet = await gitProject();
  await story(quiet, 'small', 'bounded', 'one label');
  const none = await cli(quiet, ['autopilot', 'start', '--by', OWNER, '--stories', 'small', '--id', 'run-one'], AT_TERMINAL);
  assert.equal(none.code, 0, none.err);
  assert.deepEqual(warnings(none.out), []);
});

test('the agent may run plan: it is not read as a run start (AC-01, AC-08)', () => {
  assert.deepEqual(autopilotRuns(['burhan autopilot plan --stories foo,bar']), ['plan']);
  assert.deepEqual(autopilotRuns(['npx burhan-kit autopilot resume run-one']), ['resume']);
  assert.ok(!autopilotRuns(['burhan autopilot plan --stories foo; burhan autopilot resume run-one']).includes('start'));
});

test('plan refuses while a run record is unreadable, as start does, with the same words, and writes nothing (AC-01, AC-09)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  writeFileSync(runFile(dir), '{ not json');
  const before = snapshot(dir);
  const git = gitState(dir);
  const r = await cli(dir, ['autopilot', 'plan', '--stories', 'foo']);
  assert.equal(r.code, 2);
  assert.match(r.err, /run run-one has an unreadable run record .*; no run starts while such a record is there/);
  assert.equal(r.out, '');
  const s = await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', 'foo'], AT_TERMINAL);
  assert.equal(s.err, r.err, 'the same words as start');
  assert.equal(snapshot(dir), before);
  assert.equal(gitState(dir), git);
});
