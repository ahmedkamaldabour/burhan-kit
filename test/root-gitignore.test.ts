import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runChecks, type Probe } from '../src/lib/doctor.js';
import { committedSetupFiles, sharedIgnore } from '../src/lib/committed-files.js';
import { planInstall } from '../src/lib/install.js';
import { BLOCK_END, BLOCK_START, blockLinesOf, eolOf, withBlockAs, withoutBlock } from '../src/lib/root-gitignore.js';
import { runAnswers } from '../src/lib/setup/agent.js';
import { scriptedPrompter } from '../src/lib/setup/prompter.js';
import { runWizard } from '../src/lib/setup/wizard.js';
import { runCli } from '../src/main.js';
import { packageRoot } from '../src/lib/kit.js';
import { capture, tmpDir } from './helpers.js';

// AC-27 to AC-33: burhan adds the lines that keep its own files out of the person's ignore rules to the root .gitignore, in one managed block.
const home = tmpDir('burhan-rootig-home-');
const probe: Probe = { nodeVersion: () => '24.13.0', claudeVersion: () => '2.1.296', home: () => home };
/** The owner's real case: `.claude/*` ignored, and only the commands, hooks and settings re-included. */
const OWNERS = '.claude/*\n!/.claude/commands/\n!/.claude/hooks/\n!/.claude/settings.json\n';
const ROLES = "WF_MODEL_CLAUDE_PLANNER='haiku'\nWF_MODEL_CLAUDE_BUILDER='haiku'\nWF_MODEL_CLAUDE_EXPLORER='haiku'\n";

function repo(o: { gitignore?: string | null; git?: boolean; config?: string } = {}): string {
  const p = tmpDir('burhan-rootig-');
  if (o.git !== false) spawnSync('git', ['init', '-q'], { cwd: p });
  if (o.gitignore !== null) writeFileSync(join(p, '.gitignore'), o.gitignore ?? OWNERS);
  if (o.config !== undefined) { mkdirSync(join(p, '.burhan'), { recursive: true }); writeFileSync(join(p, '.burhan/workflow.config'), o.config); }
  return p;
}
const gi = (p: string): string => readFileSync(join(p, '.gitignore'), 'utf8');
const init = async (p: string, ...flags: string[]): Promise<{ code: number; out: string; err: string }> => { const c = capture(p); const code = await runCli(['init', p, '--agents', 'claude', ...flags], c.io); return { code, ...c.o }; };
const upgrade = async (p: string, ...flags: string[]): Promise<{ code: number; out: string; err: string }> => { const c = capture(p); const code = await runCli(['upgrade', p, ...flags], c.io); return { code, ...c.o }; };
const answers = (): string => { const f = join(tmpDir('burhan-rootig-answers-'), 'a.json'); writeFileSync(f, JSON.stringify({ agents: 'claude', mode: 'step', docs: 'private' })); return f; };
const isIgnored = (p: string, rel: string): boolean => spawnSync('git', ['-C', p, 'check-ignore', '--quiet', '--no-index', '--', rel]).status === 0;

test('AC-27 init without --apply shows the block it would add and writes nothing; with --apply it writes it, and git ignores none of the files burhan installed', async () => {
  const p = repo({ config: ROLES });
  const before = gi(p);
  const dry = await init(p);
  assert.equal(dry.code, 0, dry.err);
  assert.ok(dry.out.includes(".gitignore ← burhan's block"), dry.out);
  for (const line of ['!/.claude/skills/', '/.claude/skills/*', '!/.claude/skills/burhan-story/', '!/.claude/skills/burhan-story/SKILL.md', '!/.claude/agents/burhan-planner.md', '!/.claude/agents/burhan-reviewer.md']) assert.ok(dry.out.includes(`      ${line}\n`), `the dry run shows ${line}`);
  assert.equal(gi(p), before, 'a dry run writes nothing');
  assert.ok(!existsSync(join(p, '.claude')), 'a dry run writes nothing at all');

  const run = await init(p, '--apply');
  assert.equal(run.code, 0, run.err);
  assert.ok(gi(p).startsWith(before), 'the person\'s lines are first and unchanged');
  const installed = committedSetupFiles(p);
  for (const rel of ['.claude/skills/burhan-story/SKILL.md', '.claude/agents/burhan-reviewer.md', '.claude/agents/burhan-planner.md', '.claude/agents/burhan-builder.md', '.claude/agents/burhan-explorer.md', '.burhan/hooks/node/core/session-gates.mjs'])
    assert.ok(installed.includes(rel), `${rel} is a file burhan installed`);
  for (const rel of installed) assert.equal(isIgnored(p, rel), false, `${rel} is not ignored`);
  assert.deepEqual(sharedIgnore(p).stillIgnored, []);
  assert.deepEqual(sharedIgnore(p).block, blockLinesOf('.gitignore', gi(p)), 'the block is the one the shared rules call for');
});

test('AC-27 the setup path (--answers, the wizard) shows the block in the summary and writes it with --apply', async () => {
  const dry = repo();
  const a = capture();
  assert.equal(runAnswers(dry, answers(), false, a.io, 'en', home), 0, a.o.err);
  assert.match(a.o.out, /burhan will write this block in your \.gitignore[\s\S]*\n  !\/\.claude\/skills\/\n/);
  assert.equal(gi(dry), OWNERS, 'the summary writes nothing');
  const ar = capture();
  assert.equal(runAnswers(dry, answers(), false, ar.io, 'ar', home), 0, ar.o.err);
  assert.match(ar.o.out, /burhan هيكتب البلوك ده في \.gitignore/);

  const viaAnswers = repo();
  assert.equal(runAnswers(viaAnswers, answers(), true, capture().io, 'en', home), 0);
  for (const rel of committedSetupFiles(viaAnswers)) assert.equal(isIgnored(viaAnswers, rel), false, rel);
  assert.ok(gi(viaAnswers).includes(BLOCK_START));

  const viaWizard = repo();
  const w = capture(viaWizard);
  assert.equal(await runWizard(viaWizard, w.io, scriptedPrompter(['use', 'apply']), 'en', home), 0, w.o.err);
  for (const rel of committedSetupFiles(viaWizard)) assert.equal(isIgnored(viaWizard, rel), false, rel);
});

