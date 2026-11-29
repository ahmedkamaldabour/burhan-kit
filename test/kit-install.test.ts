import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

/** The launcher file a package manager leaves in `.bin`: Windows has a `.cmd` twin, no extensionless file. */
const BIN = process.platform === 'win32' ? 'burhan.cmd' : 'burhan';
import { kitFound, realKitProbe } from '../src/hooks/core/kit-command.mjs';
import { runChecks } from '../src/lib/doctor.js';
import { readVersion } from '../src/lib/kit.js';
import { spawnRunner } from '../src/lib/kit-install.js';
import { runAnswers } from '../src/lib/setup/agent.js';
import { scriptedPrompter } from '../src/lib/setup/prompter.js';
import { runWizard } from '../src/lib/setup/wizard.js';
import { runCli } from '../src/main.js';
import { packageRoot } from '../src/lib/kit.js';
import { capture, posixOnly, tmpDir } from './helpers.js';
import { fakeKit } from './kit-runner.js';

// AC-15 to AC-20 and AC-24 to AC-26: init and setup install the kit once, before any burhan file is written, through an injected runner; uninstall and upgrade keep the private copy right.
const V = readVersion();
const home = tmpDir('burhan-kitinst-home-');
function project(o: { packageJson?: boolean | string; files?: Record<string, string>; git?: boolean } = {}): string {
  const p = tmpDir('burhan-kitinst-');
  if (o.git !== false) spawnSync('git', ['init', '-q'], { cwd: p });
  if (o.packageJson !== undefined && o.packageJson !== false) writeFileSync(join(p, 'package.json'), o.packageJson === true ? '{"name":"x"}\n' : o.packageJson);
  for (const [name, text] of Object.entries(o.files ?? {})) writeFileSync(join(p, name), text);
  return p;
}
const tree = (dir: string): string[] => {
  const out: string[] = [];
  const visit = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.name === '.git') continue; const p = join(d, e.name); if (e.isDirectory()) visit(p); else out.push(relative(dir, p)); } };
  visit(dir);
  return out.sort();
};
const init = async (p: string, kit: ReturnType<typeof fakeKit>, ...flags: string[]): Promise<{ code: number; out: string; err: string }> => {
  const c = capture(p);
  const code = await runCli(['init', p, '--agents', 'claude', ...flags], c.io, undefined, { kitInstall: kit.seam });
  return { code, ...c.o };
};
const answersFile = (): string => { const f = join(tmpDir('burhan-kitinst-answers-'), 'answers.json'); writeFileSync(f, JSON.stringify({ agents: 'claude', mode: 'step', docs: 'private' })); return f; };

test('AC-15 a project with a package.json: init without --apply lists the exact command and runs nothing', async () => {
  const p = project({ packageJson: true });
  const kit = fakeKit();
  const r = await init(p, kit);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(`kit → npm i -D burhan-kit@${V} — installs burhan-kit@${V} as a devDependency of this project`), r.out);
  assert.equal(kit.calls.length, 0, 'nothing was run');
  assert.deepEqual(tree(p), ['package.json'], 'nothing was written');
});

test('AC-15 init --apply runs the command once in the project, before any burhan file is written; node_modules/.bin/burhan exists afterwards', async () => {
  const p = project({ packageJson: true });
  const kit = fakeKit();
  const r = await init(p, kit, '--apply');
  assert.equal(r.code, 0, r.err);
  assert.equal(kit.calls.length, 1);
  assert.deepEqual(kit.calls[0], { file: 'npm', args: ['i', '-D', `burhan-kit@${V}`], cwd: realpath(p) });
  assert.deepEqual(kit.burhanThere, [false], 'no burhan file existed when the install started');
  assert.ok(r.out.indexOf('kit → npm i -D') < r.out.indexOf('kit files → .burhan/'), 'the install is the first step');
  assert.ok(existsSync(join(p, 'node_modules/.bin/' + BIN)));
  assert.ok(existsSync(join(p, '.burhan/WORKFLOW.md')));
});
const realpath = (p: string): string => realpathSync(p);

