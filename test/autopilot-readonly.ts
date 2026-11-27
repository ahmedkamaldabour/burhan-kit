import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Every file of a project except the repository's own `.git` folder, as `path\n<content>` blocks in order: two snapshots are equal only when nothing was written, changed or removed. */
export function snapshot(dir: string): string {
  const out: string[] = [];
  const visit = (rel: string): void => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(rel, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') visit(path); } else out.push(`${path}\n${readFileSync(join(dir, path), 'utf8')}`);
    }
  };
  visit('');
  return out.join('\n--\n');
}

/** What a mutating git command would change: every ref, the checked-out commit and the working-tree status. */
export function gitState(dir: string): string {
  const git = (...args: string[]): string => spawnSync('git', args, { cwd: dir, encoding: 'utf8' }).stdout;
  return [git('for-each-ref'), git('rev-parse', 'HEAD'), git('symbolic-ref', '-q', 'HEAD'), git('status', '--porcelain'), git('stash', 'list')].join('\n--\n');
}
