import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { committedSetupFiles, sharedIgnore } from '../src/lib/committed-files.js';
import { applyPlan, planInstall, type PlannedFile } from '../src/lib/install.js';
import { BLOCK_END, BLOCK_START, blockLinesOf, withBlockAs } from '../src/lib/root-gitignore.js';
import { notOnWindows, tmpDir } from './helpers.js';

// 030: burhan's block in the shared root .gitignore comes from the project's own .gitignore files only. A rule of one machine
// (.git/info/exclude, the global excludes file, core.excludesFile in .git/config) is reported and never used.
// Every git this file starts reads an empty global config and no system config, so the developer's own excludes file cannot change a result.
const isolated = join(tmpDir('burhan-shared-config-'), 'gitconfig');
writeFileSync(isolated, '');
process.env.GIT_CONFIG_GLOBAL = isolated;
process.env.GIT_CONFIG_NOSYSTEM = '1';

const OWNERS = '.claude/*\n!/.claude/commands/\n!/.claude/hooks/\n!/.claude/settings.json\n';
/** The owner's own three private lines, the ones that made this repository's block. */
const PRIVATE = '/.burhan/\n/.claude/\n/CLAUDE.md\n';
const fwd = (p: string): string => p.replaceAll('\\', '/');
const git = (p: string, ...args: string[]): { status: number | null; stdout: string } => spawnSync('git', ['-C', p, ...args], { encoding: 'utf8' });
function repo(gitignore: string | null): string {
  const p = tmpDir('burhan-shared-');
  assert.equal(git(p, 'init', '-q').status, 0, 'git init');
  if (gitignore !== null) writeFileSync(join(p, '.gitignore'), gitignore);
  return p;
}
const plannedOf = (p: string): PlannedFile[] => planInstall({ mode: 'init', target: p, agents: ['claude'], apply: false, bootstrap: true }).files;
const gi = (p: string): string => readFileSync(join(p, '.gitignore'), 'utf8');
/** Installs burhan in `p` and leaves the person's root .gitignore as it was, with the block sharedIgnore asks for (what init writes once it uses sharedIgnore). */
function install(p: string): string[] {
  const text = existsSync(join(p, '.gitignore')) ? gi(p) : null;
  applyPlan(planInstall({ mode: 'init', target: p, agents: ['claude'], apply: true, bootstrap: true }));
  if (text === null) return sharedIgnore(p).block!;
  writeFileSync(join(p, '.gitignore'), text);
  const block = sharedIgnore(p).block!;
  writeFileSync(join(p, '.gitignore'), withBlockAs('.gitignore', text, block) ?? text);
  return block;
}
const isIgnored = (p: string, rel: string): boolean => git(p, 'check-ignore', '--quiet', '--no-index', '--', rel).status === 0;
const addable = (p: string): string[] => git(p, 'add', '-A', '--dry-run').stdout.split('\n').filter((l) => l !== '').map((l) => l.replace(/^add '(.*)'$/, '$1'));
const put = (p: string, rel: string, text = 'x\n'): void => { mkdirSync(join(p, rel, '..'), { recursive: true }); writeFileSync(join(p, rel), text); };
/** Runs `body` with the environment changes, then puts the environment back. */
function withEnv(changes: Record<string, string>, body: () => void): void {
  const before = Object.fromEntries(Object.keys(changes).map((k) => [k, process.env[k]]));
  Object.assign(process.env, changes);
  try { body(); } finally { for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}

/** The places a rule of one machine lives: how the file is named in git's answer (a file inside the repository exactly, from its top; one outside it by the end of its path), and how it is set up with PRIVATE while the body runs. */
const MACHINE: Record<string, { source: string; setUp(p: string, body: () => void): void }> = {
  '.git/info/exclude': { source: '.git/info/exclude', setUp: (p, body) => { writeFileSync(join(p, '.git', 'info', 'exclude'), PRIVATE); body(); } },
  'core.excludesFile in the global config': { source: '/global-ignore', setUp: (_p, body) => {
    const d = tmpDir('burhan-shared-global-');
    writeFileSync(join(d, 'global-ignore'), PRIVATE);
    writeFileSync(join(d, 'gitconfig'), `[core]\n\texcludesFile = ${fwd(join(d, 'global-ignore'))}\n`);
    withEnv({ GIT_CONFIG_GLOBAL: join(d, 'gitconfig') }, body);
  } },
  'the default global file ($XDG_CONFIG_HOME/git/ignore)': { source: '/git/ignore', setUp: (_p, body) => {
    const d = tmpDir('burhan-shared-xdg-');
    mkdirSync(join(d, 'git'));
    writeFileSync(join(d, 'git', 'ignore'), PRIVATE);
    withEnv({ XDG_CONFIG_HOME: d }, body);
  } },
  'core.excludesFile in .git/config': { source: '/repo-ignore', setUp: (p, body) => {
    const f = join(tmpDir('burhan-shared-local-'), 'repo-ignore');
    writeFileSync(f, PRIVATE);
    assert.equal(git(p, 'config', 'core.excludesFile', fwd(f)).status, 0);
    body();
  } },
  'a relative core.excludesFile in .git/config (git reads it from the top of the work tree)': { source: 'my-private-ignore', setUp: (p, body) => {
    writeFileSync(join(p, 'my-private-ignore'), PRIVATE);
    assert.equal(git(p, 'config', 'core.excludesFile', 'my-private-ignore').status, 0);
    body();
  } },
};

test('AC-01 AC-02 a rule of one machine only gives no block, and is named with its file, line and rule', () => {
  for (const [where, m] of Object.entries(MACHINE)) {
    const p = repo('node_modules/\n');
    m.setUp(p, () => {
      const r = sharedIgnore(p, plannedOf(p));
      assert.equal(r.problem, null, where);
      assert.deepEqual(r.block, [], `${where}: no block`);
      assert.deepEqual(r.stillIgnored, [], where);
      assert.deepEqual(r.privateRules.map((x) => [x.line, x.pattern]), [[1, '/.burhan/'], [2, '/.claude/'], [3, '/CLAUDE.md']], `${where}: each rule, by line`);
      for (const x of r.privateRules) assert.ok(m.source.startsWith('/') ? fwd(x.source).endsWith(m.source) : x.source === m.source, `${where}: the file is named, ${x.source}`);
      assert.equal(r.privateRules[0]!.path, '.burhan/.gitignore', 'the first installed file it hides, in code-unit order');
      assert.ok(r.privateRules[0]!.count > 50, 'and how many');
    });
  }
});

test('AC-03 the same committed files give the same block on a machine with rules of its own and on one without', () => {
  for (const shared of [OWNERS, `${OWNERS}/.codex\n`, 'node_modules/\n', '/.burhan/\n']) {
    const plain = repo(shared);
    const expected = sharedIgnore(plain, plannedOf(plain)).block;
    for (const [where, m] of Object.entries(MACHINE)) {
      const p = repo(shared);
      m.setUp(p, () => assert.deepEqual(sharedIgnore(p, plannedOf(p)).block, expected, `${JSON.stringify(shared)} with ${where}`));
    }
  }
});

test('AC-04 a shared rule that hides .burhan/ gives the one line !/.burhan/, even before .burhan/ exists, and then git adds every installed file and the project memory, and nothing private', () => {
  for (const rule of ['/.burhan/', '.burhan', '.burhan/']) {
    const p = repo(`node_modules/\n${rule}\n`);
    assert.ok(!existsSync(join(p, '.burhan')), 'a fresh project');
    assert.deepEqual(sharedIgnore(p, plannedOf(p)).block, ['!/.burhan/'], rule);
    assert.deepEqual(install(p), ['!/.burhan/'], `${rule}: the same from the disk`);
    for (const rel of ['.burhan/PROJECT.md', '.burhan/context/data.md', '.burhan/local/PROGRESS.md', '.burhan/work/a/a-story.md', '.burhan/discovery/d.md', '.burhan/kit/package.json']) put(p, rel);
    const added = addable(p);
    for (const rel of committedSetupFiles(p)) assert.ok(added.includes(rel), `${rule}: ${rel} can be committed`);
    for (const rel of ['.burhan/PROJECT.md', '.burhan/context/data.md']) assert.ok(added.includes(rel), `${rule}: ${rel} can be committed`);
    assert.deepEqual(added.filter((rel) => /^\.burhan\/(local|work|discovery|kit)\//.test(rel)), [], `${rule}: nothing private`);
  }
});

test('AC-05 inside .burhan/ every line of the block un-hides, and a file the team names itself keeps the team\'s rule', () => {
  for (const shared of ['/.burhan/\n', '/.burhan/*\n', '*.md\n', '/.burhan/phases/\n', `${OWNERS}/.burhan/\n`]) {
    const p = repo(shared);
    const block = sharedIgnore(p, plannedOf(p)).block!;
    assert.ok(block.length > 0, JSON.stringify(shared));
    const inside = block.filter((l) => /^!?\/\.burhan\//.test(l));
    assert.ok(inside.length > 0 && inside.every((l) => l.startsWith('!')), `${JSON.stringify(shared)}: ${inside.join(' ')}`);
  }
  const p = repo('/.burhan/\n/.burhan/PROJECT.md\n');
  assert.deepEqual(install(p), ['!/.burhan/']);
  put(p, '.burhan/PROJECT.md');
  assert.equal(isIgnored(p, '.burhan/PROJECT.md'), true, 'the team\'s own line still hides it');
  assert.equal(isIgnored(p, '.burhan/WORKFLOW.md'), false);
});

test('AC-06 outside .burhan/ the block hides the rest of a folder again, exactly as the team\'s rule hid it', () => {
  const p = repo(OWNERS);
  const block = install(p);
  assert.deepEqual(block, [
    '!/.claude/agents/', '/.claude/agents/*', '!/.claude/agents/burhan-reviewer.md',
    '!/.claude/skills/', '/.claude/skills/*',
    ...['build', 'debug', 'done', 'plan', 'review', 'story'].flatMap((s) => [`!/.claude/skills/burhan-${s}/`, `/.claude/skills/burhan-${s}/*`, `!/.claude/skills/burhan-${s}/SKILL.md`]),
  ], 'folders before what is in them, in one order on every machine');
  for (const rel of ['.claude/skills/mine/SKILL.md', '.claude/agents/mine.md', '.claude/settings.local.json', '.claude/skills/burhan-story/notes.md']) {
    put(p, rel);
    assert.equal(isIgnored(p, rel), true, `${rel} stays hidden`);
  }
  for (const rel of committedSetupFiles(p)) assert.equal(isIgnored(p, rel), false, `${rel} is not hidden`);
});

test('AC-07 AC-08 the block is worked out with the block taken out: an old block from one machine, with /<dir>/* lines or in the broken fresh-init shape, changes nothing, and the plan and the disk agree', () => {
  const broken = repo(`/.burhan/\n${BLOCK_START}\n!/.burhan/WORKFLOW.md\n!/.burhan/phases/\n/.burhan/phases/*\n!/.burhan/\n/.burhan/*\n${BLOCK_END}\n`);
  assert.deepEqual(sharedIgnore(broken, plannedOf(broken)).block, ['!/.burhan/']);
  const fromOneMachine = repo(`node_modules/\n${BLOCK_START}\n!/.burhan/\n/.burhan/*\n!/.burhan/WORKFLOW.md\n!/.claude/\n/.claude/*\n!/.claude/settings.json\n!/CLAUDE.md\n${BLOCK_END}\n`);
  writeFileSync(join(fromOneMachine, '.git', 'info', 'exclude'), PRIVATE);
  const old = sharedIgnore(fromOneMachine, plannedOf(fromOneMachine));
  assert.deepEqual(old.block, []);
  assert.deepEqual(old.privateRules.map((x) => `${x.source}:${x.line}: ${x.pattern}`), ['.git/info/exclude:1: /.burhan/', '.git/info/exclude:2: /.claude/', '.git/info/exclude:3: /CLAUDE.md'], 'named as they act once the old block is gone, though the old block still hides them from git today');
  const p = repo(`${OWNERS}/.codex\n`);
  const planned = sharedIgnore(p, plannedOf(p)).block;
  install(p);
  assert.deepEqual(blockLinesOf('.gitignore', gi(p)), planned, 'written');
  assert.deepEqual(sharedIgnore(p).block, planned, 'from the disk, with the block in the file');
  assert.deepEqual(sharedIgnore(p, plannedOf(p)).block, planned, 'from the plan, with the block in the file');
  assert.deepEqual([...committedSetupFiles(p, plannedOf(p))].sort(), [...committedSetupFiles(p)].sort(), 'the planned and the on-disk lists are the same files');
});

test('a rule the block cannot override is named, and gets no line: one after the block, and a .gitignore in a folder below', () => {
  const p = repo(OWNERS);
  const block = install(p);
  writeFileSync(join(p, '.gitignore'), `${gi(p)}.claude/skills/\n`);
  const after = sharedIgnore(p);
  assert.deepEqual(after.block, block, 'the lines are the same');
  assert.ok(after.stillIgnored.includes('.claude/skills/burhan-story/SKILL.md'), after.stillIgnored.join(' '));
  assert.ok(!after.stillIgnored.includes('.claude/agents/burhan-reviewer.md'));
  const nested = repo('node_modules/\n');
  install(nested);
  writeFileSync(join(nested, '.claude', '.gitignore'), 'skills/\n');
  const r = sharedIgnore(nested);
  assert.deepEqual(r.block, [], 'no line for a rule the root file cannot override');
  assert.ok(r.stillIgnored.includes('.claude/skills/burhan-story/SKILL.md'));
  assert.deepEqual(r.stillRules.map((x) => [x.source, x.line, x.pattern, x.path]), [['.claude/.gitignore', 1, 'skills/', '.claude/skills/burhan-build/SKILL.md']], 'the rule is named, from the project');
  assert.equal(r.stillRules[0]!.count, r.stillIgnored.length);
  assert.deepEqual(r.hidingRules, [], 'no rule the block overrides');
  assert.deepEqual(after.stillRules.map((x) => [x.source, x.pattern]), [['.gitignore', '.claude/skills/']], 'a line after the block, in the root file');
  const at = gi(p).split('\n').indexOf('.claude/skills/') + 1;
  assert.deepEqual(after.hidingRules.map((x) => [x.source, x.line, x.pattern, x.from]), [['.gitignore', 1, '.claude/*', ''], ['.gitignore', at, '.claude/skills/', '']], 'the rules the block overrides, with their lines in the file as it is (the block counted)');
  assert.equal(after.outsideGit, false);
});

// 030 finding 11: a line after a block that will be rewritten is named by its line in the file as it is now, as git names it, not by its line once the block is rewritten.
test('a line of the person\'s after a block that will be rewritten is named by its line in the file as it is now', () => {
  const p = repo('node_modules/\n/.claude/agents/\n');
  install(p);
  writeFileSync(join(p, '.gitignore'), `${gi(p)}/.claude/commands/\n`);
  const at = gi(p).split('\n').indexOf('/.claude/commands/') + 1;
  const r = sharedIgnore(p);
  assert.notDeepEqual(r.block, blockLinesOf('.gitignore', gi(p)), 'the block will be rewritten');
  assert.deepEqual(r.stillRules.filter((x) => x.source === '.gitignore').map((x) => [x.line, x.pattern]), [[at, '/.claude/commands/']], JSON.stringify(r.stillRules));
  assert.match(git(p, 'check-ignore', '-v', '--no-index', '.claude/commands/burhan/qc.md').stdout, new RegExp(`^\\.gitignore:${at}:/\\.claude/commands/\\t`), 'the line git names');
});

// 030 finding 12: git reads no .gitignore under a folder it ignores, so when a .gitignore above the project hides the project's folder (or a folder above it), no line inside the project can un-hide a file: no block, and the rule is named.
test('a .gitignore above the project that hides the project\'s own folder, or a folder above it, gives no block and names its rule', () => {
  const top = repo('/sub/\n');
  const sub = join(top, 'sub');
  mkdirSync(sub);
  writeFileSync(join(sub, '.gitignore'), '');
  install(sub);
  const r = sharedIgnore(sub);
  assert.deepEqual([r.block, r.stillIgnored, r.hidingRules, r.stillRules, r.problem], [[], [], [], [], null]);
  assert.deepEqual(r.hiddenFolder, { source: '../.gitignore', line: 1, pattern: '/sub/', folder: 'sub', project: true });
  writeFileSync(join(sub, '.gitignore'), '!/.burhan/\n');
  assert.ok(isIgnored(top, 'sub/.burhan/WORKFLOW.md'), 'measured: a line in the project\'s .gitignore changes nothing');
  writeFileSync(join(top, '.gitignore'), '/sub/*\n!/sub/.gitignore\n');
  assert.deepEqual(sharedIgnore(sub).hiddenFolder, null, 'the folder itself is no longer hidden');
  const up = repo('/a/\n');
  const ab = join(up, 'a', 'b');
  mkdirSync(ab, { recursive: true });
  assert.deepEqual(sharedIgnore(ab).hiddenFolder, { source: '../../.gitignore', line: 1, pattern: '/a/', folder: 'a', project: false }, 'a folder above the project');
  writeFileSync(join(up, '.gitignore'), '/a/*\n');
  assert.deepEqual(sharedIgnore(ab).hiddenFolder, { source: '../../.gitignore', line: 1, pattern: '/a/*', folder: 'a/b', project: true }, 'the project\'s folder, by a rule for what is in the folder above');
  assert.equal(sharedIgnore(top).hiddenFolder, null, 'a project at the top of its repository');
});

// 030 deviation 19 (review finding 17, replaces deviation 18): a rule above the project can hide the project's own untracked .gitignore while the folder stays visible. git still reads that file, so one line of
// the block, !/.gitignore, un-hides it from inside the project; it is added only when a block is needed, sorted with the other lines. 030 deviation 20 (review finding 18): a tracked file gets it too.
test('a .gitignore above the project that hides the project\'s own untracked .gitignore: the block gets !/.gitignore, sorted with its other lines, and git adds the file', () => {
  const top = repo('/sub/*\n');
  const sub = join(top, 'sub');
  mkdirSync(sub);
  writeFileSync(join(sub, '.gitignore'), '');
  install(sub);
  const r = sharedIgnore(sub);
  assert.deepEqual([r.stillIgnored, r.stillRules, r.problem, r.hiddenFolder], [[], [], null, null]);
  const plain = r.block!.filter((l) => l !== '!/.gitignore');
  assert.equal(plain.at(-1), '!/CLAUDE.md', JSON.stringify(r.block));
  assert.deepEqual(r.block, [...plain.slice(0, -1), '!/.gitignore', '!/CLAUDE.md'], 'after the .claude lines, before CLAUDE.md, as the lines sort');
  assert.deepEqual(sharedIgnore(sub).block, r.block, 'a second check gives the same lines, with the block now in the file');
  const added = addable(top);
  for (const rel of ['.gitignore', ...committedSetupFiles(sub)]) assert.ok(added.includes(`sub/${rel}`), `git adds sub/${rel}: ${added.join(' ')}`);
  rmSync(join(sub, '.gitignore'));
  assert.deepEqual(sharedIgnore(sub).block, r.block, 'the same lines where the project\'s .gitignore would go');
  writeFileSync(join(sub, '.gitignore'), '');
  writeFileSync(join(top, '.gitignore'), '/sub/*\n!/sub/.gitignore\n');
  assert.deepEqual(sharedIgnore(sub).block, plain, 'un-hidden above: no line for it');
  writeFileSync(join(top, '.gitignore'), '/sub/*\n');
  assert.equal(git(top, 'add', '-f', 'sub/.gitignore').status, 0);
  assert.deepEqual(sharedIgnore(sub).block, r.block, 'a tracked .gitignore keeps the line: the block reads only the shared rules, never the index, so it stays the same once the file is committed');
  const only = repo('/sub/.gitignore\n');
  mkdirSync(join(only, 'sub'));
  writeFileSync(join(only, 'sub', '.gitignore'), '');
  install(join(only, 'sub'));
  assert.deepEqual(sharedIgnore(join(only, 'sub')).block, [], 'no installed file hidden, no block needed: no line either');
});

test('AC-11 when git cannot answer there is no block and the reason is said', () => {
  const p = repo(OWNERS);
  withEnv({ PATH: '' }, () => {
    const r = sharedIgnore(p);
    assert.equal(r.block, null);
    assert.match(r.problem ?? '', /^git did not run/);
  });
  const malformed = repo(`${OWNERS}${BLOCK_START}\n!/.claude/skills/\n`);
  const m = sharedIgnore(malformed);
  assert.equal(m.block, null);
  assert.match(m.problem ?? '', /burhan block that is not one start line followed by one end line/);
  const latin1 = repo(null);
  writeFileSync(join(latin1, '.gitignore'), Buffer.from([0x2f, 0xe9, 0x0a]));
  const l = sharedIgnore(latin1, plannedOf(latin1));
  assert.equal(l.block, null);
  assert.match(l.problem ?? '', /not valid UTF-8/);
  const outside = tmpDir('burhan-shared-nogit-');
  assert.deepEqual(sharedIgnore(outside), { block: [], stillIgnored: [], privateRules: [], hidingRules: [], stillRules: [], problem: null, outsideGit: true, hiddenFolder: null }, 'not a git work tree: nothing to keep');
});

test('AC-11 a repository git cannot read (a .git in the folder or a folder above it) gives no block and git\'s reason, writes nothing and leaves no scratch folder', () => {
  const broken = tmpDir('burhan-shared-broken-');
  writeFileSync(join(broken, '.git'), 'gitdir: /nonexistent/burhan-030-broken\n');
  writeFileSync(join(broken, '.gitignore'), OWNERS);
  mkdirSync(join(broken, 'sub'));
  for (const target of [broken, join(broken, 'sub')]) {
    const scratchHome = tmpDir('burhan-shared-tmp-');
    withEnv({ TMPDIR: scratchHome, TMP: scratchHome, TEMP: scratchHome }, () => {
      const r = sharedIgnore(target, plannedOf(target));
      assert.equal(r.block, null, target);
      assert.match(r.problem ?? '', /^git could not read this repository: .+; fix git, then run the command again$/, target);
      // git's wording differs between versions ("not a git repository" in 2.53, "gitfile does not point to a valid repository" in 2.56): ask the git on this machine.
      const own = spawnSync('git', ['-C', target, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stderr.split('\n')[0]!.trim();
      assert.ok(own !== '' && (r.problem ?? '').includes(own), `${target}: git's own first line (${own}) is in the reason: ${r.problem}`);
    });
    assert.deepEqual(readdirSync(scratchHome), [], `${target}: no scratch folder left`);
  }
  assert.equal(gi(broken), OWNERS, 'nothing written');
  assert.deepEqual(readdirSync(join(broken, 'sub')), [], 'nothing written in the subfolder');
});

test('AC-11 a git that is killed or prints nothing while it reads the repository still gives a reason: how it ended', { skip: notOnWindows('the fake git is a shell script') }, () => {
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  const bin = tmpDir('burhan-shared-fakegit-');
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do\n  if [ "$a" = rev-parse ]; then\n    if [ "$FAKE_GIT" = kill ]; then kill -9 $$; fi\n    exit 128\n  fi\ndone\nexec '${real}' "$@"\n`);
  chmodSync(join(bin, 'git'), 0o755);
  const p = repo(OWNERS);
  for (const [mode, how] of [['kill', 'SIGKILL'], ['silent', '128']] as const) {
    withEnv({ PATH: `${bin}:${process.env.PATH ?? ''}`, FAKE_GIT: mode }, () => {
      const r = sharedIgnore(p, plannedOf(p));
      assert.equal(r.block, null, mode);
      assert.equal(r.problem, `git could not read this repository: git rev-parse exited with ${how}; fix git, then run the command again`, mode);
    });
  }
});

/** The first folder from `dir` up to the filesystem root that holds a `.git`, or null. */
function gitAbove(dir: string): string | null {
  for (let d = dir; ; d = join(d, '..')) {
    if (existsSync(join(d, '.git'))) return d;
    if (join(d, '..') === d) return null;
  }
}
const tmpInRepo = gitAbove(tmpDir('burhan-shared-probe-'));

test('AC-11 a folder with no .git in it or in any folder above it is outside git: no block and no problem', { skip: tmpInRepo === null ? false : `the temp folder sits inside a repository (${tmpInRepo})` }, () => {
  const outside = tmpDir('burhan-shared-nogit-');
  mkdirSync(join(outside, 'a', 'b'), { recursive: true });
  for (const target of [outside, join(outside, 'a', 'b')]) {
    assert.deepEqual(sharedIgnore(target, plannedOf(target)), { block: [], stillIgnored: [], privateRules: [], hidingRules: [], stillRules: [], problem: null, outsideGit: true, hiddenFolder: null }, target);
  }
});

test('AC-11 a .gitignore that cannot be read, the root one or one in a folder, gives no block and names the file, and the scratch folder is still removed', { skip: notOnWindows('file modes differ on Windows') || (process.getuid?.() === 0 ? 'root ignores file modes' : false) }, () => {
  const root = repo(OWNERS);
  const nested = repo('node_modules/\n');
  install(nested);
  writeFileSync(join(nested, '.claude', '.gitignore'), 'skills/\n');
  // The project is a subfolder of a bigger repository: a file is named from the project, so the repository's top one is ../.gitignore, never the project's own .gitignore.
  const big = repo(OWNERS);
  const sub = join(big, 'sub');
  mkdirSync(join(sub, '.claude'), { recursive: true });
  writeFileSync(join(sub, '.claude', '.gitignore'), 'skills/\n');
  for (const [p, rel, named] of [[root, '.gitignore', '.gitignore'], [nested, '.claude/.gitignore', '.claude/.gitignore'], [sub, '../.gitignore', '../.gitignore'], [sub, '.claude/.gitignore', '.claude/.gitignore']] as const) {
    const scratchHome = tmpDir('burhan-shared-tmp-');
    const planned = p === sub ? plannedOf(sub) : undefined;
    chmodSync(join(p, rel), 0o000);
    try {
      withEnv({ TMPDIR: scratchHome, TMP: scratchHome, TEMP: scratchHome }, () => {
        const r = sharedIgnore(p, planned);
        assert.equal(r.block, null, rel);
        assert.match(r.problem ?? '', new RegExp(`^${named.replaceAll('.', '\\.')} could not be read: EACCES`), `${p}: ${rel}`);
      });
    } finally { chmodSync(join(p, rel), 0o644); }
    assert.deepEqual(readdirSync(scratchHome), [], `${rel}: no scratch folder left`);
  }
});

test('AC-13 the project\'s core.ignoreCase decides, as it does for git', () => {
  for (const [value, expected] of [['true', ['!/.burhan/']], ['false', []]] as const) {
    const p = repo('/.BURHAN/\n');
    assert.equal(git(p, 'config', 'core.ignoreCase', value).status, 0);
    assert.deepEqual(sharedIgnore(p, plannedOf(p)).block, expected, `core.ignoreCase=${value}`);
  }
});

test('the planned list follows the install layout: .burhan/skills/<name>/SKILL.md, and project memory is not an installed file', () => {
  const p = repo(null);
  const planned = committedSetupFiles(p, plannedOf(p));
  assert.ok(planned.includes('.burhan/skills/burhan-story/SKILL.md'));
  assert.deepEqual(planned.filter((rel) => rel.startsWith('.burhan/skills/shared/') || rel.startsWith('.burhan/skills/claude/')), []);
  install(p);
  put(p, '.burhan/PROJECT.md');
  put(p, '.burhan/context/data.md');
  const disk = committedSetupFiles(p);
  assert.ok(!disk.includes('.burhan/PROJECT.md') && !disk.includes('.burhan/context/data.md'));
  assert.deepEqual([...disk].sort(), [...planned].sort());
});

test('withBlockAs: the block holds exactly the lines, keeps its place, goes with no line, keeps CRLF and the person\'s lines; null when nothing changes', () => {
  const mine = '# a\nb/\n';
  const one = withBlockAs('.gitignore', mine, ['!/x/', '/x/*', '!/x/f'])!;
  assert.equal(one, `${mine}${BLOCK_START}\n!/x/\n/x/*\n!/x/f\n${BLOCK_END}\n`);
  assert.equal(withBlockAs('.gitignore', one, ['!/x/', '/x/*', '!/x/f']), null);
  assert.equal(withBlockAs('.gitignore', mine, []), null);
  const later = `${one}c/\n`;
  assert.equal(withBlockAs('.gitignore', later, ['!/y']), `${mine}${BLOCK_START}\n!/y\n${BLOCK_END}\nc/\n`, 'replaced where it stands; a line after it stays after it');
  assert.equal(withBlockAs('.gitignore', later, []), `${mine}c/\n`, 'removed with its two marker lines');
  const crlf = '# a\r\nb/\r\n';
  const c = withBlockAs('.gitignore', crlf, ['!/x/'])!;
  assert.equal(c, `${crlf}${BLOCK_START}\r\n!/x/\r\n${BLOCK_END}\r\n`);
  assert.equal(withBlockAs('.gitignore', c, ['!/y', '!/z']), `${crlf}${BLOCK_START}\r\n!/y\r\n!/z\r\n${BLOCK_END}\r\n`);
  assert.equal(withBlockAs('.gitignore', 'b/', ['!/x']), `b/\n${BLOCK_START}\n!/x\n${BLOCK_END}\n`, 'a missing final line end is added only before a new block');
  assert.throws(() => withBlockAs('.gitignore', `${BLOCK_START}\n!/a\n`, ['!/a']), /burhan block that is not one start line followed by one end line/);
});
