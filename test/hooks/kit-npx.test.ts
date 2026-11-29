import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { run } from '../../src/hooks/main.mjs';
import { kitCommand, kitFound, kitMissing, realKitProbe, type KitProbe } from '../../src/hooks/core/kit-command.mjs';
import { runChecks, type Probe } from '../../src/lib/doctor.js';
import { install } from '../../src/lib/install.js';
import { readVersion } from '../../src/lib/kit.js';
import { runAnswers } from '../../src/lib/setup/agent.js';
import { kitStepLines } from '../../src/lib/setup/kit-step.js';
import { scriptedPrompter } from '../../src/lib/setup/prompter.js';
import { runWizard } from '../../src/lib/setup/wizard.js';
import { capture, posixOnly, tmpDir } from '../helpers.js';

// AC-11 to AC-14, AC-21, AC-23: npx's own PATH entries are not an install; one function answers for doctor, setup and the session-start hook.
const fake = (files: string[], env: Record<string, string>, platform: NodeJS.Platform = 'linux'): KitProbe => ({ isFile: (p) => files.includes(p), isRunnable: (p) => files.includes(p), env, platform });

test('AC-11 a burhan in a PATH folder with an _npx segment is not an install, however the PATH is written', () => {
  const npx = '/home/u/.npm/_npx/6e0e4c/node_modules/.bin';
  assert.equal(kitFound('/proj', fake([`${npx}/burhan`], { PATH: `${npx}:/usr/bin` })), false);
  assert.equal(kitFound('/proj', fake([`${npx}/burhan`], { PATH: `/usr/bin:${npx}` })), false);
  assert.equal(kitFound('/proj', fake([`${npx}/burhan`], { PATH: '/usr/bin' })), false, 'the same project with a plain PATH');
  const line = kitMissing('/proj', fake([`${npx}/burhan`], { PATH: npx }), '1.2.3');
  assert.notEqual(line, null, 'an install line is printed');
  assert.equal(line, kitMissing('/proj', fake([], { PATH: '/usr/bin' }), '1.2.3'), 'the same line as for a plain PATH');
});

test('AC-12 a project that has node_modules/.bin/burhan stays found, with or without an npx PATH', () => {
  const npx = '/home/u/.npm/_npx/6e0e4c/node_modules/.bin';
  for (const PATH of [npx, '/usr/bin', `${npx}:/usr/bin`]) assert.equal(kitFound('/proj', fake(['/proj/node_modules/.bin/burhan'], { PATH })), true, PATH);
  assert.equal(kitMissing('/proj', fake(['/proj/node_modules/.bin/burhan'], { PATH: npx }), '1.2.3'), null);
});

test('AC-13 a burhan in a PATH folder that is not under _npx stays found, also while npx runs; the rule holds on Windows paths', () => {
  const npx = '/home/u/.npm/_npx/6e0e4c/node_modules/.bin';
  assert.equal(kitFound('/proj', fake(['/usr/local/bin/burhan'], { PATH: `${npx}:/usr/local/bin` })), true, 'a global install');
  assert.equal(kitFound('/proj', fake(['/home/u/.nvm/versions/node/v24.13.0/bin/burhan'], { PATH: `${npx}:/home/u/.nvm/versions/node/v24.13.0/bin` })), true, 'an nvm bin folder');
  assert.equal(kitFound('/proj', fake(['/home/u/_npx_tools/bin/burhan'], { PATH: '/home/u/_npx_tools/bin' })), true, 'a segment that only starts with _npx is not the folder');
  const win = (files: string[], PATH: string): KitProbe => fake(files, { Path: PATH }, 'win32');
  const wnpx = 'C:\\Users\\u\\AppData\\Local\\npm-cache\\_npx\\6e0e4c\\node_modules\\.bin';
  assert.equal(kitFound('C:\\proj', win([`${wnpx}\\burhan.cmd`], wnpx)), false, 'Windows: npx folder');
  assert.equal(kitFound('C:\\proj', win([`${wnpx}\\burhan.cmd`], wnpx.replaceAll('\\', '/'))), false, 'Windows: a PATH written with / separators');
  assert.equal(kitFound('C:\\proj', win(['C:\\Program Files\\nodejs\\burhan.cmd'], `${wnpx};C:\\Program Files\\nodejs`)), true, 'Windows: a global install beside the npx folder');
});

test('AC-23 the private copy counts: .burhan/kit/node_modules/.bin/burhan (burhan.cmd or burhan.exe on Windows), with a plain PATH and with an npx PATH', () => {
  const bin = '/proj/.burhan/kit/node_modules/.bin';
  assert.equal(kitFound('/proj', fake([`${bin}/burhan`], { PATH: '/usr/bin' })), true);
  assert.equal(kitFound('/proj', fake([`${bin}/burhan`], { PATH: '/home/u/.npm/_npx/a/node_modules/.bin' })), true);
  assert.equal(kitFound('/proj', fake([`${bin}/burhan`], { PATH: '' }, 'linux')), true);
  assert.equal(kitFound('/proj', fake([`${bin}/other`], { PATH: '' })), false);
  const win = (files: string[]): KitProbe => fake(files, { PATH: '' }, 'win32');
  assert.equal(kitFound('C:\\proj', win(['C:\\proj\\.burhan\\kit\\node_modules\\.bin\\burhan.cmd'])), true);
  assert.equal(kitFound('C:\\proj', win(['C:\\proj\\.burhan\\kit\\node_modules\\.bin\\burhan.exe'])), true);
  assert.equal(kitFound('C:\\proj', win(['C:\\proj\\.burhan\\kit\\node_modules\\.bin\\burhan'])), false, 'the sh shim alone is not enough');
});

