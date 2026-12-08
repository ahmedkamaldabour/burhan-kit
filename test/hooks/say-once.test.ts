import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../../src/hooks/main.mjs';
import { projectWithItem, setPlanStatus } from '../item-fixture.js';
import { tmpDir } from '../helpers.js';

const SESSION = 'S1';
interface C { dir: string; env: NodeJS.ProcessEnv }
async function setup(): Promise<C> {
  const dir = await projectWithItem();
  writeFileSync(join(dir, '.burhan/workflow.config'), ['WF_DOCS_DIR=.burhan/work', 'WF_STATE_FILE=.burhan/local/PROGRESS.md', "WF_CODE_REGEX='[.]ts$'", "WF_TEST_REGEX='[.]test[.]ts$'",
    "WF_SENSITIVE_REGEX='^src/auth/'", "WF_SENSITIVE_NOTE='SENSITIVE: re-read visibility'", ''].join('\n'));
  return { dir, env: { ...process.env, WF_EVIDENCE_DIR: tmpDir('burhan-say-once-store-') } };
}
const message = (stdout: string): string => (stdout === '' ? '' : (JSON.parse(stdout) as { message: string }).message);
const prompt = async (c: C, text: string, session: string | null = SESSION): Promise<string> =>
  message((await run(['core', 'prompt-router'], JSON.stringify({ event: 'prompt', project_dir: c.dir, prompt: text, ...(session === null ? {} : { session }) }), c.env)).stdout);
const edit = async (c: C, file: string, o: { session?: string | null; agent?: string } = {}): Promise<string> => {
  const session = o.session === undefined ? SESSION : o.session;
  return message((await run(['core', 'post-edit-reminder'], JSON.stringify({ event: 'post_edit', project_dir: c.dir, file: join(c.dir, file), ...(session === null ? {} : { session }), ...(o.agent === undefined ? {} : { agent_id: o.agent }) }), c.env)).stdout);
};
const start = async (c: C, source: string): Promise<void> => {
  await run(['core', 'session-gates'], JSON.stringify({ event: 'session_start', project_dir: c.dir, session: SESSION, source }), c.env);
};

test('the skill line of the router is said once per session, item and phase; a prompt with nothing new adds no text (AC-03)', async () => {
  const c = await setup();
  assert.match(await prompt(c, 'continue'), /⚑ Skill \(story\): invoke burhan-story/);
  assert.equal(await prompt(c, 'continue'), '', 'the same phase again: nothing new, no text');
  assert.equal(await prompt(c, 'ok, go on'), '');
  const words = await prompt(c, 'the upload is broken');
  assert.match(words, /⚑ Router — before acting:\n• Bug →/, 'the router lines still follow the words of each prompt');
  assert.doesNotMatch(words, /⚑ Skill \(/);
  setPlanStatus(c.dir, 'Approved');
  assert.match(await prompt(c, 'continue'), /⚑ Skill \(build\): invoke burhan-build/, 'a new phase is said once');
  assert.equal(await prompt(c, 'continue'), '');
});

test('after a compaction the skill line and the test-first reminder are said again, once; a resume keeps the memory (AC-03)', async () => {
  const c = await setup();
  setPlanStatus(c.dir, 'In progress');
  assert.match(await prompt(c, 'continue'), /Skill \(build\)/);
  assert.match(await edit(c, 'src/a.ts'), /failing test written FIRST/);
  await start(c, 'resume');
  assert.equal(await prompt(c, 'continue'), '');
  assert.equal(await edit(c, 'src/b.ts'), '');
  await start(c, 'compact');
  assert.match(await prompt(c, 'continue'), /Skill \(build\)/);
  assert.match(await edit(c, 'src/b.ts'), /failing test written FIRST/);
  assert.equal(await prompt(c, 'continue'), '');
  assert.equal(await edit(c, 'src/c.ts'), '');
});

test('the test-first reminder comes with the first code edit of the session and item only; a subagent gets its own first one (AC-03)', async () => {
  const c = await setup();
  assert.match(await edit(c, 'src/a.ts'), /^Code changed — was the failing test written FIRST\?/);
  assert.equal(await edit(c, 'src/a.ts'), '', 'the same file again');
  assert.equal(await edit(c, 'src/b.ts'), '', 'another code file of the same item');
  assert.equal(await edit(c, 'src/a.test.ts'), '', 'a test file never gets it');
  assert.match(await edit(c, 'src/a.ts', { agent: 'agent-1' }), /failing test written FIRST/, 'a subagent has its own context: its first code edit gets it');
  assert.equal(await edit(c, 'src/b.ts', { agent: 'agent-1' }), '');
  const sensitive = await edit(c, 'src/auth/x.ts');
  assert.equal(sensitive, 'SENSITIVE: re-read visibility', 'the sensitive-path note still comes with every edit of such a file');
  assert.equal(await edit(c, 'src/auth/x.ts'), 'SENSITIVE: re-read visibility');
});

test('without a session id nothing is remembered: the line and the reminder come every time, as before (AC-03)', async () => {
  const c = await setup();
  for (let i = 0; i < 2; i++) {
    assert.match(await prompt(c, 'continue', null), /Skill \(story\)/);
    assert.match(await edit(c, 'src/a.ts', { session: null }), /failing test written FIRST/);
  }
});

test('through the Claude adapter a subagent gets its own test-first reminder and does not use up the main session one (review finding 3)', async () => {
  const c = await setup();
  const claudeEdit = async (file: string, agent?: string): Promise<string> => {
    const payload = { session_id: SESSION, transcript_path: '/nonexistent', cwd: c.dir, hook_event_name: 'PostToolUse', tool_name: 'Edit',
      tool_input: { file_path: join(c.dir, file) }, tool_response: { filePath: join(c.dir, file) }, ...(agent === undefined ? {} : { agent_id: agent }) };
    return (await run(['claude', 'hook', 'post-edit-reminder'], JSON.stringify(payload), { ...c.env, CLAUDE_PROJECT_DIR: c.dir })).stdout;
  };
  assert.match(await claudeEdit('src/a.ts', 'ag1'), /failing test written FIRST/, 'the subagent edits first: its own reminder');
  assert.equal(await claudeEdit('src/b.ts', 'ag1'), '');
  assert.match(await claudeEdit('src/a.ts'), /failing test written FIRST/, 'the main session still gets its own');
  assert.equal(await claudeEdit('src/b.ts'), '');
  assert.match(await claudeEdit('src/c.ts', 'ag2'), /failing test written FIRST/, 'another subagent gets its own');
});
