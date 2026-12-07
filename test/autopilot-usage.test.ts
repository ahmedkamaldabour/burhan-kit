import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cli } from './item-fixture.js';
import { gitProject } from './autopilot-fixture.js';

const form = (l: string): string => /^ {2}(autopilot [a-z]+)/.exec(l)?.[1] ?? '';

test('autopilot lists eleven forms, and plan and resume answer --help with their own usage lines and say the agent may run them (AC-08)', async () => {
  const dir = await gitProject();
  const all = await cli(dir, ['autopilot', '--help']);
  assert.equal(all.code, 0);
  assert.deepEqual(all.out.split('\n').map(form).filter((f) => f !== '').sort(), ['autopilot decided', 'autopilot done', 'autopilot park', 'autopilot plan', 'autopilot pr', 'autopilot push', 'autopilot report', 'autopilot resume', 'autopilot start', 'autopilot status', 'autopilot stop']);
  const plan = await cli(dir, ['autopilot', 'plan', '--help']);
  assert.equal(plan.code, 0);
  assert.match(plan.out, /^ {2}autopilot plan --stories <id,id,…> \[--docs <path>\]$/m);
  assert.match(plan.out, /writes nothing and is not an authorization \(the agent may run it\)/);
  assert.doesNotMatch(plan.out, /autopilot (start|resume)/);
  const resume = await cli(dir, ['autopilot', 'resume', '--help']);
  assert.equal(resume.code, 0);
  assert.match(resume.out, /^ {2}autopilot resume <run id> \[--docs <path>\]$/m);
  assert.match(resume.out, /it revives nothing, and for a run that cannot go on it prints the owner's start command for the stories not reached \(the agent may run it\)/);
  assert.doesNotMatch(resume.out, /autopilot (start|plan)/);
  const start = await cli(dir, ['autopilot', 'start', '--help']);
  assert.match(start.out, /the agent never runs it/, 'start stays the owner\'s alone');
  assert.match(start.out, /it is refused when stdin or stdout is not a terminal/, 'either one not a terminal refuses the start (QC finding 12)');
});
