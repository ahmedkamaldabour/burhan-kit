import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { applyPlan, planInstall } from '../src/lib/install.js';
import { runCli } from '../src/main.js';
import { capture, tmpDir } from './helpers.js';

const STATE = '.burhan/local/PROGRESS.md';

/** An installed Claude Code project (the CLAUDE.md block, the core, the bindings, skills, phases, commands, the reviewer) with one item in Now. */
export async function installedProject(config = "WF_CHECK_CMD='npm test'\nWF_CODE_REGEX='\\.ts$'\nWF_CHAT_LANGUAGE='English'\n"): Promise<string> {
  const d = tmpDir('burhan-footprint-');
  spawnSync('git', ['init', '-q'], { cwd: d });
  mkdirSync(join(d, '.burhan/local'), { recursive: true });
  writeFileSync(join(d, '.burhan/workflow.config'), config);
  applyPlan(planInstall({ mode: 'init', target: d, agents: ['claude'], apply: true, bootstrap: true }));
  // The kit is installed in the project (a devDependency), as setup leaves it: no KIT COMMAND NOT FOUND line at session start.
  mkdirSync(join(d, 'node_modules/.bin'), { recursive: true });
  for (const name of ['burhan', 'burhan.cmd']) { writeFileSync(join(d, 'node_modules/.bin', name), '#!/bin/sh\n'); chmodSync(join(d, 'node_modules/.bin', name), 0o755); }
  writeFileSync(join(d, STATE), '# State\n\n## Now\n\n## Waiting on you\n- nothing\n');
  const c = capture(d);
  const code = await runCli(['item', 'new', 'demo', '--type', 'change', '--scope', 'bounded'], c.io);
  assert.equal(code, 0, c.o.err);
  return d;
}
