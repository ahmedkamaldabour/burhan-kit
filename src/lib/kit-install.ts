import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { kitFound, PRIVATE_CLI, PRIVATE_KIT, realKitProbe, type KitProbe } from '../hooks/core/kit-command.mjs';
import { BurhanError } from './errors.js';
import { launchFor } from './verify-run.js';

/** One program start: the file, its arguments and the folder it runs in. A test hands a runner that records it and starts nothing. */
export interface KitRun { file: string; args: string[]; cwd: string }
/** How a start ended: the exit code (null: the program did not start or was ended by a signal), its output, and `error` (a system code such as ENOENT) when it could not start. */
export interface KitRunResult { status: number | null; output: string; error?: string }
export type KitRunner = (run: KitRun) => KitRunResult;
/** What the install step reads and runs. The CLI entry hands the real ones; a test hands a probe over a fake file system and a runner that records. */
export interface KitSeam { probe: KitProbe; run: KitRunner }
/** `install`: a kit command that is not found is installed (init, setup). `say`: it is only named (upgrade). */
export interface KitOption { seam: KitSeam; whenMissing: 'install' | 'say' }

/** A step the install plan shows and, with --apply, runs before any burhan file is written. `run` is null for a step that only says what to do. */
export interface KitStep { kind: 'package' | 'private' | 'update' | 'say'; command: string; say: string; run: (() => void) | null }

const TEN_MINUTES = 10 * 60 * 1000;
/** The runner the CLI uses: starts the package manager without a shell and keeps its output. A test must never get here (WORKFLOW §7: no test reaches the network), so inside a test run it refuses. */
export const spawnRunner: KitRunner = (r) => {
  if (process.env.NODE_TEST_CONTEXT !== undefined) throw new Error('refusing to start a package manager from a test: inject a runner');
  const launch = launchFor([r.file, ...r.args], { platform: process.platform, env: process.env, cwd: r.cwd });
  const p = spawnSync(launch.file, launch.args, { cwd: r.cwd, encoding: 'utf8', shell: false, windowsVerbatimArguments: launch.verbatim, timeout: TEN_MINUTES, maxBuffer: 20 * 1024 * 1024 });
  if (p.error !== undefined) return { status: null, output: '', error: (p.error as NodeJS.ErrnoException).code ?? p.error.message };
  return { status: p.status, output: `${p.stdout ?? ''}${p.stderr ?? ''}` };
};
/** The seam the CLI entry (`src/cli.ts`) hands to `runCli`. */
export const realKitInstall = (): KitSeam => ({ probe: realKitProbe(), run: spawnRunner });

export type Manager = 'npm' | 'pnpm' | 'yarn' | 'bun';
const MANAGERS: readonly Manager[] = ['npm', 'pnpm', 'yarn', 'bun'];
const LOCKFILES: ReadonlyArray<[string, Manager]> = [['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun']];

/** The package manager of a project that has a `package.json`: the name in its `packageManager` field when it is one of the four, else the one whose lockfile is there when exactly one kind is, else npm. */
export function managerOf(target: string): Manager {
  try {
    const field = (JSON.parse(readFileSync(join(target, 'package.json'), 'utf8')) as { packageManager?: unknown }).packageManager;
    const name = typeof field === 'string' ? field.split('@')[0] : undefined;
    const named = MANAGERS.find((m) => m === name);
    if (named !== undefined) return named;
  } catch { /* an unreadable package.json: the lockfile decides */ }
  const kinds = new Set(LOCKFILES.filter(([file]) => existsSync(join(target, file))).map(([, m]) => m));
  return kinds.size === 1 ? [...kinds][0]! : 'npm';
}

const ADD_DEV: Record<Manager, string[]> = { npm: ['i', '-D'], pnpm: ['add', '-D'], yarn: ['add', '-D'], bun: ['add', '-d'] };
const RELEASE = /^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/;

/** The version of the private copy, or null when there is none. */
export function privateVersion(target: string): string | null {
  try {
    const v = (JSON.parse(readFileSync(join(target, ...PRIVATE_KIT.split('/'), 'node_modules', 'burhan-kit', 'package.json'), 'utf8')) as { version?: unknown }).version;
    return typeof v === 'string' ? v : null;
  } catch { return null; }
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
/** 1 when `a` is newer than `b`, -1 when older, 0 when equal (semver: the numbers compare as numbers, a prerelease is older than its release and compares identifier by identifier, build metadata is ignored);
 *  null when either is not a version of that shape. */
export function compareVersions(a: string, b: string): 1 | 0 | -1 | null {
  const x = SEMVER.exec(a), y = SEMVER.exec(b);
  if (x === null || y === null) return null;
  for (let i = 1; i <= 3; i++) { const d = Number(x[i]) - Number(y[i]); if (d !== 0) return d > 0 ? 1 : -1; }
  if (x[4] === undefined || y[4] === undefined) return x[4] === y[4] ? 0 : x[4] === undefined ? 1 : -1;
  const pa = x[4].split('.'), pb = y[4].split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const u = pa[i], v = pb[i];
    if (u === undefined) return -1;
    if (v === undefined) return 1;
    if (u === v) continue;
    const nu = /^\d+$/.test(u), nv = /^\d+$/.test(v);
    if (nu && nv) return Number(u) > Number(v) ? 1 : -1;
    if (nu !== nv) return nu ? -1 : 1;
    return u > v ? 1 : -1;
  }
  return 0;
}