test('AC-15 the package manager is the packageManager field, else the one lockfile there, else npm', async () => {
  const cases: Array<[string, Parameters<typeof project>[0], string]> = [
    ['npm lockfile', { packageJson: true, files: { 'package-lock.json': '{}' } }, `npm i -D burhan-kit@${V}`],
    ['pnpm lockfile', { packageJson: true, files: { 'pnpm-lock.yaml': '' } }, `pnpm add -D burhan-kit@${V}`],
    ['yarn lockfile', { packageJson: true, files: { 'yarn.lock': '' } }, `yarn add -D burhan-kit@${V}`],
    ['bun lockfile', { packageJson: true, files: { 'bun.lock': '' } }, `bun add -d burhan-kit@${V}`],
    ['bun binary lockfile', { packageJson: true, files: { 'bun.lockb': '' } }, `bun add -d burhan-kit@${V}`],
    ['packageManager field over a lockfile', { packageJson: '{"packageManager":"pnpm@9.1.0"}\n', files: { 'yarn.lock': '' } }, `pnpm add -D burhan-kit@${V}`],
    ['two lockfiles', { packageJson: true, files: { 'yarn.lock': '', 'pnpm-lock.yaml': '' } }, `npm i -D burhan-kit@${V}`],
    ['no lockfile', { packageJson: true }, `npm i -D burhan-kit@${V}`],
    ['an unknown packageManager', { packageJson: '{"packageManager":"deno@1.0.0"}\n', files: { 'yarn.lock': '' } }, `yarn add -D burhan-kit@${V}`],
    ['an unreadable package.json', { packageJson: '{ not json', files: { 'pnpm-lock.yaml': '' } }, `pnpm add -D burhan-kit@${V}`],
  ];
  for (const [name, o, command] of cases) {
    const kit = fakeKit();
    const r = await init(project(o), kit);
    assert.ok(r.out.includes(`kit → ${command} — `), `${name}: ${r.out}`);
  }
});

test('AC-15 the setup path does the same: setup --answers and the wizard list the step in the summary, and with --apply run it once before the config is written', async () => {
  const dry = project({ packageJson: true });
  const kitDry = fakeKit();
  const a = capture();
  assert.equal(runAnswers(dry, answersFile(), false, a.io, 'en', home, undefined, { kitInstall: kitDry.seam }), 0, a.o.err);
  assert.match(a.o.out, new RegExp(`First, burhan installs the kit in this project \\(once, needs the network; it changes package\\.json and the lockfile\\): npm i -D burhan-kit@${V.replaceAll('.', '\\.')}`));
  assert.equal(kitDry.calls.length, 0);

  const p = project({ packageJson: true });
  const kit = fakeKit();
  const b = capture();
  assert.equal(runAnswers(p, answersFile(), true, b.io, 'en', home, undefined, { kitInstall: kit.seam }), 0, b.o.err);
  assert.equal(kit.calls.length, 1);
  assert.deepEqual(kit.burhanThere, [false], 'before the config, the bindings and every other file');
  assert.doesNotMatch(b.o.out, /Before step 3/, 'it is installed, so there is no install block to print');

  const w = project({ packageJson: true });
  const wk = fakeKit();
  const c = capture(w);
  assert.equal(await runWizard(w, c.io, scriptedPrompter(['use', 'apply']), 'en', home, false, wk.seam.probe, wk.seam), 0, c.o.err);
  assert.equal(wk.calls.length, 1);
  assert.deepEqual(wk.burhanThere, [false]);
  assert.ok(existsSync(join(w, 'node_modules/.bin/' + BIN)) && existsSync(join(w, '.burhan/bindings.md')));
});

test('AC-16 no package.json: a private copy in .burhan/kit; the dry run lists the exact command and runs nothing, --apply runs it once before any burhan file', async () => {
  const dry = project();
  const k0 = fakeKit();
  const r0 = await init(dry, k0);
  assert.ok(r0.out.includes(`kit → npm i --prefix .burhan/kit burhan-kit@${V} — installs a private copy of the kit in .burhan/kit/`), r0.out);
  assert.equal(k0.calls.length, 0);
  assert.deepEqual(tree(dry), []);

  const p = project();
  const kit = fakeKit();
  const r = await init(p, kit, '--apply');
  assert.equal(r.code, 0, r.err);
  assert.equal(kit.calls.length, 1);
  assert.deepEqual(kit.calls[0]!.args, ['i', '--prefix', '.burhan/kit', `burhan-kit@${V}`]);
  assert.ok(!kit.calls[0]!.args.some((x) => x === '-g' || x === '--global') && kit.calls[0]!.file === 'npm', 'nothing machine-wide, no sudo');
  assert.deepEqual(kit.burhanThere, [false]);
  assert.ok(existsSync(join(p, '.burhan/kit/node_modules/.bin/' + BIN)));
  assert.ok(!existsSync(join(p, 'package.json')) && !existsSync(join(p, 'node_modules')), 'nothing at the project root');
  assert.equal(kitFound(p, realKitProbe({ PATH: tmpDir('burhan-kitinst-plain-') })), true, 'found with a plain PATH, no network');
});