test('kitCommand names the private copy only when that is the only copy in the project', () => {
  const cli = '/proj/.burhan/kit/node_modules/burhan-kit/dist/cli.js';
  assert.equal(kitCommand('/proj', fake([cli], { PATH: '' })), 'node .burhan/kit/node_modules/burhan-kit/dist/cli.js');
  assert.equal(kitCommand('/proj', fake([cli, '/proj/node_modules/.bin/burhan'], { PATH: '' })), 'npx burhan-kit', 'the project\'s own install wins');
  assert.equal(kitCommand('/proj', fake([], { PATH: '' })), 'npx burhan-kit');
});

test('kitCommand with absolute: true names the private launcher by its absolute path (quoted when it has a space, right on win32), and the default stays relative', () => {
  const cli = '/proj/.burhan/kit/node_modules/burhan-kit/dist/cli.js';
  assert.equal(kitCommand('/proj', fake([cli], { PATH: '' }), { absolute: true }), 'node /proj/.burhan/kit/node_modules/burhan-kit/dist/cli.js');
  assert.equal(kitCommand('/my proj', fake(['/my proj/.burhan/kit/node_modules/burhan-kit/dist/cli.js'], { PATH: '' }), { absolute: true }), 'node "/my proj/.burhan/kit/node_modules/burhan-kit/dist/cli.js"');
  assert.equal(kitCommand('C:\\my proj', fake(['C:\\my proj\\.burhan\\kit\\node_modules\\burhan-kit\\dist\\cli.js'], { PATH: '' }, 'win32'), { absolute: true }), 'node "C:\\my proj\\.burhan\\kit\\node_modules\\burhan-kit\\dist\\cli.js"');
  assert.equal(kitCommand('/proj', fake([cli, '/proj/node_modules/.bin/burhan'], { PATH: '' }), { absolute: true }), 'npx burhan-kit', 'npx has no path to make absolute');
  assert.equal(kitCommand('/proj', fake([cli], { PATH: '' })), 'node .burhan/kit/node_modules/burhan-kit/dist/cli.js', 'the default (the Kit command row) stays relative');
});

// ---- the callers, on real files: doctor, setup (wizard and --agent) and the session-start hook give one answer ----
const home = tmpDir('burhan-kitnpx-home-');
function binFolder(dir: string): string { mkdirSync(dir, { recursive: true }); const f = join(dir, 'burhan'); writeFileSync(f, '#!/bin/sh\n'); chmodSync(f, 0o755); return dir; }
function project(o: { nodeModules?: boolean; packageJson?: boolean; stack?: boolean } = {}): string {
  const p = tmpDir('burhan-kitnpx-');
  spawnSync('git', ['init', '-q'], { cwd: p });
  install({ mode: 'init', target: p, agents: ['claude'], apply: true, bootstrap: false }, capture(p).io);
  if (o.packageJson === true) writeFileSync(join(p, 'package.json'), '{}\n');
  if (o.nodeModules === true) binFolder(join(p, 'node_modules/.bin'));
  if (o.stack === true) writeFileSync(join(p, '.burhan/workflow.config'), "WF_STACK_SETUP='pending'\n");
  return p;
}
async function hook(p: string, PATH: string): Promise<string> {
  const r = await run(['core', 'session-gates'], JSON.stringify({ event: 'session_start', project_dir: p, session: 'S1' }), { ...process.env, PATH, WF_EVIDENCE_DIR: tmpDir('burhan-kitnpx-ev-') });
  return r.stdout === '' ? '' : (JSON.parse(r.stdout) as { message: string }).message;
}
const answers = (): string => { const f = join(tmpDir('burhan-kitnpx-answers-'), 'answers.json'); writeFileSync(f, JSON.stringify({ agents: 'claude', mode: 'step', docs: 'private' })); return f; };
const doctorWarns = (p: string, kit: KitProbe): boolean => runChecks(p, { nodeVersion: () => '24.13.0', claudeVersion: () => '2.1.296', home: () => home, kitProbe: () => kit } satisfies Probe).some((c) => c.status === 'warn' && c.text.startsWith('kit command not found without the network'));

