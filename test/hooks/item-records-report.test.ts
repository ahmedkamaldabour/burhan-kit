import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../../src/hooks/main.mjs';
import { readLedger } from '../../src/lib/evidence.js';
import { cli, planFile, projectWithItem, read, write } from '../item-fixture.js';
import { BY, RECORD, reviewFile } from '../findings-fixture.js';
import { tmpDir } from '../helpers.js';

const SESSION = 'S1';
async function setup(): Promise<{ dir: string; store: string }> {
  const dir = await projectWithItem();
  const store = tmpDir('burhan-item-records-');
  writeFileSync(join(dir, '.burhan/workflow.config'), ['WF_DOCS_DIR=.burhan/work', 'WF_STATE_FILE=.burhan/local/PROGRESS.md', `WF_EVIDENCE_DIR='${store}'`, "WF_CODE_REGEX='[.]ts$'", "WF_EVIDENCE_REGEX='npm test'", ''].join('\n'));
  return { dir, store };
}
const audit = async (c: { dir: string; store: string }, o: { edited?: string[]; steps?: unknown[]; turn?: string }): Promise<string> =>
  (await run(['core', 'turn-audit'], JSON.stringify({ event: 'turn_end', session: SESSION, turn_id: o.turn ?? 'T1', project_dir: c.dir, turn: { files_created: [], files_edited: (o.edited ?? []).map((f) => join(c.dir, f)), shell_commands: [], skills_used: [], assistant_text: 'saved', steps: o.steps ?? [] } }), { ...process.env, WF_EVIDENCE_DIR: c.store })).stdout;
const message = (out: string): string => (out === '' ? '' : (JSON.parse(out) as { message: string }).message);

test('a turn that leaves the session item\'s files holding a problem every step refuses gets one ITEM RECORDS report naming it (AC-11)', async () => {
  const c = await setup();
  await cli(c.dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY, '--text', RECORD]);
  write(reviewFile(c.dir), `${read(reviewFile(c.dir))}\n### Findings\n\n### Findings\n\n| # | Severity | Finding (file:line) | Decision | Pointer or reason | Decided by |\n|---|---|---|---|---|---|\n| 1 | Minor | src/a.ts:1 a |  |  |  |\n`);
  const out = message(await audit(c, { edited: ['.burhan/work/foo/reviews/foo-review.md'] }));
  const reports = out.split('\n').filter((l) => l.startsWith('⚠ ITEM RECORDS'));
  assert.equal(reports.length, 1, out);
  assert.match(reports[0]!, /^⚠ ITEM RECORDS: the files of foo hold 1 problem the next burhan step refuses: reviews\/foo-review\.md:\d+ a second Findings heading in review Sub-unit 1 \(the first is line \d+\): delete this heading/);
  assert.match(reports[0]!, /burhan item check foo lists them all, each with what puts it right\. A report only: no hook blocks\.$/);
  assert.doesNotMatch(reports[0]!, /finding #1 .* has no decision/, 'what waits for the finish is not reported at each turn');
});

test('no report when the turn did not write into the item folder, or the folder holds nothing every step refuses (AC-11)', async () => {
  const c = await setup();
  write(planFile(c.dir), read(planFile(c.dir)).replace('- **Overall status:** Draft', '- **Overall status:** Draft\n- **Overall status:** Draft'));
  assert.doesNotMatch(message(await audit(c, { edited: ['src/a.ts'] })), /ITEM RECORDS/, 'a code edit only: the folder was not written');
  assert.match(message(await audit(c, { edited: ['.burhan/work/foo/foo-implementation-plan.md'] })), /ITEM RECORDS: the files of foo hold 1 problem the next burhan step refuses: foo-implementation-plan\.md:\d+ a second "- \*\*Overall status:\*\*" line/);
  write(planFile(c.dir), read(planFile(c.dir)).replace('- **Overall status:** Draft\n- **Overall status:** Draft', '- **Overall status:** Draft'));
  assert.doesNotMatch(message(await audit(c, { edited: ['.burhan/work/foo/foo-implementation-plan.md'] })), /ITEM RECORDS/);
});

test('a piped test run is recorded in the ledger as result unknown, never as a pass or a failure; an unpiped one keeps its result (AC-12)', async () => {
  const c = await setup();
  const steps = [
    { kind: 'cmd', seq: 1, cmd: 'npm test 2>&1 | tail -5', exit: 0, status: 'ok' },
    { kind: 'cmd', seq: 2, cmd: 'npm test | grep fail', exit: 1, status: 'failed' },
    { kind: 'cmd', seq: 3, cmd: 'npm test', exit: 1, status: 'failed' },
    { kind: 'cmd', seq: 4, cmd: 'npm test || true', exit: 0, status: 'ok' },
  ];
  await audit(c, { steps });
  const recs = readLedger(c.dir, { ...process.env, WF_EVIDENCE_DIR: c.store }).filter((r) => r.kind === 'cmd');
  assert.deepEqual(recs.map((r) => [r.cmd, r.exit, r.status]), [['npm test 2>&1 | tail -5', 0, 'unknown'], ['npm test | grep fail', 1, 'unknown'], ['npm test', 1, 'failed'], ['npm test || true', 0, 'ok']]);
  const shown = await cli(c.dir, ['evidence', '--item', 'foo']);
  assert.match(shown.out, /cmd {2}exit 0 {2}unknown {2}npm test 2>&1 \| tail -5 {2}\(pipeline: exit is the last command's\)/);
});