test('AC-17 a failed install (exit code, cannot start, ended by a signal), for both kinds of project, exits 2, says the command, the code and the end of the output, and writes no burhan file', async () => {
  const answers: Array<[string, Parameters<typeof fakeKit>[0], RegExp]> = [
    ['exit 1', { status: 1, output: 'npm ERR! code E404\nnpm ERR! 404 Not Found - GET https://registry.npmjs.org/burhan-kit\nnpm ERR! last line' }, /exited with 1; its output ended:[\s\S]*npm ERR! last line/],
    ['cannot start', { error: 'ENOENT' }, /could not start \(ENOENT\); it printed nothing/],
    ['a signal', { status: null }, /exited with no exit code \(ended by a signal\)/],
  ];
  for (const withPackageJson of [true, false]) {
    for (const [name, answer, expected] of answers) {
      const p = project({ packageJson: withPackageJson });
      const before = tree(p);
      const kit = fakeKit(answer);
      const r = await init(p, kit, '--apply');
      assert.equal(r.code, 2, `${name}: ${r.out}`);
      assert.ok(r.err.includes(withPackageJson ? `npm i -D burhan-kit@${V}` : `npm i --prefix .burhan/kit burhan-kit@${V}`), `${name}: the command is named: ${r.err}`);
      assert.match(r.err, expected);
      assert.match(r.err, /nothing of burhan was written/);
      assert.deepEqual(tree(p), before, `${name}: the project is as it was`);
      if (!withPackageJson) assert.ok(!existsSync(join(p, '.burhan')), `${name}: no empty .burhan or .burhan/kit folder is left`);
      assert.equal(kit.calls.length, 1);
    }
  }
  const s = project({ packageJson: true });
  const failing = fakeKit({ status: 1, output: 'no network' });
  assert.throws(() => runAnswers(s, answersFile(), true, capture().io, 'en', home, undefined, { kitInstall: failing.seam }), /the kit install failed: npm i -D .* exited with 1/);
  assert.deepEqual(tree(s), ['package.json'], 'setup wrote no config and no bindings either');
});

test('AC-17 a failed private install leaves a folder that was already there, and removes only the empty ones it made', async () => {
  const p = project({ packageJson: false });
  mkdirSync(join(p, '.burhan'));
  const r = await init(p, fakeKit({ status: 1, output: 'no network' }), '--apply');
  assert.equal(r.code, 2, r.err);
  assert.ok(existsSync(join(p, '.burhan')) && !existsSync(join(p, '.burhan', 'kit')), 'the person\'s .burhan stays, the kit folder the step made goes');
});

test('AC-18 a kit that is already found runs nothing and prints no install line; init --apply twice installs once', async () => {
  const have = project({ packageJson: true });
  mkdirSync(join(have, 'node_modules/.bin'), { recursive: true });
  writeFileSync(join(have, 'node_modules/.bin/' + BIN), '#!/bin/sh\n', { mode: 0o755 });
  const k1 = fakeKit();
  const r1 = await init(have, k1, '--apply');
  assert.equal(r1.code, 0, r1.err);
  assert.equal(k1.calls.length, 0);
  assert.ok(!r1.out.includes('kit →'), r1.out);

  const p = project({ packageJson: true });
  const kit = fakeKit();
  await init(p, kit, '--apply');
  const second = await init(p, kit, '--apply');
  assert.equal(second.code, 0, second.err);
  assert.equal(kit.calls.length, 1, 'the second run found the kit and installed nothing');
  assert.ok(!second.out.includes('kit →'));
});

