import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cli, read, storyFile, write } from './item-fixture.js';
import { gitProject, startRun } from './autopilot-fixture.js';

test('guide reads autopilot as the mode only while a live run names the item, and says how the agent approves under it (AC-07)', async () => {
  const dir = await gitProject();
  write(storyFile(dir), read(storyFile(dir)).replace(/^- \*\*Mode:\*\*.*$/m, '- **Mode:** autopilot'));
  const none = await cli(dir, ['guide', 'foo']);
  assert.equal(none.code, 0, none.err);
  assert.match(none.out, /^guide: foo — feature \/ architectural \(mode autopilot, but no live run names this item: it runs as step\)$/m);
  assert.doesNotMatch(none.out, /^autopilot: /m);
  await startRun(dir);
  const live = await cli(dir, ['guide', 'foo']);
  assert.match(live.out, /^guide: foo — feature \/ architectural \(mode autopilot, run run-one\)$/m);
  assert.match(live.out, /^autopilot: run run-one is live for this item, authorized by dev-dabour: the agent approves with --under autopilot:run-one where next: says --by <owner name>, never merges, tags or publishes, and works on autopilot\/run-one only$/m);
  assert.equal((await cli(dir, ['autopilot', 'stop', 'run-one'])).code, 0);
  const stopped = await cli(dir, ['guide', 'foo']);
  assert.match(stopped.out, /\(mode autopilot, but no live run names this item: it runs as step\)/);
  assert.doesNotMatch(stopped.out, /^autopilot: /m);
});

test('guide with another mode is as it was, and a live run that names the item is told even when the story says step (AC-07)', async () => {
  const dir = await gitProject();
  write(storyFile(dir), read(storyFile(dir)).replace(/^- \*\*Mode:\*\*.*$/m, '- **Mode:** auto'));
  assert.match((await cli(dir, ['guide', 'foo'])).out, /^guide: foo — feature \/ architectural \(mode auto\)$/m);
  await startRun(dir);
  const out = (await cli(dir, ['guide', 'foo'])).out;
  assert.match(out, /^guide: foo — feature \/ architectural \(mode auto\)$/m);
  assert.match(out, /^autopilot: run run-one is live for this item/m);
});
