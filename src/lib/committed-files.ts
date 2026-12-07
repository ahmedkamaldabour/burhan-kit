import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, posix, resolve } from 'node:path';
import type { PlannedFile } from './install.js';
import { BurhanError } from './errors.js';
import { kitDir, nodeHooksDir } from './kit.js';
import { blockSpan, withBlockAs } from './root-gitignore.js';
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

/** The files under `.burhan/` that burhan installs: the kit files, the hooks, `.burhan/.gitignore`, `bindings.md` and `workflow.config`. Project memory (`PROJECT.md`, `context/`) and any other file there are the project's. */
const INSTALLED_IN_BURHAN = /^\.burhan\/(WORKFLOW\.md|SETUP\.md|VERSION|\.gitignore|bindings\.md|workflow\.config|(phases|templates|commands|skills|hooks\/node)\/.+)$/;

/** Files burhan installs that belong in git, excluding per-user state, the private-work folders and the private copy of the kit (`.burhan/kit/`, git-ignored on purpose).
 *  With `planned` (the plan's files): every planned file that is not removed, with the kit folders expanded as install lays them out, plus `.burhan/.gitignore` (install makes it when it is missing) and the two files setup writes itself. Without it: what is on disk now, every agent file burhan installs
 *  (the reviewer, and the planner, builder and explorer when a model made them), every skill (the six process skills and verify) and the settings and bootstrap files. The two forms list the same files for the same install. */
