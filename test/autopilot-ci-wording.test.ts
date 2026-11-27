import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { cli, read } from './item-fixture.js';
import { answer, cliWith, gitProject, recorder, runDirOf, shippableRun, startRun } from './autopilot-fixture.js';

const CI = 'CI was not measured: the kit does not read checks; the owner looks at the pull request.';

test('status says plainly that CI was not measured, for a live run and for one that ended (AC-05)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  const live = await cli(dir, ['autopilot', 'status', 'run-one']);
  assert.ok(live.out.includes(`  ${CI}\n`));
  assert.equal((await cli(dir, ['autopilot', 'stop', 'run-one'])).code, 0);
  assert.ok((await cli(dir, ['autopilot', 'status', 'run-one'])).out.includes(`  ${CI}\n`));
});

test('the report names CI in its Not measured section, in the plain words, and the old weaker line is gone (AC-05)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  assert.equal((await cli(dir, ['autopilot', 'report', 'run-one'])).code, 0);
  const report = read(join(runDirOf(dir), 'report.md'));
  const section = report.slice(report.indexOf('## Not measured'));
  assert.ok(section.includes(`- ${CI}\n`), section);
  assert.ok(section.includes('- Tokens spent: the kit does not count them.'), 'the other lines stay');
  assert.ok(!report.includes('this report does not read them'), 'the weaker form is replaced, not kept beside it');
});

test('the pull request body is the report, so the owner reads the CI line in the pull request too, and opening it asks gh for nothing but the draft (AC-05)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  const rec = recorder((cmd, args) => (cmd === 'gh' ? answer('https://github.com/o/r/pull/9\n') : cmd === 'git' && args[0] === 'push' ? answer() : undefined));
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run)).code, 0);
  const r = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(r.code, 0, r.err);
  assert.ok(read(join(runDirOf(dir), 'pr-body.md')).includes(`- ${CI}\n`));
  const gh = rec.calls.filter((c) => c.cmd === 'gh');
  assert.equal(gh.length, 1, 'one gh call: no check is read, nothing is waited for');
  assert.deepEqual(gh[0]!.args.slice(0, 3), ['pr', 'create', '--draft']);
});