test('AC-28 the block lines come only from sharedIgnore, between burhan\'s own markers, after the person\'s lines; no second computation exists', async () => {
  const p = repo({ gitignore: `# mine\nnode_modules/\n${OWNERS}build/\n` });
  const before = gi(p);
  const expected = sharedIgnore(p, planInstall({ mode: 'init', target: p, agents: ['claude'], apply: false, bootstrap: true }).files).block!;
  assert.ok(expected.length > 5 && expected.includes('!/.claude/skills/') && expected.indexOf('!/.claude/skills/') < expected.indexOf('/.claude/skills/*'), 'ancestors come first');
  await init(p, '--apply');
  const after = gi(p);
  assert.equal(after, `${before}${BLOCK_START}\n${expected.join('\n')}\n${BLOCK_END}\n`);
  assert.deepEqual(blockLinesOf('.gitignore', after), expected);
  const lib = join(packageRoot(), 'src', 'lib');
  const holders: string[] = [];
  const visit = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) visit(f); else if (e.name.endsWith('.ts') && /`!\/\$\{/.test(readFileSync(f, 'utf8'))) holders.push(e.name); } };
  visit(lib);
  assert.deepEqual(holders, ['committed-files.ts'], 'the negate lines are built in one place');
});

test('AC-29 a second init --apply, an upgrade --apply and a setup re-run leave .gitignore byte-identical; upgrade adds a line only when a new kind of file needs one, in its sorted place', async () => {
  const p = repo();
  await init(p, '--apply');
  const first = gi(p);
  await init(p, '--apply');
  assert.equal(gi(p), first, 'init twice');
  assert.equal((await upgrade(p, '--apply')).code, 0);
  assert.equal(gi(p), first, 'upgrade');
  assert.equal(runAnswers(p, answers(), true, capture().io, 'en', home), 0);
  assert.equal(gi(p), first, 'setup re-run');

  writeFileSync(join(p, '.burhan/workflow.config'), "WF_MODEL_CLAUDE_BUILDER='haiku'\n");
  const dry = await upgrade(p);
  assert.ok(dry.out.includes('!/.claude/agents/burhan-builder.md'), dry.out);
  assert.equal(gi(p), first, 'a dry run writes nothing');
  assert.equal((await upgrade(p, '--apply')).code, 0);
  const grown = gi(p);
  assert.ok(grown.startsWith(OWNERS), 'the person\'s lines stay first');
  const had = blockLinesOf('.gitignore', first);
  const has = blockLinesOf('.gitignore', grown);
  assert.deepEqual(has.filter((l) => l !== '!/.claude/agents/burhan-builder.md'), had, 'the block keeps its lines and their order');
  assert.equal(has.indexOf('!/.claude/agents/burhan-builder.md'), has.indexOf('/.claude/agents/*') + 1, 'the new line sits with its folder');
  assert.equal(grown.split(BLOCK_START.slice(0, 14)).length, 2, 'still one block');
  assert.deepEqual(sharedIgnore(p).stillIgnored, []);
});

test('AC-30 no root .gitignore, nothing ignored, or not a git work tree: no new file and no block', async () => {
  const none = repo({ gitignore: null });
  await init(none, '--apply');
  assert.ok(!existsSync(join(none, '.gitignore')), 'burhan never creates one');
  const clean = repo({ gitignore: '# mine\nnode_modules/\n' });
  await init(clean, '--apply');
  assert.equal(gi(clean), '# mine\nnode_modules/\n');
  const outside = repo({ git: false });
  const r = await init(outside, '--apply');
  assert.equal(r.code, 0, r.err);
  assert.equal(gi(outside), OWNERS, 'not a git work tree');
  assert.ok(!r.out.includes('burhan\'s block'));
});

test('AC-31 CRLF line ends are kept, a missing final newline is added only before the block, and a later rule of the person that ignores the files again is reported, never rewritten', async () => {
  const crlf = repo({ gitignore: OWNERS.replaceAll('\n', '\r\n') });
  await init(crlf, '--apply');
  const text = gi(crlf);
  assert.ok(text.startsWith(OWNERS.replaceAll('\n', '\r\n')));
  assert.equal(text.replaceAll('\r\n', '').includes('\n'), false, 'every line of the file ends with CRLF');
  assert.ok(text.includes(`${BLOCK_START}\r\n`) && text.endsWith(`${BLOCK_END}\r\n`));
  assert.equal(eolOf(text), '\r\n');
  const again = gi(crlf);
  await upgrade(crlf, '--apply');
  assert.equal(gi(crlf), again);

  const bare = repo({ gitignore: OWNERS.trimEnd() });
  await init(bare, '--apply');
  assert.ok(gi(bare).startsWith(`${OWNERS.trimEnd()}\n${BLOCK_START}\n`), 'one newline added, before the block');

  const conflict = repo();
  await init(conflict, '--apply');
  writeFileSync(join(conflict, '.gitignore'), `${gi(conflict)}.claude/skills/\n`);
  const kept = gi(conflict);
  const warn = runChecks(conflict, probe).find((c) => c.status === 'warn' && c.text.startsWith('git still ignores these setup files because of a rule that no line of burhan\'s can override'));
  assert.ok(warn !== undefined, 'doctor names it');
  assert.ok(warn!.text.includes('.claude/skills/burhan-story/SKILL.md'));
  assert.ok(/move the block to the end of the file/i.test(warn!.text) && !/keep it at the end/.test(warn!.text), 'the advice is to move the block, because upgrade never moves it');
  await upgrade(conflict, '--apply');
  assert.equal(gi(conflict), kept, 'the person\'s line is never rewritten, and the block already has its lines');
});

test('AC-32 uninstall removes exactly the block: a dry run lists it, the person\'s lines and their order stay, and the file stays', async () => {
  const mine = `# top\nnode_modules/\n${OWNERS}dist/\n`;
  const p = repo({ gitignore: mine });
  await init(p, '--apply');
  const dry = capture(p);
  assert.equal(await runCli(['uninstall', p], dry.io), 0, dry.o.err);
  assert.ok(dry.o.out.includes("edit .gitignore (burhan's block removed; your lines kept)"), dry.o.out);
  assert.ok(gi(p).includes(BLOCK_START), 'a dry run changes nothing');
  const run = capture(p);
  assert.equal(await runCli(['uninstall', p, '--apply'], run.io), 0, run.o.err);
  assert.equal(gi(p), mine, 'byte for byte what the person had');

  const broken = repo();
  await init(broken, '--apply');
  writeFileSync(join(broken, '.gitignore'), `${OWNERS}${BLOCK_START}\n!/.claude/skills/\n`);
  const text = gi(broken);
  const b = capture(broken);
  assert.equal(await runCli(['uninstall', broken, '--apply'], b.io), 0, b.o.err);
  assert.equal(gi(broken), text, 'a block with no end line is not guessed at');
  assert.match(b.o.out, /\.gitignore \(its burhan block is not one start line followed by one end line: left as it is\)/);
});