export function committedSetupFiles(target: string, planned?: readonly PlannedFile[]): string[] {
  const privateFile = (rel: string): boolean => /^\.burhan\/(local|work|discovery|kit)(\/|$)/.test(rel);
  if (planned) return [...new Set([...planned.flatMap((file) => {
    if (file.action === 'remove' || file.kind === 'state' || file.kind === 'rootignore' || privateFile(file.rel)) return [];
    if (!file.rel.endsWith('/')) return [file.rel];
    const kitRel = file.rel.replace(/^\.burhan\//, '').replace(/\/$/, '');
    if (kitRel === 'hooks/node') return filesBelow(nodeHooksDir(), '').map((rel) => `.burhan/hooks/node${rel}`);
    if (kitRel === 'skills') return filesBelow(kitDir(), 'skills/shared').map((rel) => `.burhan/skills${rel.slice('skills/shared'.length)}`);
    return file.rel.startsWith('.burhan/')
      ? filesBelow(kitDir(), kitRel).map((rel) => `.burhan/${rel}`)
      : filesBelow(target, file.rel);
  }), '.burhan/.gitignore', '.burhan/bindings.md', '.burhan/workflow.config'])];
  const files = filesBelow(target, '.burhan').filter((rel) => INSTALLED_IN_BURHAN.test(rel));
  for (const rel of ['.claude/settings.json', '.claude/commands/burhan/e2e.md', '.claude/commands/burhan/qc.md', '.claude/commands/burhan/onboard.md',
    ...['reviewer', 'planner', 'builder', 'explorer'].map((role) => `.claude/agents/burhan-${role}.md`),
    '.claude/skills/burhan-verify/SKILL.md', ...PHASES.map((p) => `.claude/skills/${skillName(p)}/SKILL.md`), '.codex/hooks.json', 'CLAUDE.md', 'AGENTS.md']) {
    try { if (statSync(join(target, rel)).isFile()) files.push(rel); } catch { /* absent is fine */ }
  }
  return files.filter((rel) => !privateFile(rel));
}

/** A rule of this machine only (`.git/info/exclude`, the global excludes file, a `core.excludesFile` set in `.git/config`) that hides files burhan installs: where it is, the rule, the first file it hides and how many. */
export interface PrivateRule { source: string; line: number; pattern: string; path: string; count: number }

/** A rule of the project's own `.gitignore` files, its file named from the project (`../.gitignore` is the repository's top one when the project is a subfolder). `from`: the project's folder seen from that
 *  file's folder, with a trailing slash ('' for a file in the project): what each path of the block needs in front to act from that file. */
export interface SharedRule extends PrivateRule { from: string }

/** What the project's own `.gitignore` files (the root one and those in folders, the files a team commits) say about the files burhan installs. */
export interface SharedIgnore {
  /** The lines burhan's block in the root `.gitignore` must hold, worked out with that block taken out; [] means no block. null: git could not answer (`problem` says why), and nothing may be written. */
  block: string[] | null;
  /** Installed files the shared rules still hide once the root `.gitignore` holds `block`: a rule of the person's after the block, or a `.gitignore` in a folder below, which the block cannot override. */
  stillIgnored: string[];
  /** The rules of this machine only that hide installed files once the root `.gitignore` holds `block`. Reported, never written anywhere. */
  privateRules: PrivateRule[];
  /** The shared rules that hide installed files when the root `.gitignore` holds no block: what the block overrides. */
  hidingRules: SharedRule[];
  /** The rules behind `stillIgnored`: a line of the person's after the block (in `.gitignore`), or a `.gitignore` in a folder below. */
  stillRules: SharedRule[];
  /** Why git could not answer, or null. */
  problem: string | null;
  /** No git work tree here (no `.git` in the folder or above it): burhan reads and writes nothing in `.gitignore`. */
  outsideGit: boolean;
  /** A `.gitignore` above the project hides the project's own folder or a folder above it: git reads no `.gitignore` under that folder, so no line inside the project can un-hide a file there and there is no block. null otherwise. */
  hiddenFolder: HiddenFolder | null;
}

/** The rule (its file named from the project) that hides the project's folder or a folder above it. `folder`: that folder as seen from the rule's file's folder; `project`: it is the project's own folder. */
export interface HiddenFolder { source: string; line: number; pattern: string; folder: string; project: boolean }

/** The first `max` paths, one per line, and how many more there are. */
export const listedFiles = (paths: readonly string[], max = 10): string => [...paths.slice(0, max), ...(paths.length > max ? [`… and ${paths.length - max} more`] : [])].join('\n');

/** One line per rule of this machine: where it is, the rule, the first installed file it hides and how many others. File names and rules only, so every language prints the same lines. */
export const privateRuleLines = (rules: readonly PrivateRule[]): string[] => rules.map((r) => `${r.source}:${r.line}: ${r.pattern} → ${r.path}${r.count > 1 ? ` (+${r.count - 1})` : ''}`);

/** What `doctor`, `init` and `upgrade` say about the rules of this machine: they are named, and the shared .gitignore is not changed for them. */
export const privateRulesText = (rules: readonly PrivateRule[]): string =>
  `on this machine only, git hides files burhan installs because of rules outside the project's .gitignore files. burhan does not change the shared .gitignore for them; to see the files here, change these lines of yours:\n${privateRuleLines(rules).join('\n')}`;

/** For a rule that names exactly the project's own folder (`/sub/`): the two lines that can take its place, so the folder's files stay hidden and git still reads the project's `.gitignore`; null otherwise. */
export const hiddenFolderFix = (h: HiddenFolder): [string, string] | null =>
  (h.project && h.pattern.replace(/\/$/, '') === `/${h.folder}` ? [`/${h.folder}/*`, `!/${h.folder}/.gitignore`] : null);

/** What `doctor`, `init` and `upgrade` say when a .gitignore above the project hides its folder: the rule, and that it is changed in its own file. */
export function hiddenFolderText(h: HiddenFolder): string {
  const fix = hiddenFolderFix(h);
  return `git ignores ${h.project ? "this project's whole folder" : `the folder ${h.folder}/ above this project`}, and git reads no .gitignore inside a folder it ignores, so no line in this project can un-hide a file burhan installs and burhan writes no block. `
    + `The fix is in the file that holds the rule: change that rule in ${h.source}${fix === null ? '' : ` (for example, replace ${h.pattern} with ${fix[0]} and ${fix[1]}: what is in the folder stays hidden, and git reads the project's .gitignore, where burhan's block goes)`}.`
    + `\n${h.source}:${h.line}: ${h.pattern}`;
}

/** When every rule that hides the files is in one `.gitignore` above the project: that file, and the block's first line as it would have to be written there (after the file's rule). null otherwise. */
export function aboveHint(rules: readonly SharedRule[], block: readonly string[]): { file: string; from: string; example: string; line: string } | null {
  const files = new Set(rules.map((r) => r.source));
  const first = rules[0];
  if (files.size !== 1 || first === undefined || first.from === '' || block.length === 0) return null;
  return { file: first.source, from: first.from, line: block[0]!, example: block[0]!.replace(/^(!?\/)/, `$1${first.from}`) };
}

interface Match { source: string; line: number; pattern: string }
const nothing = (): SharedIgnore => ({ block: [], stillIgnored: [], privateRules: [], hidingRules: [], stillRules: [], problem: null, outsideGit: true, hiddenFolder: null });
const failed = (problem: string): SharedIgnore => ({ block: null, stillIgnored: [], privateRules: [], hidingRules: [], stillRules: [], problem, outsideGit: false, hiddenFolder: null });
/** One entry per rule (its file and line): the first installed file it hides and how many; sorted by file, then line. */
function rulesOf<R extends PrivateRule>(entries: readonly R[]): R[] {
  const rules = new Map<string, R>();
  for (const e of entries) { const key = `${e.source}\0${e.line}`; const had = rules.get(key); if (had) had.count++; else rules.set(key, { ...e, count: 1 }); }
  return [...rules.values()].sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : a.line - b.line));
}
/** A `.gitignore` of the project that could not be read: git would warn and go on without it, so the answer would be wrong. */
const unreadable = (rel: string, e: unknown): SharedIgnore => failed(`${rel} could not be read: ${(e as NodeJS.ErrnoException).code ?? String(e)} (fix the file, then run the command again)`);
const hides = (m: Match | undefined): m is Match => m !== undefined && !m.pattern.startsWith('!');
/** A source from the scratch tree's copies of the project's `.gitignore` files (a relative path). Anything else (the absolute path of `info/exclude` or of an excludes file) is of this machine only. */
const isShared = (source: string): boolean => !isAbsolute(source) && !/^\.git\//.test(source) && /(^|\/)\.gitignore$/.test(source);
const isFile = (path: string, follow: boolean): boolean => { try { return (follow ? statSync(path) : lstatSync(path)).isFile(); } catch { return false; } };
/** Sorting puts a folder line before the lines for what is inside it, and `!/<dir>/` before `/<dir>/*`; code-unit order, so every machine sorts alike. */
const keyOf = (line: string): string => (line.endsWith('/*') ? `${line.slice(1, -1)}\u0001` : line.endsWith('/') ? `${line.slice(2)}\u0000` : line.slice(2));
const byKey = (a: string, b: string): number => { const ka = keyOf(a); const kb = keyOf(b); return ka < kb ? -1 : ka > kb ? 1 : 0; };

