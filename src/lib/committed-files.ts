import { readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { PlannedFile } from './install.js';
import { kitDir, nodeHooksDir } from './kit.js';
import { PHASES, skillName } from '../hooks/core/skill-table.mjs';

function filesBelow(target: string, rel: string): string[] {
  const path = join(target, rel);
  let entries;
  try { entries = readdirSync(path, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    const child = `${rel.replace(/\/$/, '')}/${entry.name}`;
    return entry.isDirectory() ? filesBelow(target, child) : entry.isFile() ? [child] : [];
  });
}

/** Files burhan installs that belong in git, excluding per-user state, the private-work folders and the private copy of the kit (`.burhan/kit/`, git-ignored on purpose).
 *  With `planned` (the plan's files): every planned file that is not removed, with the kit folders expanded, plus the two files setup writes itself. Without it: what is on disk now, every agent file burhan installs
 *  (the reviewer, and the planner, builder and explorer when a model made them), every skill (the six process skills and verify) and the settings and bootstrap files. */
export function committedSetupFiles(target: string, planned?: readonly PlannedFile[]): string[] {
  const privateFile = (rel: string): boolean => /^\.burhan\/(local|work|discovery|kit)(\/|$)/.test(rel);
  if (planned) return [...new Set([...planned.flatMap((file) => {
    if (file.action === 'remove' || file.kind === 'state' || file.kind === 'rootignore' || privateFile(file.rel)) return [];
    if (!file.rel.endsWith('/')) return [file.rel];
    const kitRel = file.rel.replace(/^\.burhan\//, '').replace(/\/$/, '');
    if (kitRel === 'hooks/node') return filesBelow(nodeHooksDir(), '').map((rel) => `.burhan/hooks/node${rel}`);
    return file.rel.startsWith('.burhan/')
      ? filesBelow(kitDir(), kitRel).map((rel) => `.burhan/${rel}`)
      : filesBelow(target, file.rel);
  }), '.burhan/bindings.md', '.burhan/workflow.config'])];
  const files = filesBelow(target, '.burhan');
  for (const rel of ['.claude/settings.json', '.claude/commands/burhan/e2e.md', '.claude/commands/burhan/qc.md', '.claude/commands/burhan/onboard.md',
    ...['reviewer', 'planner', 'builder', 'explorer'].map((role) => `.claude/agents/burhan-${role}.md`),
    '.claude/skills/burhan-verify/SKILL.md', ...PHASES.map((p) => `.claude/skills/${skillName(p)}/SKILL.md`), '.codex/hooks.json', 'CLAUDE.md', 'AGENTS.md']) {
    try { if (statSync(join(target, rel)).isFile()) files.push(rel); } catch { /* absent is fine */ }
  }
  return files.filter((rel) => !privateFile(rel));
}

/** Which of `paths` git ignores, asking once for all of them (`git check-ignore --no-index --stdin`: the rules only, whether or not a file is tracked). */
function ignoredAmong(target: string, paths: readonly string[]): Set<string> {
  if (paths.length === 0) return new Set();
  const r = spawnSync('git', ['-C', target, 'check-ignore', '--no-index', '-z', '--stdin'], { encoding: 'utf8', input: `${paths.join('\0')}\0`, maxBuffer: 64 * 1024 * 1024 });
  return new Set(r.status === 0 ? r.stdout.split('\0').filter((p) => p !== '') : []);
}

/** The exact negate lines for the files burhan installs that git currently ignores, ancestors first (git cannot re-include a file whose parent folder is excluded): `!/<ancestor>/`, `/<ancestor>/*`, then `!/<file>`.
 *  The one place these lines are computed: `doctor` names them, `init`, `upgrade` and `setup` write them into the root `.gitignore` between burhan's markers. Outside a git work tree there are none. */
export function ignoredCommittedSetupFiles(target: string, planned?: readonly PlannedFile[]): string[] {
  if (spawnSync('git', ['-C', target, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' }).status !== 0) return [];
  const files = [...new Set(committedSetupFiles(target, planned))];
  const ignoredFiles = ignoredAmong(target, files);
  const ancestors = new Set<string>();
  for (const rel of files) if (ignoredFiles.has(rel)) { const parts = rel.split('/'); for (let i = 1; i < parts.length; i++) ancestors.add(parts.slice(0, i).join('/')); }
  const ignoredFolders = ignoredAmong(target, [...ancestors]);
  const lines: string[] = [];
  const add = (line: string): void => { if (!lines.includes(line)) lines.push(line); };
  for (const rel of files) {
    if (!ignoredFiles.has(rel)) continue;
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      const ancestor = parts.slice(0, i).join('/');
      if (ignoredFolders.has(ancestor)) { add(`!/${ancestor}/`); add(`/${ancestor}/*`); }
    }
    add(`!/${rel}`);
  }
  return lines;
}
