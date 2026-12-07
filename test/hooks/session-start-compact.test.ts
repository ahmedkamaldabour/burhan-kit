import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../../src/hooks/main.mjs';
import { markSkillTold, rememberedPhaseSkills, rememberedSkills, rememberPhaseSkills, rememberSkills, skillTold } from '../../src/hooks/core/store.mjs';
import { cli, projectWithItem, setPlanStatus } from '../item-fixture.js';
import { tmpDir } from '../helpers.js';

const SESSION = 'S1';
async function setup(): Promise<{ dir: string; store: string; env: NodeJS.ProcessEnv }> {
  const dir = await projectWithItem();
  const store = tmpDir('burhan-compact-store-');
  writeFileSync(join(dir, '.burhan/workflow.config'), ['WF_DOCS_DIR=.burhan/work', 'WF_STATE_FILE=.burhan/local/PROGRESS.md', "WF_CODE_REGEX='[.]ts$'", "WF_TEST_REGEX='[.]test[.]ts$'", ''].join('\n'));
  return { dir, store, env: { ...process.env, WF_EVIDENCE_DIR: store } };
}
const start = async (c: { dir: string; env: NodeJS.ProcessEnv }, source: string): Promise<string> => {
  const r = await run(['core', 'session-gates'], JSON.stringify({ event: 'session_start', project_dir: c.dir, session: SESSION, source }), c.env);
  return (JSON.parse(r.stdout) as { message: string }).message;
};
const preEdit = async (c: { dir: string; env: NodeJS.ProcessEnv }, file: string): Promise<string> =>
  (await run(['core', 'pre-edit-skill'], JSON.stringify({ event: 'pre_edit', project_dir: c.dir, session: SESSION, file: join(c.dir, file), turn: { skills_used: [], assistant_text: '' } }), c.env)).stdout;

test('a session start after a compaction forgets the skill lines told and the skills used; any other start keeps them (AC-04)', async () => {
  const c = await setup();
  const fill = (): void => {
    markSkillTold(c.dir, SESSION, 'foo', 'burhan-build', c.env);
    rememberSkills(c.dir, SESSION, 'foo', ['burhan-build'], c.env);
    rememberPhaseSkills(c.dir, SESSION, 'foo', ['burhan-plan'], c.env);
  };
  fill();
  for (const source of ['startup', 'resume', 'clear', '']) {
    await start(c, source);
    assert.equal(skillTold(c.dir, SESSION, 'foo', 'burhan-build', c.env), true, source);
    assert.deepEqual(rememberedSkills(c.dir, SESSION, 'foo', c.env), ['burhan-build'], source);
    assert.deepEqual(rememberedPhaseSkills(c.dir, SESSION, 'foo', c.env), ['burhan-plan'], source);
  }
  await start(c, 'compact');
  assert.equal(skillTold(c.dir, SESSION, 'foo', 'burhan-build', c.env), false);
  assert.deepEqual(rememberedSkills(c.dir, SESSION, 'foo', c.env), []);
  assert.deepEqual(rememberedPhaseSkills(c.dir, SESSION, 'foo', c.env), []);
});

test('after a compaction the pre-write skill line is given again, once (AC-04)', async () => {
  const c = await setup();
  setPlanStatus(c.dir, 'Approved');
  assert.match(await preEdit(c, 'src/a.ts'), /Skill \(build\): invoke/);
  assert.equal(await preEdit(c, 'src/a.ts'), '', 'told once per session and item');
  await start(c, 'resume');
  assert.equal(await preEdit(c, 'src/a.ts'), '', 'a resume keeps the memory');
  await start(c, 'compact');
  assert.match(await preEdit(c, 'src/a.ts'), /Skill \(build\): invoke/, 'given again after the compaction');
  assert.equal(await preEdit(c, 'src/a.ts'), '');
});

test('session start prints the first lines of burhan guide for the linked item, the same stage, authorization and next step (AC-04)', async () => {
  const c = await setup();
  for (const status of ['Draft', 'Approved']) {
    setPlanStatus(c.dir, status);
    const guide = (await cli(c.dir, ['guide', 'foo'])).out.split('\n');
    const pick = (prefix: string): string => guide.find((l) => l.startsWith(prefix)) ?? `<no ${prefix}>`;
    for (const source of ['startup', 'compact']) {
      const out = await start(c, source);
      assert.ok(out.includes(`⚑ GUIDE for foo (the first lines of burhan guide foo; run it for the rest):\n${pick('stage: ')}\n${pick('code edits: ')}\n${pick('next: ')}`), `${status} / ${source}:\n${out}`);
    }
  }
});

test('session start prints no guide lines when no item applies or the item has no files (AC-04)', async () => {
  const c = await setup();
  writeFileSync(join(c.dir, '.burhan/local/PROGRESS.md'), '# State\n\n## Now\n### foo\n- **Route:** feature / architectural\n### bar\n- **Route:** feature / bounded\n\n## Waiting on you\n- nothing\n');
  assert.doesNotMatch(await start(c, 'startup'), /GUIDE for/, 'two blocks, no link');
  writeFileSync(join(c.dir, '.burhan/local/PROGRESS.md'), '# State\n\n## Now\n### baz\n- **Route:** feature / bounded\n\n## Waiting on you\n- nothing\n');
  assert.doesNotMatch(await start(c, 'startup'), /GUIDE for/, 'an item with no files');
});

test('the Claude Code adapter tells the core of a compaction, and only of it; a compaction through the whole hook clears the memory (AC-04)', async () => {
  const payload = (source: string): string => JSON.stringify({ session_id: SESSION, transcript_path: 'T', cwd: '/proj', hook_event_name: 'SessionStart', source });
  for (const source of ['startup', 'resume', 'clear', 'compact']) {
    const event = JSON.parse((await run(['claude', 'normalize'], payload(source), { ...process.env, CLAUDE_PROJECT_DIR: '/proj' })).stdout) as Record<string, unknown>;
    assert.equal(event.event, 'session_start');
    assert.equal(event.source, source === 'compact' ? 'compact' : undefined, source);
  }
  const c = await setup();
  markSkillTold(c.dir, SESSION, 'foo', 'burhan-build', c.env);
  const out = (await run(['claude', 'hook', 'session-gates'], payload('compact'), { ...c.env, CLAUDE_PROJECT_DIR: c.dir })).stdout;
  assert.match(out, /"hookEventName":"SessionStart"/);
  assert.equal(skillTold(c.dir, SESSION, 'foo', 'burhan-build', c.env), false);
});