const tail = (output: string): string => {
  const lines = output.split('\n').map((l) => l.trimEnd()).filter((l) => l !== '');
  const end = lines.slice(-12).join('\n');
  return end === '' ? 'it printed nothing' : `its output ended:\n${end.length > 2000 ? `…${end.slice(-2000)}` : end}`;
};

/** What the install step is for this project, or null when there is nothing to do. The kit command is not found (the finder of `src/hooks/core/kit-command.mts`): a project with a `package.json`
 *  gets the kit as a devDependency by its own package manager, any other project gets a private copy in `.burhan/kit/` (`npm i --prefix .burhan/kit`: nothing at the project root, nothing machine-wide).
 *  The kit command is found and the private copy is OLDER than this CLI: the copy is updated; a NEWER copy (after `npx burhan-kit@old`) is left as it is and one line says so. With `whenMissing: 'say'` a missing kit is only named. Nothing runs here: `run` does. */
export function planKitStep(target: string, version: string, o: KitOption): KitStep | null {
  const hasPackageJson = existsSync(join(target, 'package.json'));
  const old = privateVersion(target);
  const found = kitFound(target, o.seam.probe);
  if (found && (old === null || old === version)) return null;
  if (found && old !== null && compareVersions(old, version) === 1) return { kind: 'say', command: '', say: `private copy ${old} is newer than this CLI (${version}): left as it is`, run: null };
  if (!RELEASE.test(version)) throw new BurhanError(`the kit version "${version}" is not a release number, so burhan cannot install it: install burhan-kit yourself`);
  const spec = `burhan-kit@${version}`;
  const privateArgs = ['i', '--prefix', PRIVATE_KIT, spec];
  const manager = managerOf(target);
  const [file, args, kind]: [string, string[], KitStep['kind']] = found ? ['npm', privateArgs, 'update'] : hasPackageJson ? [manager, [...ADD_DEV[manager], spec], 'package'] : ['npm', privateArgs, 'private'];
  const command = `${file} ${args.join(' ')}`;
  if (!found && o.whenMissing === 'say') return { kind: 'say', command, say: `NOTE: the kit command is not installed in this project: run ${command} once yourself (upgrade does not change package.json or install anything; burhan init --apply runs it for you)`, run: null };
  const what = kind === 'package' ? `installs ${spec} as a devDependency of this project (runs once, needs the network, changes package.json and the lockfile)`
    : kind === 'private' ? `installs a private copy of the kit in ${PRIVATE_KIT}/ (runs once, needs the network; nothing outside this project, no package.json at its root)`
      : `updates the private copy in ${PRIVATE_KIT}/ from ${old} to ${version} (needs the network)`;
  return {
    kind, command, say: `kit → ${command} — ${what}`,
    run: () => {
      const madeBurhan = kind !== 'package' && !existsSync(join(target, '.burhan'));
      const madeKit = kind !== 'package' && !existsSync(join(target, ...PRIVATE_KIT.split('/')));
      const r = o.seam.run({ file, args, cwd: target });
      if (r.error === undefined && r.status === 0) return;
      // The failed install leaves the project as it was: remove the folders it created, only when they are empty.
      for (const [made, parts] of [[madeKit, PRIVATE_KIT.split('/')], [madeBurhan, ['.burhan']]] as const) {
        if (made) try { rmdirSync(join(target, ...parts)); } catch { /* not there, or not empty: leave it */ }
      }
      throw new BurhanError(`the kit install failed: ${command} ${r.error !== undefined ? `could not start (${r.error})` : `exited with ${r.status ?? 'no exit code (ended by a signal)'}`}; ${tail(r.output)}\nnothing of burhan was written: fix the cause (the network, a registry, a permission) and run this command again, or install burhan-kit yourself`);
    },
  };
}

/** The Kit command row of bindings.md for this project: the private copy's launcher when that is the project's kit (the step makes one, or one is there and the project has no `package.json`), else `npx burhan-kit`. */
export function kitRowFor(target: string, step: KitStep | null): string {
  const privateCopy = step?.kind === 'private' || step?.kind === 'update' || (!existsSync(join(target, 'package.json')) && existsSync(join(target, ...PRIVATE_CLI.split('/'))));
  return privateCopy ? `\`node ${PRIVATE_CLI}\`` : '`npx burhan-kit`';
}
