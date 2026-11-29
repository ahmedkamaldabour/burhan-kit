import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runChecks, type Probe } from '../src/lib/doctor.js';
import { committedSetupFiles, ignoredCommittedSetupFiles } from '../src/lib/committed-files.js';
import { planInstall } from '../src/lib/install.js';
import { BLOCK_END, BLOCK_START, blockLinesOf, eolOf, withBlock, withoutBlock } from '../src/lib/root-gitignore.js';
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
  assert.deepEqual(ignoredCommittedSetupFiles(p), []);
});

test('AC-27 the setup path (--answers, the wizard) shows the block in the summary and writes it with --apply', async () => {
  const dry = repo();
  const a = capture();
  assert.equal(runAnswers(dry, answers(), false, a.io, 'en', home), 0, a.o.err);
  assert.match(a.o.out, /burhan will add this block to your \.gitignore[\s\S]*\n  !\/\.claude\/skills\/\n/);
  assert.equal(gi(dry), OWNERS, 'the summary writes nothing');
  const ar = capture();
  assert.equal(runAnswers(dry, answers(), false, ar.io, 'ar', home), 0, ar.o.err);
  assert.match(ar.o.out, /burhan هيضيف البلوك ده في \.gitignore/);

  const viaAnswers = repo();
  assert.equal(runAnswers(viaAnswers, answers(), true, capture().io, 'en', home), 0);
  for (const rel of committedSetupFiles(viaAnswers)) assert.equal(isIgnored(viaAnswers, rel), false, rel);
  assert.ok(gi(viaAnswers).includes(BLOCK_START));

  const viaWizard = repo();
  const w = capture(viaWizard);
  assert.equal(await runWizard(viaWizard, w.io, scriptedPrompter(['use', 'apply']), 'en', home), 0, w.o.err);
  for (const rel of committedSetupFiles(viaWizard)) assert.equal(isIgnored(viaWizard, rel), false, rel);
});

test('AC-28 the block lines come only from ignoredCommittedSetupFiles, between burhan\'s own markers, after the person\'s lines; no second computation exists', async () => {
  const p = repo({ gitignore: `# mine\nnode_modules/\n${OWNERS}build/\n` });
  const before = gi(p);
  const expected = ignoredCommittedSetupFiles(p, planInstall({ mode: 'init', target: p, agents: ['claude'], apply: false, bootstrap: true }).files);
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

test('AC-29 a second init --apply, an upgrade --apply and a setup re-run leave .gitignore byte-identical; upgrade adds a line only when a new kind of file needs one', async () => {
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
  assert.ok(grown.startsWith(first.slice(0, first.lastIndexOf(BLOCK_END))), 'the block keeps its lines and their order');
  assert.ok(grown.includes('!/.claude/agents/burhan-builder.md\n# burhan:end\n'), 'the new line is inside the block, at its end');
  assert.equal(grown.split(BLOCK_START.slice(0, 14)).length, 2, 'still one block');
  assert.equal(ignoredCommittedSetupFiles(p).length, 0);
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
  const warn = runChecks(conflict, probe).find((c) => c.status === 'warn' && c.text.startsWith('git ignores setup files although .gitignore holds burhan\'s block'));
  assert.ok(warn !== undefined, 'doctor names it');
  assert.ok(warn!.text.includes('!/.claude/skills/burhan-story/SKILL.md'));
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
  const noRoot = repo({ gitignore: null });
  writeFileSync(join(noRoot, '.git', 'info', 'exclude'), '.claude/skills/\n');
  await init(noRoot, '--apply');
  const w = runChecks(noRoot, probe).find((c) => c.status === 'warn' && c.text.startsWith('git ignores setup files, and this project has no root .gitignore'));
  assert.ok(w !== undefined, 'with no root .gitignore doctor says burhan cannot add to one');
});

test('the block functions: add, extend, remove, and refuse a block they cannot read', () => {
  const text = '# a\nb/\n';
  const one = withBlock('.gitignore', text, ['!/x/', '/x/*', '!/x/f'])!;
  assert.equal(one, `${text}${BLOCK_START}\n!/x/\n/x/*\n!/x/f\n${BLOCK_END}\n`);
  assert.equal(withBlock('.gitignore', one, ['!/x/', '/x/*', '!/x/f']), null, 'nothing to add');
  assert.equal(withBlock('.gitignore', one, []), null);
  assert.equal(withBlock('.gitignore', text, []), null, 'no block is made for no line');
  const more = withBlock('.gitignore', one, ['!/x/', '/x/*', '!/x/g', '!/x/g'])!;
  assert.deepEqual(blockLinesOf('.gitignore', more), ['!/x/', '/x/*', '!/x/f', '!/x/g']);
  assert.equal(withoutBlock('.gitignore', more), text);
  assert.equal(withoutBlock('.gitignore', text), null);
  assert.equal(withBlock('.gitignore', '', ['!/a'])!, `${BLOCK_START}\n!/a\n${BLOCK_END}\n`);
  for (const bad of [`${BLOCK_START}\n!/a\n`, `${BLOCK_END}\n`, `${BLOCK_END}\n${BLOCK_START}\n`, `${BLOCK_START}\n${BLOCK_END}\n${BLOCK_START}\n${BLOCK_END}\n`]) {
    assert.throws(() => withBlock('.gitignore', bad, ['!/a']), /burhan block that is not one start line followed by one end line/);
    assert.throws(() => withoutBlock('.gitignore', bad), /burhan block/);
  }
});
