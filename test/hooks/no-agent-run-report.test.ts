import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../../src/hooks/main.mjs';
import { projectWithItem } from '../item-fixture.js';
import { tmpDir } from '../helpers.js';

const SESSION = 'S1';
async function setup(): Promise<{ dir: string; store: string }> {
  const dir = await projectWithItem();
  const store = tmpDir('burhan-no-report-store-');
  writeFileSync(join(dir, '.burhan/workflow.config'), ['WF_DOCS_DIR=.burhan/work', 'WF_STATE_FILE=.burhan/local/PROGRESS.md', `WF_EVIDENCE_DIR='${store}'`, "WF_CODE_REGEX='[.]ts$'", 'WF_ITEM_CONTRACT=on', ''].join('\n'));
  return { dir, store };
}
const env = (store: string): NodeJS.ProcessEnv => ({ ...process.env, WF_EVIDENCE_DIR: store });
const audit = async (c: { dir: string; store: string }, shell: string[]): Promise<string> =>
  (await run(['core', 'turn-audit'], JSON.stringify({ event: 'turn_end', session: SESSION, project_dir: c.dir, turn: { files_created: [], files_edited: [], shell_commands: shell, skills_used: [], assistant_text: 'saved', steps: [] } }), env(c.store))).stdout;
const prompt = async (c: { dir: string; store: string }, text: string): Promise<void> => {
  await run(['core', 'prompt-router'], JSON.stringify({ event: 'prompt', session: SESSION, project_dir: c.dir, prompt: text }), env(c.store));
};
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [e.name]));

const COMMANDS = [
  'node dist/cli.js approve plan foo --by dev-dabour',
  'burhan approve story foo --by dev-dabour',
  'npx burhan-kit approve qc foo --by dev-dabour',
  'node dist/cli.js deviation resolve foo 1 --approved --by dev-dabour',
  'node dist/cli.js finding decide foo 3 --fixed unit:1 --by dev-dabour',
  'node dist/cli.js finding decide foo --said "fix the first and accept the second" --by dev-dabour --entry "1 fixed unit:1" --entry "2 accepted a reason of several words"',
  'burhan finding decide foo --said "fix 1; accept 2" --by dev-dabour --entry "3 discovery d.md | the code is outside this item"',
  'burhan finding discover foo --by dev-dabour',
];

// Item 032 (owner 2026-12-05, Q-1 a): an approve, a deviation resolve and a finding decide run with --by are named at turn end again, by the command alone,
// with no word list; the removed wording of 2026-11-23 stays gone, and a finding discover is not named.
test('an approve, a deviation resolve and a finding decide (one or many) run with --by are named whatever the owner wrote, with no word list; a finding discover is not (AC-08, item 032 AC-02)', async () => {
  const c = await setup();
  for (const said of ['continue with the build', 'yes', 'موافق', 'ايوة', 'all recommendations', 'no']) {
    await prompt(c, said);
    for (const cmd of COMMANDS) {
      const out = await audit(c, [cmd]);
      assert.doesNotMatch(out, /APPROVAL|FINDING DECISION|approval wording|decision wording|agent-run/, `${said} / ${cmd}`);
      if (cmd.includes('finding discover')) assert.doesNotMatch(out, /OWNER DECISION/, `${said} / ${cmd}`);
      else assert.match(out, /OWNER DECISION: this turn ran `burhan (approve (plan|story|qc)|deviation resolve|finding decide)` for foo with --by dev-dabour\./, `${said} / ${cmd}`);
    }
  }
});

test('the prompt hook keeps no approval-word or decision-word file any more (AC-08)', async () => {
  const c = await setup();
  await prompt(c, 'yes approve it, fix it');
  await audit(c, [COMMANDS[0]!]);
  assert.deepEqual(files(c.store).filter((n) => /approvalword|decisionword/.test(n)), []);
});