test('AC-33 the on-disk list holds every agent file and skill burhan installed, doctor warns for an ignored planner agent, and no message says burhan did not edit .gitignore', async () => {
  const p = repo({ gitignore: null, config: ROLES });
  await init(p, '--apply');
  const files = committedSetupFiles(p);
  for (const role of ['reviewer', 'planner', 'builder', 'explorer']) assert.ok(files.includes(`.claude/agents/burhan-${role}.md`), role);
  for (const skill of ['burhan-story', 'burhan-plan', 'burhan-build', 'burhan-debug', 'burhan-review', 'burhan-done']) assert.ok(files.includes(`.claude/skills/${skill}/SKILL.md`), skill);
  writeFileSync(join(p, '.gitignore'), '/.claude/agents/burhan-planner.md\n');
  const warn = runChecks(p, probe).find((c) => c.status === 'warn' && c.text.includes('!/.claude/agents/burhan-planner.md'));
  assert.ok(warn !== undefined, 'doctor warns for the planner agent');
  assert.ok(!/burhan did not edit it/.test(warn!.text));
  for (const file of ['src/lib/doctor.ts', 'src/lib/setup/messages.ts']) assert.ok(!/burhan did not edit it|burhan ماعدّلهاش/.test(readFileSync(join(packageRoot(), file), 'utf8')), `${file} no longer says it`);
  const top = repo({ gitignore: '/sub/.claude/\n' });
  const noRoot = join(top, 'sub');
  mkdirSync(noRoot);
  await init(noRoot, '--apply');
  assert.ok(!existsSync(join(noRoot, '.gitignore')), 'burhan never creates one');
  const w = runChecks(noRoot, probe).find((c) => c.status === 'warn' && c.text.startsWith('git ignores setup files because of these rules, and this project has no .gitignore in its own folder'));
  assert.ok(w !== undefined, 'with no root .gitignore doctor says burhan cannot add to one');
  assert.ok(w!.text.includes('\n!/.claude/\n/.claude/*\n'), 'and names the lines for the folder the repository\'s top .gitignore hides');
  // 030 finding 8: the lines act only from a .gitignore in the project's folder, or, in the file that hides them, after its rule with the project's folder in front; the advice names that file.
  assert.ok(w!.text.includes('\n../.gitignore:1: /sub/.claude/ → .claude/'), `names the rule that hides them: ${w!.text}`);
  assert.ok(w!.text.includes("only from a .gitignore in this project's folder") && w!.text.includes('burhan upgrade --apply'), w!.text);
  assert.ok(w!.text.includes('In ../.gitignore they change nothing as they are') && w!.text.includes('sub/ in front of each path (!/sub/.claude/ for !/.claude/)'), w!.text);
  assert.ok(!/to the \.gitignore that ignores them/.test(w!.text), 'not the advice that changes nothing');
  for (const [lang, re] of [['en', /Warning: git ignores files burhan installs because of these rules[\s\S]*\n  \.\.\/\.gitignore:1: \/sub\/\.claude\/ → \.claude\/[\s\S]*only from a \.gitignore in this project's folder[\s\S]*\n!\/\.claude\/\n/], ['ar', /تحذير: git مخبّي ملفات burhan بيسطّبها بسبب القواعد دي[\s\S]*\n  \.\.\/\.gitignore:1: \/sub\/\.claude\/ → \.claude\/[\s\S]*\.gitignore في فولدر المشروع ده بس[\s\S]*\n!\/\.claude\/\n/]] as const) {
    const s = capture();
    assert.equal(runAnswers(noRoot, answers(), false, s.io, lang, home), 0, s.o.err);
    assert.match(s.o.out, re, s.o.out);
    assert.ok(!/the file that ignores them|في الملف اللي بيخبّيها/.test(s.o.out), lang);
  }
  // Both ways the advice gives un-hide every installed file; the lines as they are, added to ../.gitignore, do not.
  const block = sharedIgnore(noRoot).block!;
  const installed = committedSetupFiles(noRoot);
  writeFileSync(join(top, '.gitignore'), `/sub/.claude/\n${block.join('\n')}\n`);
  assert.ok(installed.some((rel) => isIgnored(top, `sub/${rel}`)), 'unchanged as they are in ../.gitignore (measured)');
  writeFileSync(join(top, '.gitignore'), `/sub/.claude/\n${block.map((l) => l.replace(/^(!?\/)/, '$1sub/')).join('\n')}\n`);
  for (const rel of installed) assert.equal(isIgnored(top, `sub/${rel}`), false, `prefixed, after the rule: ${rel}`);
  writeFileSync(join(top, '.gitignore'), '/sub/.claude/\n');
  writeFileSync(join(noRoot, '.gitignore'), '');
  assert.equal((await upgrade(noRoot, '--apply')).code, 0);
  for (const rel of installed) assert.equal(isIgnored(top, `sub/${rel}`), false, `an empty .gitignore in the project, then upgrade --apply: ${rel}`);
  assert.deepEqual(runChecks(noRoot, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block/.test(c.text)).map((c) => c.text), [], 'nothing left to say');
});

test('the block functions: write, replace, remove, and refuse a block they cannot read', () => {
  const text = '# a\nb/\n';
  const one = withBlockAs('.gitignore', text, ['!/x/', '/x/*', '!/x/f'])!;
  assert.equal(one, `${text}${BLOCK_START}\n!/x/\n/x/*\n!/x/f\n${BLOCK_END}\n`);
  assert.equal(withBlockAs('.gitignore', one, ['!/x/', '/x/*', '!/x/f']), null, 'nothing to change');
  assert.equal(withBlockAs('.gitignore', text, []), null, 'no block is made for no line');
  const other = withBlockAs('.gitignore', one, ['!/x/', '/x/*', '!/x/g'])!;
  assert.deepEqual(blockLinesOf('.gitignore', other), ['!/x/', '/x/*', '!/x/g'], 'the block holds exactly the lines it is given');
  assert.equal(withBlockAs('.gitignore', other, []), text, 'no line removes the block');
  assert.equal(withoutBlock('.gitignore', other), text);
  assert.equal(withoutBlock('.gitignore', text), null);
  assert.equal(withBlockAs('.gitignore', '', ['!/a'])!, `${BLOCK_START}\n!/a\n${BLOCK_END}\n`);
  for (const bad of [`${BLOCK_START}\n!/a\n`, `${BLOCK_END}\n`, `${BLOCK_END}\n${BLOCK_START}\n`, `${BLOCK_START}\n${BLOCK_END}\n${BLOCK_START}\n${BLOCK_END}\n`]) {
    assert.throws(() => withBlockAs('.gitignore', bad, ['!/a']), /burhan block that is not one start line followed by one end line/);
    assert.throws(() => withoutBlock('.gitignore', bad), /burhan block/);
  }
});

// 030: the block comes from the project's own .gitignore files only; a rule of one machine is named and never written.
/** The owner's own three lines of .git/info/exclude, the ones that made this repository's 0.10.0 block. */
const PRIVATE = '/.burhan/\n/.claude/\n/CLAUDE.md\n';
const addable = (p: string): string[] => spawnSync('git', ['-C', p, 'add', '-A', '--dry-run'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l !== '').map((l) => l.replace(/^add '(.*)'$/, '$1'));
/** The block 0.10.0 wrote on the owner's machine: from .git/info/exclude, with /<dir>/* lines inside .burhan/. */
const OLD_PRIVATE_BLOCK = `${BLOCK_START}\n!/.burhan/\n/.burhan/*\n!/.burhan/WORKFLOW.md\n!/.burhan/phases/\n/.burhan/phases/*\n!/.burhan/phases/review.md\n!/.claude/\n/.claude/*\n!/.claude/settings.json\n!/CLAUDE.md\n${BLOCK_END}\n`;
/** The block 0.10.0 wrote on a fresh init under a shared /.burhan/ rule, then grew on upgrade: file lines first, the folder lines last. */
const OLD_BROKEN_BLOCK = `${BLOCK_START}\n!/.burhan/WORKFLOW.md\n!/.burhan/phases/\n/.burhan/phases/*\n!/.burhan/phases/review.md\n!/.burhan/\n/.burhan/*\n${BLOCK_END}\n`;

test('AC-01 AC-02 with only a rule of this machine, init, setup and upgrade leave .gitignore byte-identical and show no block; they and doctor name the rule and never ask for lines in the shared file', async () => {
  const mine = '# mine\nnode_modules/\n';
  const p = repo({ gitignore: mine });
  writeFileSync(join(p, '.git', 'info', 'exclude'), PRIVATE);
  const dry = await init(p);
  assert.equal(dry.code, 0, dry.err);
  assert.ok(!dry.out.includes("burhan's block"), dry.out);
  assert.match(dry.out, /NOTE: on this machine only, git hides files burhan installs because of rules outside the project's \.gitignore files\. burhan does not change the shared \.gitignore for them/);
  for (const line of ['.git/info/exclude:1: /.burhan/ → .burhan/.gitignore (+', '.git/info/exclude:2: /.claude/ → .claude/agents/burhan-reviewer.md (+', '.git/info/exclude:3: /CLAUDE.md → CLAUDE.md']) assert.ok(dry.out.includes(`      ${line}`), line);
  assert.equal((await init(p, '--apply')).code, 0);
  assert.equal(gi(p), mine, 'init');
  assert.equal((await upgrade(p, '--apply')).code, 0);
  assert.equal(gi(p), mine, 'upgrade');
  const summary = capture();
  assert.equal(runAnswers(p, answers(), true, summary.io, 'en', home), 0, summary.o.err);
  assert.equal(gi(p), mine, 'setup');
  assert.ok(!summary.o.out.includes('burhan will write this block'), summary.o.out);
  assert.match(summary.o.out, /Note: on this machine only, git hides files burhan installs[\s\S]*\n  \.git\/info\/exclude:1: \/\.burhan\/ → \.burhan\/\.gitignore/);
  const ar = capture();
  assert.equal(runAnswers(p, answers(), false, ar.io, 'ar', home), 0, ar.o.err);
  assert.match(ar.o.out, /ملحوظة: على الجهاز ده بس[\s\S]*\n  \.git\/info\/exclude:1: \/\.burhan\/ → \.burhan\/\.gitignore/);
  const checks = runChecks(p, probe).filter((c) => c.status === 'warn');
  const named = checks.find((c) => c.text.startsWith('on this machine only, git hides files burhan installs'));
  assert.ok(named !== undefined && named.text.includes('\n.git/info/exclude:1: /.burhan/ → .burhan/.gitignore'), checks.map((c) => c.text).join('\n'));
  assert.ok(checks.every((c) => !/add these exact lines|burhan upgrade --apply rewrites|is not needed/.test(c.text)), 'doctor never asks for lines in the shared .gitignore');
});

test('AC-04 a fresh init --apply under a shared /.burhan/ rule writes the one line !/.burhan/, and git then adds every installed file and the project memory, and nothing private', async () => {
  const p = repo({ gitignore: 'node_modules/\n/.burhan/\n' });
  assert.equal((await init(p, '--apply')).code, 0);
  assert.equal(gi(p), `node_modules/\n/.burhan/\n${BLOCK_START}\n!/.burhan/\n${BLOCK_END}\n`);
  for (const rel of ['.burhan/PROJECT.md', '.burhan/context/data.md', '.burhan/work/a/a-story.md', '.burhan/discovery/d.md']) { mkdirSync(join(p, rel, '..'), { recursive: true }); writeFileSync(join(p, rel), 'x\n'); }
  const added = addable(p);
  for (const rel of [...committedSetupFiles(p), '.burhan/PROJECT.md', '.burhan/context/data.md']) assert.ok(added.includes(rel), `${rel} can be committed`);
  assert.deepEqual(added.filter((rel) => /^\.burhan\/(local|work|discovery|kit)\//.test(rel)), [], 'nothing private');
  assert.equal((await upgrade(p, '--apply')).code, 0);
  assert.equal(gi(p), `node_modules/\n/.burhan/\n${BLOCK_START}\n!/.burhan/\n${BLOCK_END}\n`, 'upgrade keeps it');
});

test('AC-07 AC-08 upgrade --apply rewrites a 0.10.0 block to the one the shared rules call for, or removes it; the dry run says which; a second run of init, upgrade or setup changes nothing', async () => {
  const fromOneMachine = repo({ gitignore: null });
  await init(fromOneMachine, '--apply');
  writeFileSync(join(fromOneMachine, '.git', 'info', 'exclude'), PRIVATE);
  writeFileSync(join(fromOneMachine, '.gitignore'), `node_modules/\n${OLD_PRIVATE_BLOCK}`);
  const dry = await upgrade(fromOneMachine);
  assert.ok(dry.out.includes(".gitignore ← burhan's block removed (the project's own .gitignore files hide none of the files burhan installs"), dry.out);
  assert.match(dry.out, /NOTE: on this machine only, git hides files burhan installs[\s\S]*\n      \.git\/info\/exclude:1: \/\.burhan\/ → \.burhan\/\.gitignore/, 'the same run names the rule that hides the files here once the block is gone');
  assert.equal(gi(fromOneMachine), `node_modules/\n${OLD_PRIVATE_BLOCK}`, 'a dry run writes nothing');
  assert.equal((await upgrade(fromOneMachine, '--apply')).code, 0);
  assert.equal(gi(fromOneMachine), 'node_modules/\n', 'the block and its two marker lines are gone');

  const broken = repo({ gitignore: null });
  await init(broken, '--apply');
  writeFileSync(join(broken, '.gitignore'), `/.burhan/\n${OLD_BROKEN_BLOCK}`);
  assert.equal(isIgnored(broken, '.burhan/WORKFLOW.md'), true, 'the 0.10.0 block hides the kit');
  const fix = await upgrade(broken);
  assert.ok(fix.out.includes(`      ${BLOCK_START}\n      !/.burhan/\n      ${BLOCK_END}`), fix.out);
  assert.equal((await upgrade(broken, '--apply')).code, 0);
  const fixed = gi(broken);
  assert.equal(fixed, `/.burhan/\n${BLOCK_START}\n!/.burhan/\n${BLOCK_END}\n`);
  assert.equal(isIgnored(broken, '.burhan/WORKFLOW.md'), false);
  for (const again of [() => upgrade(broken, '--apply'), () => init(broken, '--apply')]) { await again(); assert.equal(gi(broken), fixed, 'byte-identical'); }
  assert.equal(runAnswers(broken, answers(), true, capture().io, 'en', home), 0);
  assert.equal(gi(broken), fixed, 'setup re-run');
});

test('AC-09 the person\'s lines stay as they were: CRLF is kept in a rewritten block, and a removed block leaves the text before and after it unchanged', async () => {
  const p = repo({ gitignore: null });
  await init(p, '--apply');
  const head = '# top\r\n/.burhan/\r\n';
  const tail = 'dist/\r\n';
  writeFileSync(join(p, '.gitignore'), `${head}${OLD_BROKEN_BLOCK.replaceAll('\n', '\r\n')}${tail}`);
  await upgrade(p, '--apply');
  assert.equal(gi(p), `${head}${BLOCK_START}\r\n!/.burhan/\r\n${BLOCK_END}\r\n${tail}`, 'rewritten where it stands, with CRLF');
  writeFileSync(join(p, '.gitignore'), `# top\nnode_modules/\n${OLD_PRIVATE_BLOCK}dist/`);
  await upgrade(p, '--apply');
  assert.equal(gi(p), '# top\nnode_modules/\ndist/', 'removed; the lines around it are byte for byte what they were');
});

test('AC-10 doctor tells a block that is not the one the shared rules call for (upgrade rewrites it) from a rule of the person\'s that the block cannot override (theirs to change)', async () => {
  const p = repo();
  await init(p, '--apply');
  const right = gi(p);
  writeFileSync(join(p, '.gitignore'), right.replace('!/.claude/skills/burhan-story/SKILL.md\n', ''));
  const stale = runChecks(p, probe).find((c) => c.status === 'warn' && c.text.startsWith("burhan's block in .gitignore is not the one the project's own .gitignore files call for"));
  assert.ok(stale !== undefined && stale.text.includes('burhan upgrade --apply rewrites it to these lines:\n') && stale.text.includes('\n!/.claude/skills/burhan-story/SKILL.md'), 'stale');
  await upgrade(p, '--apply');
  assert.equal(gi(p), right, 'upgrade rewrote it');
  assert.deepEqual(runChecks(p, probe).filter((c) => c.status === 'warn' && /burhan's block|setup files/.test(c.text)), [], 'nothing to say once it is right');
  const none = repo({ gitignore: 'node_modules/\n' });
  await init(none, '--apply');
  writeFileSync(join(none, '.gitignore'), `node_modules/\n${OLD_PRIVATE_BLOCK}`);
  const unneeded = runChecks(none, probe).find((c) => c.status === 'warn' && c.text.startsWith("burhan's block in .gitignore is not needed"));
  assert.ok(unneeded !== undefined && unneeded.text.endsWith('burhan upgrade --apply removes it'), 'not needed');
  writeFileSync(join(p, '.gitignore'), `${right}.claude/skills/\n`);
  const theirs = runChecks(p, probe).filter((c) => c.status === 'warn' && /burhan's block|setup files/.test(c.text));
  assert.equal(theirs.length, 1);
  assert.ok(theirs[0]!.text.startsWith("git still ignores these setup files because of a rule that no line of burhan's can override") && !theirs[0]!.text.includes('rewrites it'), 'the person\'s rule is theirs to change');
});

test('AC-11 when git cannot answer nothing is written to .gitignore, and doctor says it could not check', async () => {
  const p = repo();
  await init(p, '--apply');
  const broken = `${OWNERS}${BLOCK_START}\n!/.claude/skills/\n`;
  writeFileSync(join(p, '.gitignore'), broken);
  const r = await upgrade(p, '--apply');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /NOTE: burhan could not check which of its files git ignores, so it left \.gitignore as it is: \.gitignore has a burhan block that is not one start line followed by one end line/);
  assert.equal(gi(p), broken);
  const said = runChecks(p, probe).find((c) => c.status === 'warn' && c.text.startsWith('could not check which files burhan installs git ignores: .gitignore has a burhan block'));
  assert.ok(said !== undefined);
  const bytes = Buffer.from([...Buffer.from(OWNERS), 0xe9, 0x0a]);
  writeFileSync(join(p, '.gitignore'), bytes);
  const latin1 = await upgrade(p, '--apply');
  assert.match(latin1.out, /NOTE: burhan could not check which of its files git ignores, so it left \.gitignore as it is: \.gitignore is not valid UTF-8/);
  assert.ok(readFileSync(join(p, '.gitignore')).equals(bytes));
  const before = process.env.PATH;
  process.env.PATH = '';
  try {
    const noGit = runChecks(p, probe).find((c) => c.status === 'warn' && c.text.startsWith('could not check which files burhan installs git ignores: git did not run'));
    assert.ok(noGit !== undefined, 'git missing is said, not taken for "nothing is ignored"');
  } finally { process.env.PATH = before; }
});

// 030 finding 9: with no block, a .gitignore in a folder below is named with its line and rule, and the advice never talks about a block; a line after the block is named too, with the advice to move the block.
test('AC-10 a rule burhan cannot override is named with its file, line and rule: a .gitignore in a folder below (no word of a block when there is none), and a line of the person\'s after the block', async () => {
  const p = repo({ gitignore: 'node_modules/\n' });
  await init(p, '--apply');
  writeFileSync(join(p, '.claude', '.gitignore'), 'skills/\n');
  const below = runChecks(p, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block/.test(c.text));
  assert.equal(below.length, 1, below.map((c) => c.text).join('\n'));
  assert.ok(below[0]!.text.startsWith('git still ignores these setup files'), below[0]!.text);
  assert.ok(below[0]!.text.includes('\n.claude/.gitignore:1: skills/ → .claude/skills/burhan-build/SKILL.md (+'), below[0]!.text);
  assert.ok(below[0]!.text.includes('.claude/skills/burhan-story/SKILL.md'), 'the files are listed');
  assert.ok(!/after the block|move the block/.test(below[0]!.text), `no block, no word of one: ${below[0]!.text}`);
  for (const [lang, re, not] of [['en', /\n  \.claude\/\.gitignore:1: skills\/ → \.claude\/skills\/burhan-build\/SKILL\.md \(\+/, /after the block|move the block/], ['ar', /\n  \.claude\/\.gitignore:1: skills\/ → \.claude\/skills\/burhan-build\/SKILL\.md \(\+/, /بعد البلوك|انقل البلوك/]] as const) {
    const s = capture();
    assert.equal(runAnswers(p, answers(), false, s.io, lang, home), 0, s.o.err);
    assert.match(s.o.out, re, s.o.out);
    assert.ok(!not.test(s.o.out), `${lang}: ${s.o.out}`);
  }

  const after = repo();
  await init(after, '--apply');
  const text = `${gi(after)}.claude/skills/\n`;
  writeFileSync(join(after, '.gitignore'), text);
  const at = text.split('\n').indexOf('.claude/skills/') + 1;
  const theirs = runChecks(after, probe).find((c) => c.status === 'warn' && c.text.startsWith('git still ignores these setup files'));
  assert.ok(theirs !== undefined && theirs.text.includes(`\n.gitignore:${at}: .claude/skills/ → .claude/skills/burhan-build/SKILL.md (+`) && /move the block to the end of the file/.test(theirs.text), theirs?.text);
  assert.ok(!/folder below/.test(theirs!.text), 'no word of a folder below when none hides them');
  const s = capture();
  assert.equal(runAnswers(after, answers(), false, s.io, 'en', home), 0, s.o.err);
  assert.ok(s.o.out.includes(`\n  .gitignore:${at}: .claude/skills/ → .claude/skills/burhan-build/SKILL.md (+`) && /put the block at the very end of the file/.test(s.o.out) && !/folder below/.test(s.o.out), s.o.out);
});

// 030 findings 10 and 11: a line of the person's after a block that needs a rewrite is named by doctor as well, with the advice to move the block; doctor and setup name it by its line in the file as it is now.
test('AC-10 a block that needs a rewrite and a line of the person\'s after it: doctor says both, and doctor and setup name the line where the file has it now', async () => {
  const p = repo({ gitignore: '/.claude/agents/\n' });
  await init(p, '--apply');
  writeFileSync(join(p, '.gitignore'), `${gi(p)}x/\n/.claude/settings.json\n`);
  const at = gi(p).split('\n').indexOf('/.claude/settings.json') + 1;
  const warns = runChecks(p, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block/.test(c.text));
  const all = warns.map((c) => c.text).join('\n---\n');
  assert.equal(warns.length, 2, all);
  const rewrite = warns.find((c) => c.text.startsWith("burhan's block in .gitignore is not the one the project's own .gitignore files call for"));
  assert.ok(rewrite !== undefined && rewrite.text.includes('\n!/.claude/settings.json') && rewrite.text.includes('changed since it was written'), all);
  const still = warns.find((c) => c.text.startsWith("git still ignores these setup files because of a rule that no line of burhan's can override"));
  assert.ok(still !== undefined && still.text.includes(`\n.gitignore:${at}: /.claude/settings.json → .claude/settings.json`) && /move the block to the end of the file/.test(still.text), all);
  const s = capture();
  assert.equal(runAnswers(p, answers(), false, s.io, 'en', home), 0, s.o.err);
  assert.equal(s.o.out.split('Warning: git will still ignore').length, 2, s.o.out);
  assert.ok(s.o.out.includes(`\n  .gitignore:${at}: /.claude/settings.json → .claude/settings.json\n`) && /put the block at the very end of the file/.test(s.o.out), s.o.out);

  const n = repo({ gitignore: 'node_modules/\n/.claude/agents/\n' });
  await init(n, '--apply');
  writeFileSync(join(n, '.gitignore'), `${gi(n)}/.claude/commands/\n`);
  const line = gi(n).split('\n').indexOf('/.claude/commands/') + 1;
  assert.match(spawnSync('git', ['-C', n, 'check-ignore', '-v', '--no-index', '.claude/commands/burhan/e2e.md'], { encoding: 'utf8' }).stdout, new RegExp(`^\\.gitignore:${line}:`), 'the line git names');
  const named = `.gitignore:${line}: /.claude/commands/ → .claude/commands/burhan/e2e.md (+2)`;
  for (const lang of ['en', 'ar'] as const) {
    const o = capture();
    assert.equal(runAnswers(n, answers(), false, o.io, lang, home), 0, o.o.err);
    assert.ok(o.o.out.includes(`\n  ${named}\n`), `${lang}: ${o.o.out}`);
  }
  const d = runChecks(n, probe).find((c) => c.status === 'warn' && c.text.startsWith('git still ignores these setup files'));
  assert.ok(d !== undefined && d.text.includes(`\n${named}\n`), d?.text);
});

// 030 QC finding 15: a block that is no longer needed because the team removed its own rule: doctor's causes are the rewrite's causes, the change of the shared files first.
test('AC-10 a block left behind after the team removed its own rule: doctor says it is not needed and that the project\'s .gitignore files changed since it was written', async () => {
  const p = repo({ gitignore: '/.burhan/\n' });
  await init(p, '--apply');
  assert.ok(blockLinesOf('.gitignore', gi(p)).includes('!/.burhan/'), gi(p));
  writeFileSync(join(p, '.gitignore'), gi(p).replace('/.burhan/\n', ''));
  assert.deepEqual(sharedIgnore(p).block, [], 'no shared rule hides a file burhan installs any more');
  const warns = runChecks(p, probe).filter((c) => c.status === 'warn' && /burhan's block|setup files/.test(c.text));
  assert.equal(warns.length, 1, warns.map((c) => c.text).join('\n---\n'));
  assert.equal(warns[0]!.text, "burhan's block in .gitignore is not needed: the project's own .gitignore files hide none of the files burhan installs (they changed since it was written, it is older than this kit, or it came from a rule of one machine). burhan upgrade --apply removes it");
});

// 030 finding 12: git reads no .gitignore under a folder it ignores, so when a .gitignore above the project hides the project's folder, no line inside the project helps: no block, and the rule is named with where to change it.
test('a .gitignore above the project that hides the project\'s whole folder: no block is written, doctor and setup name the rule and say to change it in that file, and the change they give works', async () => {
  const top = repo({ gitignore: '/sub/\n' });
  const sub = join(top, 'sub');
  mkdirSync(sub);
  writeFileSync(join(sub, '.gitignore'), '');
  for (const [name, run] of [['init', () => init(sub, '--apply')], ['upgrade', () => upgrade(sub, '--apply')]] as const) {
    const r = await run();
    assert.equal(r.code, 0, `${name}: ${r.err}`);
    assert.equal(gi(sub), '', `${name} writes no block`);
    assert.ok(!/(^|\n) *\.gitignore ←/.test(r.out) && r.out.includes('../.gitignore:1: /sub/'), `${name}: ${r.out}`);
  }
  const w = runChecks(sub, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block|folder/.test(c.text));
  assert.equal(w.length, 1, w.map((c) => c.text).join('\n---\n'));
  const text = w[0]!.text;
  assert.ok(text.startsWith("git ignores this project's whole folder") && text.includes('\n../.gitignore:1: /sub/') && text.includes('change that rule in ../.gitignore') && text.includes('replace /sub/ with /sub/* and !/sub/.gitignore'), text);
  assert.ok(!/create an empty one|upgrade --apply|move the block/.test(text), text);
  for (const [lang, re, not] of [['en', /Warning: git ignores this project’s whole folder[\s\S]*\n {2}\.\.\/\.gitignore:1: \/sub\/\n[\s\S]*\.\.\/\.gitignore[\s\S]*\/sub\/\* and !\/sub\/\.gitignore/, /burhan will write this block|create an empty one/],
    ['ar', /تحذير: git مخبّي فولدر المشروع ده كله[\s\S]*\n {2}\.\.\/\.gitignore:1: \/sub\/\n[\s\S]*\.\.\/\.gitignore[\s\S]*\/sub\/\* و!\/sub\/\.gitignore/, /burhan هيكتب البلوك|اعمل هناك ملف فاضي/]] as const) {
    const s = capture();
    assert.equal(runAnswers(sub, answers(), false, s.io, lang, home), 0, s.o.err);
    assert.match(s.o.out, re, s.o.out);
    assert.ok(!not.test(s.o.out), `${lang}: ${s.o.out}`);
  }
  writeFileSync(join(top, '.gitignore'), '/sub/*\n!/sub/.gitignore\n');
  assert.equal((await upgrade(sub, '--apply')).code, 0);
  for (const rel of committedSetupFiles(sub)) assert.equal(isIgnored(top, `sub/${rel}`), false, `after the change the warning gives: ${rel}`);
  assert.deepEqual(runChecks(sub, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block|folder/.test(c.text)).map((c) => c.text), [], 'nothing left to say');

  const up = repo({ gitignore: '/a/\n' });
  const ab = join(up, 'a', 'b');
  mkdirSync(ab, { recursive: true });
  writeFileSync(join(ab, '.gitignore'), '');
  await init(ab, '--apply');
  assert.equal(gi(ab), '');
  const a = runChecks(ab, probe).find((c) => c.status === 'warn' && c.text.startsWith('git ignores the folder a/ above this project'));
  assert.ok(a !== undefined && a.text.includes('\n../../.gitignore:1: /a/') && a.text.includes('change that rule in ../../.gitignore') && !a.text.includes('replace'), a?.text);
});

// 030 deviation 19 (review finding 17, replaces deviation 18): with /sub/* above, the untracked sub/.gitignore is hidden but still read by git. init and upgrade put !/.gitignore in the block
// and write it as usual: no NOTE, no warning, git adds sub/.gitignore and every installed file, and a second run changes nothing. 030 deviation 20 (review finding 18): once everything is committed,
// doctor says nothing and upgrade changes no byte, on this machine and in a fresh clone; a tracked sub/.gitignore gets the line too.
test('a .gitignore above the project that hides the project\'s own untracked .gitignore: init and upgrade write the block with !/.gitignore, nothing warns, git adds the file and every installed file', async () => {
  const top = repo({ gitignore: '/sub/*\n' });
  const sub = join(top, 'sub');
  mkdirSync(sub);
  writeFileSync(join(sub, '.gitignore'), '');
  for (const [lang, re, not] of [['en', /burhan will write this block[^\n]*\n(  [^\n]*\n)*  !\/\.gitignore\n/, /Warning:|\.\.\/\.gitignore:1/], ['ar', /burhan هيكتب البلوك ده[^\n]*\n(  [^\n]*\n)*  !\/\.gitignore\n/, /تحذير:|\.\.\/\.gitignore:1/]] as const) {
    const s = capture();
    assert.equal(runAnswers(sub, answers(), false, s.io, lang, home), 0, s.o.err);
    assert.match(s.o.out, re, s.o.out);
    assert.ok(!not.test(s.o.out), `${lang}: ${s.o.out}`);
  }
  assert.equal(gi(sub), '', 'the setup dry run writes nothing');
  const first = await init(sub, '--apply');
  assert.equal(first.code, 0, first.err);
  const block = blockLinesOf('.gitignore', gi(sub));
  assert.ok(block.includes('!/.gitignore') && block.includes('!/.burhan/'), gi(sub));
  assert.ok(/(^|\n) *\.gitignore ←/.test(first.out) && !/NOTE: [^\n]*\.gitignore/.test(first.out), first.out);
  const written = gi(sub);
  const again = await upgrade(sub, '--apply');
  assert.equal(again.code, 0, again.err);
  assert.equal(gi(sub), written, 'a second run changes nothing');
  assert.ok(!/NOTE: [^\n]*\.gitignore/.test(again.out), again.out);
  const added = spawnSync('git', ['-C', top, 'add', '-A', '--dry-run'], { encoding: 'utf8' }).stdout.split('\n').map((l) => l.replace(/^add '(.*)'$/, '$1'));
  for (const rel of ['.gitignore', ...committedSetupFiles(sub)]) assert.ok(added.includes(`sub/${rel}`), `git adds sub/${rel}`);
  assert.deepEqual(runChecks(sub, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block|folder|\.gitignore/.test(c.text)).map((c) => c.text), [], 'nothing to say');

  assert.equal(spawnSync('git', ['-C', top, 'add', '-A']).status, 0);
  const commit = spawnSync('git', ['-C', top, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'burhan'], { encoding: 'utf8' });
  assert.equal(commit.status, 0, commit.stderr);
  const clone = join(tmpDir('burhan-rootig-clone-'), 'c');
  assert.equal(spawnSync('git', ['clone', '-q', top, clone], { encoding: 'utf8' }).status, 0);
  for (const [where, p] of [['the author', sub], ['a fresh clone', join(clone, 'sub')]] as const) {
    // A clone may check the file out with CRLF (core.autocrlf on Windows): compare the lines, then the bytes of this checkout.
    const checkedOut = gi(p);
    assert.deepEqual(blockLinesOf('.gitignore', checkedOut), blockLinesOf('.gitignore', written), `${where}: the committed block`);
    assert.deepEqual(runChecks(p, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block|folder|\.gitignore/.test(c.text)).map((c) => c.text), [], `${where}: doctor has nothing to say once it is committed`);
    const u = await upgrade(p, '--apply');
    assert.equal(u.code, 0, u.err);
    assert.equal(gi(p), checkedOut, `${where}: upgrade --apply changes no byte of the committed block`);
    assert.equal(spawnSync('git', ['-C', p, 'diff', '--stat', '--', '.gitignore'], { encoding: 'utf8' }).stdout, '', `${where}: git sees no change to sub/.gitignore`);
  }

  const tracked = repo({ gitignore: '/sub/*\n' });
  const ts = join(tracked, 'sub');
  mkdirSync(ts);
  writeFileSync(join(ts, '.gitignore'), 'dist/\n');
  assert.equal(spawnSync('git', ['-C', tracked, 'add', '-f', 'sub/.gitignore']).status, 0);
  assert.equal((await init(ts, '--apply')).code, 0);
  const tb = blockLinesOf('.gitignore', gi(ts));
  assert.ok(tb.includes('!/.burhan/') && tb.includes('!/.gitignore') && gi(ts).startsWith('dist/\n'), `a tracked .gitignore gets the block with the line for itself, as an untracked one does: ${gi(ts)}`);
});

/** The first folder from `dir` up to the filesystem root that holds a `.git`, or null. */
function gitAboveOf(dir: string): string | null {
  for (let d = dir; ; d = join(d, '..')) {
    if (existsSync(join(d, '.git'))) return d;
    if (join(d, '..') === d) return null;
  }
}
const tmpInRepo = gitAboveOf(tmpDir('burhan-rootig-probe-'));

// 030 finding 7: outside a git work tree burhan writes nothing in .gitignore (docs/configuration.md), so it never reads or parses it either.
test('AC-12 outside a git work tree init, upgrade, setup and doctor never read the root .gitignore: a block stays byte-identical, a broken block stops nothing, a file that cannot be read crashes nothing', { skip: tmpInRepo === null ? false : `the temp folder sits inside a repository (${tmpInRepo})` }, async () => {
  for (const text of [`node_modules/\n${OLD_PRIVATE_BLOCK}`, `${OWNERS}${BLOCK_START}\n!/.claude/skills/\n`]) {
    const p = repo({ gitignore: text, git: false });
    assert.equal(sharedIgnore(p).outsideGit, true);
    for (const [name, run] of [['init', () => init(p, '--apply')], ['upgrade', () => upgrade(p, '--apply')]] as const) {
      const r = await run();
      assert.equal(r.code, 0, `${name}: ${r.err}`);
      assert.equal(gi(p), text, `${name} leaves it byte-identical`);
      assert.ok(!/(^|\n) *\.gitignore ←|could not check/.test(r.out), `${name}: ${r.out}`);
    }
    const s = capture();
    assert.equal(runAnswers(p, answers(), true, s.io, 'en', home), 0, s.o.err);
    assert.equal(gi(p), text, 'setup leaves it byte-identical');
    const warns = runChecks(p, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block|could not check which files/.test(c.text));
    assert.deepEqual(warns.map((c) => c.text), [], 'doctor says nothing about the block');
    const d = capture(p);
    assert.notEqual(await runCli(['doctor', p], d.io), 2, d.o.err);
  }
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    const p = repo({ gitignore: OWNERS, git: false });
    chmodSync(join(p, '.gitignore'), 0o000);
    try {
      for (const [name, run] of [['init', () => init(p, '--apply')], ['upgrade', () => upgrade(p, '--apply')]] as const) {
        const r = await run();
        assert.equal(r.code, 0, `${name}: ${r.err}`);
      }
      assert.equal(runAnswers(p, answers(), true, capture().io, 'en', home), 0);
      assert.deepEqual(runChecks(p, probe).filter((c) => c.status === 'warn' && /setup files|burhan's block|could not check which files/.test(c.text)).map((c) => c.text), []);
    } finally { chmodSync(join(p, '.gitignore'), 0o644); }
    assert.equal(gi(p), OWNERS);
  }
});