/** `git check-ignore -v` for `paths`: the rule that decided each path a rule matched, negations included. A string: git failed, and why. */
function checkIgnore(args: readonly string[], cwd: string, paths: readonly string[]): Map<string, Match> | string {
  const out = new Map<string, Match>();
  if (paths.length === 0) return out;
  const r = spawnSync('git', [...args, 'check-ignore', '--no-index', '-v', '-z', '--stdin'], { cwd, encoding: 'utf8', input: `${paths.join('\0')}\0`, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) return `git did not run (${r.error.message})`;
  if (r.status !== 0 && r.status !== 1) return `git check-ignore exited with ${r.status ?? r.signal}: ${(r.stderr ?? '').trim().split('\n')[0] ?? ''}`;
  const f = r.stdout.split('\0');
  for (let i = 0; i + 3 < f.length; i += 4) out.set(f[i + 3]!, { source: f[i]!, line: Number(f[i + 1]), pattern: f[i + 2]! });
  return out;
}

/** Whether `dir` or a folder above it, up to the filesystem root, holds a `.git` (a folder or a file): git failing there is a repository it could not read, not a folder outside git. */
function gitAbove(dir: string): boolean {
  for (let d = resolve(dir); ; d = dirname(d)) {
    try { lstatSync(join(d, '.git')); return true; } catch { /* none here */ }
    if (dirname(d) === d) return false;
  }
}

/** The folders above `rel`, nearest the top first. They are asked without a trailing slash and exist in the scratch tree: asked with one, `.claude/` matches the rule `.claude/*`. */
const foldersOf = (rel: string): string[] => { const parts = rel.split('/'); return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/')); };

/** The lines of burhan's block, from the project's shared rules only. git is asked through a throwaway empty repository (so the project's `.git/info/exclude` and `.git/config` are not read) with an empty
 *  `core.excludesFile` (so the global file is not read) and the project's `core.ignoreCase`; its work tree is a scratch folder that holds copies of the project's `.gitignore` files, the root one with the block
 *  set to each try. Round by round, for each installed file still hidden: the topmost hidden folder above it gets `!/<dir>/` and, outside `.burhan/`, `/<dir>/*` (the rest of that folder stays hidden, as the
 *  team's rule hid it); a file with no hidden folder gets `!/<file>`; a match in a `.gitignore` below the root one is left alone (the block cannot override it). It stops when nothing is hidden or nothing is added.
 *  A block that is needed also gets `!/.gitignore` when a `.gitignore` above the project hides the project's own one: git reads that file, so this line un-hides it and the block reaches the team. Tracked or not
 *  makes no difference (git ignores no tracked file, so there the line is harmless): the block depends on the shared rules only, and stays the same once the file is committed.
 *  Last, the rules of this machine are read through the project's own git dir and the global config, over the same scratch tree, and reported. Outside a git work tree there is nothing. */
export function sharedIgnore(target: string, planned?: readonly PlannedFile[]): SharedIgnore {
  const where = spawnSync('git', ['-C', target, 'rev-parse', '--show-toplevel', '--show-prefix', '--absolute-git-dir'], { encoding: 'utf8' });
  if (where.error) return failed(`git did not run (${where.error.message})`);
  if (where.status !== 0) return gitAbove(target) ? failed(`git could not read this repository: ${(where.stderr ?? '').trim().split('\n')[0] || `git rev-parse exited with ${where.status ?? where.signal}`}; fix git, then run the command again`) : nothing();
  const [top = '', prefix = '', projectGitDir = ''] = where.stdout.split('\n');
  const files = [...new Set(committedSetupFiles(target, planned))].sort();
  const rootPath = join(target, '.gitignore');
  let rootText: string | null = null;
  if (isFile(rootPath, true)) {
    let raw: Buffer;
    try { raw = readFileSync(rootPath); } catch (e) { return unreadable('.gitignore', e); }
    rootText = raw.toString('utf8');
    if (!Buffer.from(rootText, 'utf8').equals(raw)) return failed('.gitignore is not valid UTF-8 (fix the file, then run the command again)');
  }
  const ignoreCase = spawnSync('git', ['-C', target, 'config', '--type=bool', '--get', 'core.ignoreCase'], { encoding: 'utf8' }).stdout?.trim() === 'true';
  // git reads a relative core.excludesFile from the top of the work tree; the check of this machine's rules runs in the scratch tree, so it is given that file by its full path.
  const excludesFile = (spawnSync('git', ['-C', target, 'config', '--type=path', '--get', 'core.excludesFile'], { encoding: 'utf8' }).stdout ?? '').replace(/\r?\n$/, '');
  const excludesArgs = excludesFile !== '' && !isAbsolute(excludesFile) ? ['-c', `core.excludesFile=${top}/${excludesFile}`] : [];
  const scratch = mkdtempSync(join(tmpdir(), 'burhan-shared-ignore-'));
  try {
    const gitDir = join(scratch, 'git');
    const tree = join(scratch, 'tree');
    const made = spawnSync('git', ['init', '--bare', '-q', '--template=', gitDir], { encoding: 'utf8' });
    if (made.error || made.status !== 0) return failed(`git could not make a scratch repository: ${made.error?.message ?? (made.stderr ?? '').trim()}`);
    const args = [`--git-dir=${gitDir}`, `--work-tree=${tree}`, '-c', 'core.excludesFile=', '-c', `core.ignoreCase=${ignoreCase}`];
    const rootDir = prefix.replace(/\/$/, '');
    const inTop = (rel: string): string => `${prefix}${rel}`;
    /** A folder's `.gitignore`, named from the project as the other files are: one above the project (the repository's top one when the project is a subfolder) starts with `../`. */
    const fromProject = (dir: string): string => posix.join(posix.relative(`/${rootDir}`, `/${dir}`), '.gitignore');
    mkdirSync(join(tree, rootDir), { recursive: true });
    for (const dir of new Set(['', ...foldersOf(prefix), ...files.flatMap((rel) => foldersOf(inTop(rel)))])) {
      mkdirSync(join(tree, dir), { recursive: true });
      const from = join(top, dir, '.gitignore');
      if (dir !== rootDir && isFile(from, false)) {
        let text: Buffer;
        try { text = readFileSync(from); } catch (e) { return unreadable(fromProject(dir), e); }
        writeFileSync(join(tree, dir, '.gitignore'), text);
      }
    }
    // git reads no .gitignore under a folder it ignores: when one above the project hides the project's folder or a folder above it, no line inside the project can un-hide a file, so there is no block.
    const above = foldersOf(prefix);
    const folderHidden = checkIgnore(args, tree, above);
    if (typeof folderHidden === 'string') return failed(folderHidden);
    const topmost = above.find((f) => hides(folderHidden.get(f)));
    if (topmost !== undefined) {
      const m = folderHidden.get(topmost)!;
      const dir = m.source.slice(0, Math.max(0, m.source.lastIndexOf('/')));
      return { block: [], stillIgnored: [], privateRules: [], hidingRules: [], stillRules: [], problem: null, outsideGit: false,
        hiddenFolder: { source: fromProject(dir), line: m.line, pattern: m.pattern, folder: posix.relative(`/${dir}`, `/${topmost}`), project: topmost === rootDir } };
    }
    /** Where the block stands in the root .gitignore as it is now (0-based indexes of its marker lines), or null when it has none. */
    const span = rootText === null ? null : blockSpan('.gitignore', rootText);
    /** A match of the scratch tree's copies, named from the project, with the project's folder as seen from that file. `blockLines`: how many lines the block took in the scratch root .gitignore (0 for the
     *  text without it), so a line after the block's place is named by its line in the file as it is now, as git names it there. */
    const shared = (path: string, m: Match, blockLines: number): SharedRule => {
      const dir = m.source.slice(0, Math.max(0, m.source.lastIndexOf('/')));
      const from = posix.relative(`/${dir}`, `/${rootDir}`);
      const line = span !== null && dir === rootDir && m.line > span.start + blockLines ? m.line - blockLines + span.end - span.start + 1 : m.line;
      return { source: fromProject(dir), line, pattern: m.pattern, path, count: 1, from: from === '' ? '' : `${from}/` };
    };
    const below = (source: string): boolean => { const dir = source.slice(0, Math.max(0, source.lastIndexOf('/'))); return rootDir === '' ? dir !== '' : dir.startsWith(`${rootDir}/`); };
    /** The installed files hidden once the root .gitignore is `text`, and what hid each one. */
    const hiddenWith = (text: string): { ignored: string[]; hidden: Map<string, Match> } | string => {
      writeFileSync(join(tree, rootDir, '.gitignore'), text);
      const hidden = checkIgnore(args, tree, files.map(inTop));
      return typeof hidden === 'string' ? hidden : { ignored: files.filter((rel) => hides(hidden.get(inTop(rel)))), hidden };
    };
    // The lines are tried with the block at the end of the file, where it overrides every line of the person's; a line of theirs after the block, where it stands now, is then named in stillIgnored.
    const without = rootText === null ? '' : withBlockAs('.gitignore', rootText, []) ?? rootText;
    let block: string[] = [];
    const hiding: SharedRule[] = [];
    for (;;) {
      const now = hiddenWith(withBlockAs('.gitignore', without, block) ?? without);
      if (typeof now === 'string') return failed(now);
      const { ignored, hidden } = now;
      const hiddenFolders = checkIgnore(args, tree, [...new Set(ignored.flatMap((rel) => foldersOf(inTop(rel))))]);
      if (typeof hiddenFolders === 'string') return failed(hiddenFolders);
      const next = new Set(block);
      for (const rel of ignored) {
        const folder = foldersOf(rel).find((f) => hides(hiddenFolders.get(inTop(f))));
        const m = folder === undefined ? hidden.get(inTop(rel)) : hiddenFolders.get(inTop(folder));
        if (m === undefined || below(m.source)) continue;
        if (block.length === 0) hiding.push(shared(rel, m, 0));
        if (folder === undefined) next.add(`!/${rel}`);
        else { next.add(`!/${folder}/`); if (!/^\.burhan(\/|$)/.test(folder)) next.add(`/${folder}/*`); }
      }
      if (ignored.length === 0 || next.size === block.length) {
        // A rule above can hide the project's own .gitignore while its folder stays visible: git reads the file but does not add it, so the block un-hides it as well. The index is not asked:
        // a tracked file would make the line go away, and the block would change once the file is committed (review finding 18).
        // A rule of the project's own file decides for itself (that file is then not shared anyway), so only a rule above counts.
        if (block.length > 0 && rootDir !== '') {
          const own = checkIgnore(args, tree, [inTop('.gitignore')]);
          if (typeof own === 'string') return failed(own);
          const m = own.get(inTop('.gitignore'));
          if (hides(m) && m.source !== inTop('.gitignore')) block = [...block, '!/.gitignore'].sort(byKey);
        }
        const placed = rootText === null ? now : hiddenWith(withBlockAs('.gitignore', rootText, block) ?? rootText);
        if (typeof placed === 'string') return failed(placed);
        // The rules of this machine, as they act once the root .gitignore is what this run writes: the project's own git dir (its info/exclude and config) and the global config, with the scratch tree.
        const mine = checkIgnore([`--git-dir=${projectGitDir}`, `--work-tree=${tree}`, '-c', `core.ignoreCase=${ignoreCase}`, ...excludesArgs], tree, files.map(inTop));
        if (typeof mine === 'string') return failed(mine);
        const privateRules = rulesOf(files.flatMap((rel): PrivateRule[] => {
          const m = mine.get(inTop(rel));
          if (!hides(m) || isShared(m.source)) return [];
          return [{ source: m.source.startsWith(`${top}/`) ? m.source.slice(top.length + 1) : m.source, line: m.line, pattern: m.pattern, path: rel, count: 1 }];
        }));
        // `placed` holds the block where the file has it now: rootText's block rewritten to `block` (gone when it is []); with no block in rootText nothing comes after it.
        const placedLines = block.length === 0 ? 0 : block.length + 2;
        const stillRules = rulesOf(placed.ignored.map((rel) => shared(rel, placed.hidden.get(inTop(rel))!, placedLines)));
        return { block, stillIgnored: placed.ignored, privateRules, hidingRules: rulesOf(hiding), stillRules, problem: null, outsideGit: false, hiddenFolder: null };
      }
      block = [...next].sort(byKey);
    }
  } catch (e) {
    if (e instanceof BurhanError) return failed(e.message);
    throw e;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