test('AC-11 AC-12 AC-13 AC-14 doctor, setup (wizard and --agent) and the session-start hook give the same answer for the same project and PATH', { skip: posixOnly }, async () => {
  const npx = binFolder(join(tmpDir('burhan-kitnpx-cache-'), '_npx', 'abc123', 'node_modules', '.bin'));
  const global = binFolder(join(tmpDir('burhan-kitnpx-global-'), 'bin'));
  const plain = tmpDir('burhan-kitnpx-plain-');
  const scenarios: Array<[string, { nodeModules?: boolean; packageJson?: boolean }, string, boolean]> = [
    ['npx PATH, nothing installed (package.json)', { packageJson: true }, npx, false],
    ['npx PATH, nothing installed (no package.json)', {}, npx, false],
    ['plain PATH, nothing installed', { packageJson: true }, plain, false],
    ['npx PATH, project has node_modules/.bin/burhan', { packageJson: true, nodeModules: true }, npx, true],
    ['plain PATH, project has node_modules/.bin/burhan', { packageJson: true, nodeModules: true }, plain, true],
    ['npx PATH beside a global install', {}, `${npx}:${global}`, true],
  ];
  for (const [name, o, PATH, found] of scenarios) {
    const p = project(o);
    const kit = realKitProbe({ PATH });
    assert.equal(kitFound(p, kit), found, `${name}: the finder`);
    assert.equal(doctorWarns(p, kit), !found, `${name}: doctor`);
    const a = capture();
    assert.equal(runAnswers(p, answers(), true, a.io, 'en', home, undefined, { kit }), 0, a.o.err);
    assert.equal(a.o.out.includes('Before step 3'), !found, `${name}: setup --answers`);
    const w = capture(p);
    assert.equal(await runWizard(p, w.io, scriptedPrompter(['use', 'apply']), 'en', home, false, kit), 0, w.o.err);
    assert.equal(w.o.out.includes('Before step 3'), !found, `${name}: the wizard`);
    assert.equal(kitStepLines(p, 'en', kit, readVersion()).length === 0, found, `${name}: the step lines`);
    assert.equal((await hook(p, PATH)).includes('KIT COMMAND NOT FOUND'), !found, `${name}: the session-start hook`);
  }
});

test('AC-21 with node_modules/.bin/burhan and WF_STACK_SETUP=pending a plain PATH gives the FIRST USE sentence and no KIT COMMAND NOT FOUND; without the install the reminder comes back', { skip: posixOnly }, async () => {
  const plain = tmpDir('burhan-kitnpx-plain-');
  const withKit = project({ nodeModules: true, packageJson: true, stack: true });
  const m = await hook(withKit, plain);
  assert.ok(m.includes('FIRST USE'), m);
  assert.ok(m.includes('run `npx burhan-kit setup --stack` and follow it'), 'the project\'s own install: npx runs it offline');
  assert.ok(!m.includes('KIT COMMAND NOT FOUND'), m);
  const without = project({ packageJson: true, stack: true });
  const n = await hook(without, plain);
  assert.ok(n.includes('FIRST USE') && n.includes('KIT COMMAND NOT FOUND'), n);
});

test('AC-23 AC-21 a project with only the private copy is found with a plain PATH, and its FIRST USE sentence names the private launcher, not npx', { skip: posixOnly }, async () => {
  const p = project({ stack: true });
  const cli = join(p, '.burhan/kit/node_modules/burhan-kit/dist/cli.js');
  mkdirSync(join(p, '.burhan/kit/node_modules/burhan-kit/dist'), { recursive: true });
  writeFileSync(cli, 'console.log("kit")\n');
  binFolder(join(p, '.burhan/kit/node_modules/.bin'));
  const plain = tmpDir('burhan-kitnpx-plain-');
  assert.equal(kitFound(p, realKitProbe({ PATH: plain })), true);
  assert.equal(doctorWarns(p, realKitProbe({ PATH: plain })), false);
  const m = await hook(p, plain);
  assert.ok(!m.includes('KIT COMMAND NOT FOUND'), m);
  assert.ok(m.includes(`run \`node ${cli} setup --stack\` and follow it`), m);
  assert.ok(!m.includes('`node .burhan/kit'), 'no relative launcher in the session text');
});

// QC finding 12: doctor names the place the kit command was found.
test('doctor names .burhan/kit when the private copy is where the kit command was found', { skip: posixOnly }, () => {
  const p = project({});
  binFolder(join(p, '.burhan/kit/node_modules/.bin'));
  const probe: Probe = { nodeVersion: () => '24.13.0', claudeVersion: () => '2.1.296', home: () => home, kitProbe: () => realKitProbe({ PATH: '/usr/bin' }) };
  const ok = runChecks(p, probe).find((c) => c.status === 'ok' && c.text.startsWith('kit command found without the network'));
  assert.ok(ok, 'the ok line exists');
  assert.ok(ok.text.includes('.burhan/kit'), ok.text);
});

// QC finding 11: the init dry run lists every rule the .burhan/.gitignore gets.
test('the init dry run names all four rules of .burhan/.gitignore', () => {
  const p = tmpDir('burhan-gidry-');
  spawnSync('git', ['init', '-q'], { cwd: p });
  const o = capture(p);
  install({ mode: 'init', target: p, agents: ['claude'], apply: false, bootstrap: false }, o.io);
  assert.ok(o.o.out.includes('.burhan/.gitignore ← /local/, /work/, /discovery/, /kit/'), o.o.out);
});
