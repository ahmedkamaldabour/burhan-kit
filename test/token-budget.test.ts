import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { footprintRows, type FootprintRow } from '../src/lib/footprint.js';
import { parseEvent } from '../src/hooks/core/lib.mjs';
import { loadHookConfig } from '../src/hooks/core/config.mjs';
import { sessionStartLines } from '../src/hooks/core/session-gates.mjs';
import { run } from '../src/hooks/main.mjs';
import { installedProject } from './footprint-fixture.js';
import { tmpDir } from './helpers.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const GATES = readFileSync(join(root, 'kit/hooks/core/gates.txt'), 'utf8');
const CORE = readFileSync(join(root, 'kit/WORKFLOW.md'), 'utf8').replace(/\s+/g, ' ');

/** The byte budgets of the three costs paid again and again (item 034 AC-02): the measured size after the cuts of item 034, rounded up to the next 100 bytes.
 *  Raise one only on purpose, with the plan of the item that grows it. The session start grew by 70 B in item 034 itself: the gates' class B sentence came back (review finding 4). */
const BUDGET = { everyRequest: 15200, sessionStart: 1970, perPrompt: 700 };

const sum = (rows: FootprintRow[]): number => rows.reduce((n, r) => n + r.bytes, 0);
const named = (rows: FootprintRow[]): string => rows.map((r) => `${r.what}: ${r.bytes} B`).join('; ');
const sessionCtx = (dir: string, session = '') => ({ ev: parseEvent(JSON.stringify({ event: 'session_start', project_dir: dir, ...(session === '' ? {} : { session }) }))!, cfg: loadHookConfig(dir, process.env), project: dir, env: process.env });

test('the always-loaded block, the session start and the per-prompt router text stay within their byte budgets, and a text that grew is named (AC-02)', async () => {
  const rows = footprintRows(await installedProject());
  const every = rows.filter((r) => r.paid === 'every request');
  const start = rows.filter((r) => r.what.startsWith('session start:'));
  const prompt = rows.filter((r) => r.paid === 'per prompt');
  assert.ok(sum(every) <= BUDGET.everyRequest, `the always-loaded block is ${sum(every)} B, over its budget of ${BUDGET.everyRequest} B: ${named(every)}`);
  assert.ok(sum(start) <= BUDGET.sessionStart, `the session start is ${sum(start)} B, over its budget of ${BUDGET.sessionStart} B: ${named(start)}`);
  assert.ok(sum(prompt) <= BUDGET.perPrompt, `the per-prompt router text is ${sum(prompt)} B, over its budget of ${BUDGET.perPrompt} B: ${named(prompt)}`);
});

test('the gates keep only what a session needs back after a compaction: about 1.3 KB, no line that the core already says (AC-04, AC-09)', () => {
  assert.ok(Buffer.byteLength(GATES, 'utf8') <= 1370, `gates.txt is ${Buffer.byteLength(GATES, 'utf8')} B`);
  for (const gone of ['ROUTE FIRST', 'DISCOVER BEFORE ASKING', 'READ-ONLY:', 'TEST FIRST', 'PHASE DETAIL', 'NO UNVERIFIED CLAIMS', 'ASK WHO VERIFIES', 'COMMIT CHECKPOINT']) assert.ok(!GATES.includes(gone), `${gone} is cut`);
  // Where each cut rule still lives: the core, which Claude Code loads with every request and keeps through a compaction.
  for (const kept of ['type + scope + one-line reason', 'Scope escalators', 'Discover before asking', 'no application code is modified', 'Smallest change, test-first',
    'Invoke the burhan skill of each phase before acting', 'No unverified claims.', 'Verification — ask who performs it.', 'Commit checkpoint — show, then ask.',
    'a gate in this flow — not the agent\'s permission', 'reply like: 1a 2b', 'Never silently fix a discovery']) assert.ok(CORE.includes(kept), `the core still says: ${kept}`);
  for (const value of ['{{DOCS_DIR}}', '{{CHECK_CMD}}', '{{STATE_FILE}}', '{{MODE}}', '{{CHAT_LANGUAGE}}']) assert.ok(GATES.includes(value), `the gates carry ${value}`);
  // The core never names class B: after a compaction in auto mode only the gates say which problem stops the build (review finding 4).
  assert.match(GATES, /Brakes stop only for a problem that needs a decision \(class B\)/);
});

test('the session start is the same bytes for the same state, and the gates come first and depend on the config only (AC-06)', async () => {
  const a = await installedProject();
  const b = await installedProject();
  writeFileSync(join(b, '.burhan/local/PROGRESS.md'), '# State\n\n## Now\n### 007-other\n- **Route:** bug / bounded\n- **Mode:** auto\n\n## Waiting on you\n- nothing\n');
  const once = sessionStartLines(sessionCtx(a));
  assert.deepEqual(sessionStartLines(sessionCtx(a)), once, 'read twice, the same text');
  assert.match(once[0]!, /^⚑ WORKFLOW GATES/);
  assert.equal(sessionStartLines(sessionCtx(b))[0]!.replace('MODE: auto', 'MODE: step'), once[0], 'another state changes the gates only through the mode value');
  assert.doesNotMatch(once[0]!, /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b/, 'no date or time in the gates (a date in the state file is state)');
  const store = tmpDir('burhan-budget-store-');
  const hook = async (): Promise<string> => (await run(['core', 'session-gates'], JSON.stringify({ event: 'session_start', project_dir: a, session: 'S1' }), { ...process.env, WF_EVIDENCE_DIR: store })).stdout;
  assert.equal(await hook(), await hook(), 'two starts of the same session, the same bytes');
});