test('AC-19 no test reaches a package manager: the default runner refuses inside a test, and no hook file starts one or imports the installer', () => {
  assert.throws(() => spawnRunner({ file: 'npm', args: ['--version'], cwd: tmpDir('burhan-kitinst-') }), /refusing to start a package manager from a test/);
  const hooks = join(packageRoot(), 'src', 'hooks');
  const files: string[] = [];
  const visit = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) visit(p); else if (/\.(mts|ts|mjs|js)$/.test(e.name)) files.push(p); } };
  visit(hooks);
  assert.ok(files.length > 10, 'the scan found the hook sources');
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    assert.ok(!/(from|import\()\s*['"][^'"]*kit-install/.test(text), `${f} imports the installer`);
    assert.ok(!/(spawn|spawnSync|exec|execSync|execFile|execFileSync)\(\s*['"`](npm|npx|pnpm|yarn|bun)['"`]/.test(text), `${f} starts a package manager`);
  }
  assert.match(readFileSync(join(packageRoot(), 'src', 'cli.ts'), 'utf8'), /kitInstall: realKitInstall\(\)/, 'only the CLI entry hands the real installer');
});

test('AC-20 the Kit command row names a command that runs the project\'s copy without the network, and doctor finds the kit with a plain PATH', { skip: posixOnly }, async () => {
  const plain = tmpDir('burhan-kitinst-plain-');
  const probe = realKitProbe({ PATH: plain });
  const doctor = (p: string): string[] => runChecks(p, { nodeVersion: () => '24.13.0', claudeVersion: () => '2.1.296', home: () => home, kitProbe: () => probe }).filter((c) => c.text.startsWith('kit command')).map((c) => c.status);

  const pkg = project({ packageJson: true });
  await init(pkg, fakeKit(), '--apply');
  assert.match(readFileSync(join(pkg, '.burhan/bindings.md'), 'utf8'), /\| \*\*Kit command\*\* \| `npx burhan-kit` \| — \|/);
  assert.deepEqual(doctor(pkg), ['ok']);

  const priv = project();
  await init(priv, fakeKit(), '--apply');
  const row = /\| \*\*Kit command\*\* \| `([^`]+)` \| — \|/.exec(readFileSync(join(priv, '.burhan/bindings.md'), 'utf8'));
  assert.equal(row?.[1], 'node .burhan/kit/node_modules/burhan-kit/dist/cli.js');
  assert.deepEqual(doctor(priv), ['ok']);
  const [file, ...args] = row![1]!.split(' ');
  const out = spawnSync(file!, args, { cwd: priv, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } });
  assert.equal(out.stdout.trim(), `kit-stub ${V}`, 'the command quoted from the bindings runs from the private copy');
});

const MANAGED = '/local/\n/work/\n/discovery/\n/kit/\n';
test('AC-26 .burhan/.gitignore names /kit/ after init --apply and after upgrade --apply of an install that predates it; git shows no file under .burhan/kit/', async () => {
  const p = project();
  await init(p, fakeKit(), '--apply');
  assert.equal(readFileSync(join(p, '.burhan/.gitignore'), 'utf8'), MANAGED);
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: p, encoding: 'utf8' }).stdout;
  assert.ok(existsSync(join(p, '.burhan/kit/node_modules/.bin/' + BIN)));
  assert.ok(!/\.burhan\/kit\//.test(status), status);
  assert.ok(!status.includes('.burhan/local/') && !status.includes('.burhan/work/'), status);

  const old = project();
  await init(old, fakeKit(), '--apply');
  writeFileSync(join(old, '.burhan/.gitignore'), '/local/\n/work/\n/discovery/\n');
  const up = capture(old);
  assert.equal(await runCli(['upgrade', old, '--apply'], up.io, undefined, { kitInstall: fakeKit().seam }), 0, up.o.err);
  assert.equal(readFileSync(join(old, '.burhan/.gitignore'), 'utf8'), MANAGED);
});

test('AC-25 upgrade --apply updates a private copy that is another version, once, with the same failure rule; a package.json project only gets the line', async () => {
  const p = project();
  const first = fakeKit();
  await init(p, first, '--apply');
  writeFileSync(join(p, '.burhan/kit/node_modules/burhan-kit/package.json'), JSON.stringify({ name: 'burhan-kit', version: '0.0.1' }));
  const kit = fakeKit();
  const c = capture(p);
  assert.equal(await runCli(['upgrade', p, '--apply'], c.io, undefined, { kitInstall: kit.seam }), 0, c.o.err);
  assert.equal(kit.calls.length, 1);
  assert.deepEqual(kit.calls[0]!.args, ['i', '--prefix', '.burhan/kit', `burhan-kit@${V}`]);
  assert.ok(c.o.out.includes(`updates the private copy in .burhan/kit/ from 0.0.1 to ${V}`), c.o.out);
  const again = fakeKit();
  const d = capture(p);
  assert.equal(await runCli(['upgrade', p, '--apply'], d.io, undefined, { kitInstall: again.seam }), 0, d.o.err);
  assert.equal(again.calls.length, 0, 'the copy is this version now: nothing to do');

  writeFileSync(join(p, '.burhan/kit/node_modules/burhan-kit/package.json'), JSON.stringify({ name: 'burhan-kit', version: '0.0.1' }));
  const failing = fakeKit({ status: 1, output: 'offline' });
  const e = capture(p);
  assert.equal(await runCli(['upgrade', p, '--apply'], e.io, undefined, { kitInstall: failing.seam }), 2);
  assert.match(e.o.err, /the kit install failed: npm i --prefix \.burhan\/kit .* exited with 1/);

  const pkg = project({ packageJson: true });
  await init(pkg, fakeKit(), '--apply');
  rmKit(pkg);
  const none = fakeKit();
  const f = capture(pkg);
  assert.equal(await runCli(['upgrade', pkg, '--apply'], f.io, undefined, { kitInstall: none.seam }), 0, f.o.err);
  assert.equal(none.calls.length, 0, 'upgrade never changes package.json');
  assert.ok(f.o.out.includes(`NOTE: the kit command is not installed in this project: run npm i -D burhan-kit@${V} once yourself`), f.o.out);
});
function rmAll(...paths: string[]): void { for (const x of paths) rmSync(x, { recursive: true, force: true }); } // not `rm -rf`: Windows has no rm
function rmKit(p: string): void { rmAll(join(p, 'node_modules')); }

test('AC-24 uninstall --apply removes .burhan/kit/ with the other kit folders and keeps the person\'s files; the dry run lists it; .burhan/.gitignore goes only when it is exactly the managed text', async () => {
  const p = project();
  await init(p, fakeKit(), '--apply');
  writeFileSync(join(p, 'mine.txt'), 'mine\n');
  const dry = capture(p);
  assert.equal(await runCli(['uninstall', p], dry.io), 0, dry.o.err);
  assert.ok(dry.o.out.includes('remove .burhan/kit'), dry.o.out);
  assert.ok(existsSync(join(p, '.burhan/kit/node_modules/.bin/' + BIN)), 'a dry run changes nothing');
  const run = capture(p);
  assert.equal(await runCli(['uninstall', p, '--apply'], run.io), 0, run.o.err);
  assert.ok(!existsSync(join(p, '.burhan/kit')), 'the private copy is gone');
  assert.equal(readFileSync(join(p, 'mine.txt'), 'utf8'), 'mine\n');

  const clean = project();
  await init(clean, fakeKit(), '--apply');
  rmAll(join(clean, '.burhan/work'), join(clean, '.burhan/local'), join(clean, '.burhan/workflow.config'), join(clean, '.burhan/bindings.md'));
  assert.equal(await runCli(['uninstall', clean, '--apply'], capture(clean).io), 0);
  assert.ok(!existsSync(join(clean, '.burhan/.gitignore')), 'exactly the managed text: removed');

  const mine = project();
  await init(mine, fakeKit(), '--apply');
  writeFileSync(join(mine, '.burhan/.gitignore'), `${MANAGED}/cache/\n`);
  rmAll(join(mine, '.burhan/work'), join(mine, '.burhan/local'));
  assert.equal(await runCli(['uninstall', mine, '--apply'], capture(mine).io), 0);
  assert.equal(readFileSync(join(mine, '.burhan/.gitignore'), 'utf8'), `${MANAGED}/cache/\n`, 'the person\'s line keeps the file');

  const old = project();
  await init(old, fakeKit(), '--apply');
  writeFileSync(join(old, '.burhan/.gitignore'), '/local/\n/work/\n/discovery/\n');
  rmAll(join(old, '.burhan/work'), join(old, '.burhan/local'), join(old, '.burhan/workflow.config'), join(old, '.burhan/bindings.md'));
  assert.equal(await runCli(['uninstall', old, '--apply'], capture(old).io), 0);
  assert.ok(!existsSync(join(old, '.burhan/.gitignore')), 'the text an older burhan wrote is the managed text too');
});

// ---- review finding 10: a private copy that is NEWER than this CLI is left as it is ----
import { compareVersions, planKitStep } from '../src/lib/kit-install.js';

test('compareVersions: numeric x.y.z, a prerelease is older than its release and compares by identifiers, unparsable is null', () => {
  assert.equal(compareVersions('0.11.0', '0.10.0'), 1);
  assert.equal(compareVersions('0.10.0', '0.10.0'), 0);
  assert.equal(compareVersions('0.9.9', '0.10.0'), -1, 'numeric, not text');
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(compareVersions('1.0.0-rc.2', '1.0.0-rc.1'), 1);
  assert.equal(compareVersions('1.0.0-rc.10', '1.0.0-rc.2'), 1, 'numeric identifiers compare as numbers');
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1, 'fewer identifiers is older');
  assert.equal(compareVersions('1.0.0-alpha.1', '1.0.0-1'), 1, 'a text identifier is newer than a numeric one');
  assert.equal(compareVersions('1.0.0+build5', '1.0.0'), 0, 'build metadata is ignored');
  assert.equal(compareVersions('latest', '1.0.0'), null);
  assert.equal(compareVersions('1.0.0', ''), null);
});

const setCopyVersion = (p: string, v: string): void => writeFileSync(join(p, '.burhan/kit/node_modules/burhan-kit/package.json'), JSON.stringify({ name: 'burhan-kit', version: v }));

test('finding 10 planKitStep: a newer private copy gets no install step and one line; older, a prerelease of this version and an unparsable one keep the update', async () => {
  const p = project();
  await init(p, fakeKit(), '--apply');
  const probe = realKitProbe({ PATH: '' });
  const plan = (v: string, cli: string = V) => { setCopyVersion(p, v); return planKitStep(p, cli, { seam: { probe, run: fakeKit().seam.run }, whenMissing: 'say' }); };
  const newer = plan('99.0.0');
  assert.equal(newer?.kind, 'say');
  assert.equal(newer?.run, null, 'nothing to run');
  assert.equal(newer?.say, `private copy 99.0.0 is newer than this CLI (${V}): left as it is`);
  assert.equal(plan('0.0.1')?.kind, 'update');
  assert.equal(plan('1.0.0-rc.1', '1.0.0')?.kind, 'update', 'a prerelease is older than its release');
  assert.equal(plan('1.0.0', '1.0.0-rc.1')?.kind, 'say', 'the release is newer than a prerelease CLI');
  assert.equal(plan('not-a-version')?.kind, 'update', 'unparsable: today\'s behaviour');
  assert.equal(plan(V), null);
});

test('finding 10 init --apply and upgrade --apply leave a newer private copy alone: no runner call, one line, the files stay', async () => {
  const p = project();
  await init(p, fakeKit(), '--apply');
  setCopyVersion(p, '99.0.0');
  const before = readFileSync(join(p, '.burhan/kit/node_modules/burhan-kit/package.json'), 'utf8');
  for (const cmd of ['init', 'upgrade'] as const) {
    const kit = fakeKit();
    const c = capture(p);
    const args = cmd === 'init' ? ['init', p, '--agents', 'claude', '--apply'] : ['upgrade', p, '--apply'];
    assert.equal(await runCli(args, c.io, undefined, { kitInstall: kit.seam }), 0, c.o.err);
    assert.equal(kit.calls.length, 0, `${cmd}: no install`);
    assert.ok(c.o.out.includes(`private copy 99.0.0 is newer than this CLI (${V}): left as it is`), `${cmd}: ${c.o.out}`);
    assert.ok(!c.o.out.includes('updates the private copy'), cmd);
    assert.equal(readFileSync(join(p, '.burhan/kit/node_modules/burhan-kit/package.json'), 'utf8'), before, `${cmd}: the copy is untouched`);
  }
});
