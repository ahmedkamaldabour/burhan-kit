import { spawnSync } from 'node:child_process';
import { realRunner, type Runner } from '../src/lib/autopilot-git.js';
import { git } from './autopilot-fixture.js';
import { tmpDir } from './helpers.js';

export interface Seen { cmd: string; args: string[] }
/** The git subcommands that only read the repository (`--no-optional-locks` may come first). */
export const READ_ONLY_GIT = ['symbolic-ref', 'rev-parse', 'cat-file', 'merge-base', 'status', 'rev-list', 'log', 'show-ref', 'for-each-ref'];
/** A runner that lets a read-only git command reach git and records every call; any other call (a gh call, a git push, checkout, commit, merge, reset, fetch, a remote query) throws before a process starts, so a test that reaches one fails with its name. */
export function readOnlyRunner(): { run: Runner; calls: Seen[] } {
  const calls: Seen[] = [];
  return { calls, run: (cmd, args, cwd) => {
    calls.push({ cmd, args });
    const sub = args.filter((a) => a !== '--no-optional-locks')[0] ?? '';
    if (cmd === 'git' && READ_ONLY_GIT.includes(sub)) return realRunner(cmd, args, cwd);
    throw new Error(`a read-only command ran "${cmd} ${args.join(' ')}"`);
  } };
}

/** A bare repository in a temporary folder, made the project's `origin`: a push goes to a folder on this machine and no network is touched. Returns the bare repository's path. */
export function addRemote(dir: string): string {
  const bare = tmpDir('burhan-remote-');
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', bare], { encoding: 'utf8' });
  git(dir, 'remote', 'add', 'origin', bare);
  return bare;
}
