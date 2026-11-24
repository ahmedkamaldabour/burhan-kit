import { spawnSync } from 'node:child_process';

/** What a program printed and how it ended. `missing`: the program is not installed (there is no such command), as opposed to a program that ran and failed. */
export interface RunResult { status: number | null; stdout: string; stderr: string; missing: boolean }
/** Runs a program with its arguments in a folder, without a shell. Commands that talk to git or gh take one, so a test hands them a recorder and no real push or pull request happens. */
export type Runner = (cmd: string, args: string[], cwd: string) => RunResult;

export const realRunner: Runner = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', missing: r.error !== undefined && (r.error as NodeJS.ErrnoException).code === 'ENOENT' };
};

/** The branch git is on in `cwd`, or null (not a repository, no git, or a detached head). */
export function currentBranch(run: Runner, cwd: string): string | null {
  const r = run('git', ['symbolic-ref', '--short', '-q', 'HEAD'], cwd);
  return r.status === 0 && r.stdout.trim() !== '' ? r.stdout.trim() : null;
}

/** The text of a program's error output for a person to read: a credential in a URL (`https://user:token@host/…`) is replaced, so a failed push never prints one. */
export const scrub = (text: string): string => text.replace(/(\w+:\/\/)[^\s/@]+@/g, '$1***@');
