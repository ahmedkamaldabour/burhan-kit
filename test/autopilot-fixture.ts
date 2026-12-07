import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { realRunner, type Runner, type RunResult } from '../src/lib/autopilot-git.js';
import { runCli } from '../src/main.js';
import { capture } from './helpers.js';
import { cli, itemDir, projectWithItem, read, setPlanStatus, write } from './item-fixture.js';

export const OWNER = 'dev-dabour';
/** The owner at a terminal: `autopilot start` runs only when stdin and stdout are a terminal (item 032, AC-03). */
export const AT_TERMINAL = { interactive: true } as const;

/** Runs git in `dir` and returns what it printed; throws with its error output when it fails. */
export function git(dir: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** Item `foo` (made by `burhan item new`, filled so it can be approved) in a git repository on branch main with one commit; the private folder `.burhan/local/` is ignored, as in a real project. */
export async function gitProject(): Promise<string> {
  const dir = await projectWithItem();
  git(dir, 'init', '-q', '-b', 'main');
  write(join(dir, '.gitignore'), '.burhan/local/\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  return dir;
}

/** A second item, `bar`, as `burhan item new` makes it (a Draft story and plan). */
export async function addItem(dir: string, slug = 'bar'): Promise<void> {
  const r = await cli(dir, ['item', 'new', slug, '--type', 'feature', '--scope', 'architectural']);
  if (r.code !== 0) throw new Error(`item new failed: ${r.err}`);
}

/** `burhan autopilot start` as the owner, over the stories given (default: foo); returns the run id. */
export async function startRun(dir: string, id = 'run-one', stories = 'foo', extra: string[] = []): Promise<string> {
  const r = await cli(dir, ['autopilot', 'start', '--by', OWNER, '--stories', stories, '--id', id, ...extra], AT_TERMINAL);
  if (r.code !== 0) throw new Error(`autopilot start failed: ${r.err}`);
  return id;
}

export const runDirOf = (dir: string, id = 'run-one'): string => join(dir, '.burhan', 'local', 'autopilot', id);
export const runFile = (dir: string, id = 'run-one'): string => join(runDirOf(dir, id), 'run.json');

/** The run record changed by `change` and written back, the way a test makes a deadline pass or a limit be reached. */
export function editRun(dir: string, id: string, change: (run: Record<string, any>) => void): void {
  const run = JSON.parse(read(runFile(dir, id))) as Record<string, any>;
  change(run);
  write(runFile(dir, id), `${JSON.stringify(run, null, 2)}\n`);
}

/** Item `foo` made to read as QC PASS: its plan Completed and a QC report that passed and was accepted. */
export function passQc(dir: string): void {
  setPlanStatus(dir, 'Completed');
  write(join(itemDir(dir), 'reviews', 'foo-qc.md'), '# QC\n- **Verdict:** PASS\n- **Accepted by:** dev-dabour · 2026-11-24\n');
}

export interface Call { cmd: string; args: string[] }
/** The git subcommands that only read the repository: a recorder lets these reach git. */
const READ_ONLY_GIT = ['symbolic-ref', 'rev-parse', 'cat-file', 'merge-base', 'status'];
/** A runner that records every call and answers the ones `fake` answers. A read-only git call goes to the real program; any other call the test did not fake (a gh call, a git push, a merge) is refused with an error that names it, before any process starts, so no push and no pull request is ever real. */
export function recorder(fake: (cmd: string, args: string[]) => RunResult | undefined): { run: Runner; calls: Call[] } {
  const calls: Call[] = [];
  return { calls, run: (cmd, args, cwd) => {
    calls.push({ cmd, args });
    const faked = fake(cmd, args);
    if (faked !== undefined) return faked;
    if (cmd === 'git' && READ_ONLY_GIT.includes(args[0] ?? '')) return realRunner(cmd, args, cwd);
    throw new Error(`recorder: the test did not fake "${cmd} ${args.join(' ')}"; a push, a pull request and any other command must be faked, so no real program runs`);
  } };
}
export const answer = (stdout = '', status = 0, stderr = ''): RunResult => ({ status, stdout, stderr, missing: false });
export const notInstalled: RunResult = { status: null, stdout: '', stderr: '', missing: true };

/** `burhan <args>` with `runner` standing for git and gh in the commands that push and open a pull request. */
export async function cliWith(dir: string, args: string[], runner: Runner): Promise<{ code: number; out: string; err: string }> {
  const c = capture(dir);
  const code = await runCli(args, c.io, undefined, { unnumberedItems: true, runner });
  return { code, ...c.o };
}

/** A real commit the run made: a new file committed on the current branch (the run branch, after `start`); returns its short id, for `done --commit`. The base commit is not used, since a done commit must come after the run's base (review 6). */
let commits = 0;
export const realCommit = (dir: string): string => {
  commits += 1;
  write(join(dir, `story-${commits}.txt`), `commit ${commits}\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', `story ${commits}`);
  return git(dir, 'rev-parse', '--short', 'HEAD');
};

/** A run with something to ship: foo made QC PASS, a real commit on the run branch (which also commits the files the QC made), and `done` recorded with it. The working tree is clean after it. */
export async function shippableRun(dir: string, id = 'run-one'): Promise<void> {
  passQc(dir);
  const sha = realCommit(dir);
  const r = await cli(dir, ['autopilot', 'done', id, 'foo', '--commit', sha]);
  if (r.code !== 0) throw new Error(`autopilot done failed: ${r.err}`);
}
