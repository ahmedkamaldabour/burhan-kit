import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gateChecklist } from '../src/hooks/core/item-audit.mjs';
import { projectKey } from '../src/lib/evidence.js';
import { cli, itemDir, planFile, projectWithItem, read, STATE, storyFile, write } from './item-fixture.js';
import { addFinding, addQc, BY, finishable, OWNER, qcDecided, qcFile, RECORD, reviewFile } from './findings-fixture.js';
import { tmpDir } from './helpers.js';

const savedState = process.env.XDG_STATE_HOME;
afterEach(() => { if (savedState === undefined) delete process.env.XDG_STATE_HOME; else process.env.XDG_STATE_HOME = savedState; });

const finish = (dir: string, ...more: string[]) => cli(dir, ['item', 'finish', 'foo', ...more]);
const box = (dir: string, start: string): string => read(planFile(dir)).split('\n').find((l) => l.startsWith(start)) ?? '';
const setBox = (dir: string, start: string, to: string): void => write(planFile(dir), read(planFile(dir)).split('\n').map((l) => (l.startsWith(start) ? to : l)).join('\n'));
/** The item finished with stated evidence and closed in the state file's eyes: what `approve qc` and `state close` meet. */
async function completed(): Promise<string> {
  const dir = await projectWithItem();
  await finishable(dir);
  const r = await finish(dir, '--evidence', 'npm test: pass, shown in the test');
  if (r.code !== 0) throw new Error(`finish failed: ${r.err}`);
  return dir;
}

test('a ticked box is checked against its record at every step: a box ticked by hand without one refuses gate tick and item finish, and item check names it (AC-07, AC-01)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  setBox(dir, '- [ ] Close-out', '- [x] Close-out in the state file'); // ticked by hand, no evidence after it
  setBox(dir, '- [x] Real verification', '- [x] Real verification performed — asked who does it → `reviews/foo-verification.md`');
  write(join(itemDir(dir), 'reviews', 'foo-verification.md'), '# gone\n'); // the verification file loses its Performed by
  const line = read(planFile(dir)).split('\n').findIndex((l) => l.startsWith('- [x] Close-out')) + 1;
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1);
  assert.match(check.out, new RegExp(`gate-record: line ${line}: the box "Close-out in the state file" is ticked with no evidence after it: burhan gate tick foo "Close-out in the state file" --evidence "<what shows it>" writes it after the box`));
  assert.match(check.out, /gate-record: line \d+: the box "Real verification performed — asked who does it →…" is ticked but the verification file has a fault: performed-by-missing: make its record true with burhan review add foo --kind verification --by "<who>"/);
  const refusals = [
    await cli(dir, ['gate', 'tick', 'foo', 'Knowledge review', '--evidence', 'none']),
    await finish(dir, '--evidence', 'by hand'),
  ];
  for (const r of refusals) {
    assert.equal(r.code, 2, r.out);
    assert.match(r.err, /the item's files do not agree with what was done \(2 problems\): foo-implementation-plan\.md gate-record: line \d+: the box "Real verification/);
    assert.match(r.err, /\(burhan item check foo lists them all, each with what puts it right\)/);
  }
  assert.match(read(planFile(dir)), /^- \*\*Overall status:\*\* In progress$/m, 'nothing was written');
});

test('every gate the route needs keeps its box: a removed box is a problem, not a gate that disappears (AC-08)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  write(planFile(dir), read(planFile(dir)).replace(/^- \[x\] Security re-read.*\n/m, ''));
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1);
  assert.match(check.out, /gate-missing: line \d+: the route feature \/ architectural needs the gate "Security re-read: authorization, record-level visibility, no secrets[^"]*" and the Gate checklist has no box for it: add the line "- \[ \] Security re-read: authorization/);
  const r = await finish(dir, '--evidence', 'by hand');
  assert.equal(r.code, 2);
  assert.match(r.err, /gate-missing/);
});

test('gate tick checks the box it ticks against the same record every step checks: QC needs the report accepted and its findings decided (AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  await addQc(dir, 'PASS');
  await qcDecided(dir);
  const early = await cli(dir, ['gate', 'tick', 'foo', 'QC / convergence']);
  assert.equal(early.code, 2);
  assert.match(early.err, /cannot tick "QC \/ convergence passed → `reviews\/foo-q": the QC report is not accepted \(the owner accepts it: burhan approve qc\)/);
  setBox(dir, '- [ ] QC', `${box(dir, '- [ ] QC').replace('- [ ]', '- [x]')}`); // ticked by hand before the acceptance
  assert.match((await cli(dir, ['item', 'check', 'foo'])).out, /gate-record: line \d+: the box "QC \/ convergence passed → `reviews\/foo-qc\.md`" is ticked but the QC report is not accepted/);
});

test('approve qc refuses while any finding of the item has no decision, a review finding a re-review replaced included (AC-04, AC-01)', async () => {
  const dir = await completed();
  await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY, '--text', RECORD]);
  await addFinding(dir, 'review:1', 'Minor', 'src/a.ts:1 found after the finish');
  await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY, '--text', RECORD]);
  await cli(dir, ['finding', 'add', 'foo', '--in', 'review:1', '--none']);
  await addQc(dir, 'PASS');
  await qcDecided(dir);
  const r = await cli(dir, ['approve', 'qc', 'foo', '--by', OWNER]);
  assert.equal(r.code, 2);
  assert.match(r.err, /cannot accept the QC: findings are not all decided: 1 without a decision \(#1 Minor\)/);
  await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:1', '--by', OWNER]);
  const ok = await cli(dir, ['approve', 'qc', 'foo', '--by', OWNER]);
  assert.equal(ok.code, 0, ok.err);
});

test('one list whichever step reads it: a pointer that no longer holds refuses gate tick, approve qc and state close with the same words item check prints (AC-01, AC-05)', async () => {
  const dir = await completed();
  await addQc(dir, 'PASS');
  await addFinding(dir, 'qc', 'Minor', 'src/a.ts:1 x');
  await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:2', '--by', OWNER]);
  const accepted = await cli(dir, ['approve', 'qc', 'foo', '--by', OWNER]);
  assert.equal(accepted.code, 0, accepted.err);
  write(qcFile(dir), read(qcFile(dir)).replace('| fixed | unit 2', '| fixed | unit 7')); // edited by hand after the acceptance
  const check = await cli(dir, ['item', 'check', 'foo']);
  const words = /finding-pointer: line \d+: finding #1 is decided fixed but the plan has no Sub-unit 7/.exec(check.out)?.[0];
  assert.ok(words !== undefined, check.out);
  write(join(dir, STATE), `# State\n\n## Now\n\n### foo\n- **Route:** feature / architectural\n\n## Waiting on you\n- nothing\n`);
  for (const args of [['gate', 'tick', 'foo', 'Knowledge review', '--evidence', 'none'], ['approve', 'qc', 'foo', '--by', OWNER], ['state', 'close', 'foo', '--outcome', 'QC PASS', '--commit', 'uncommitted', '--folder', '.burhan/work/foo']]) {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, args.join(' '));
    assert.ok(r.err.includes(words), `${args.join(' ')}: ${r.err}`);
  }
});

test('the proof the "Every completion claim" box stands on is judged again until the QC is accepted: a code edit after the last passing proof is a problem (AC-07)', async () => {
  const dir = await completed();
  writeFileSync(join(dir, '.burhan', 'workflow.config'), "WF_CODE_REGEX='[.]ts$'\nWF_EVIDENCE_REGEX='npm test'\n");
  const state = tmpDir('burhan-ledger-');
  process.env.XDG_STATE_HOME = state;
  const folder = join(state, 'burhan', 'evidence', projectKey(dir), 'S1');
  mkdirSync(folder, { recursive: true });
  const recs = [{ kind: 'cmd', ts: '2026-12-08T10:00:00Z', cmd: 'npm test', exit: 0, status: 'ok' }, { kind: 'edit', ts: '2026-12-08T10:05:00Z', file: 'src/a.ts' }];
  writeFileSync(join(folder, 'T1.jsonl'), recs.map((r, i) => JSON.stringify({ agent: 'claude', session: 'S1', turn: 'T1', seq: i + 1, item: 'foo', project: dir, ...r })).join('\n') + '\n');
  await addQc(dir, 'PASS');
  await qcDecided(dir);
  const r = await cli(dir, ['approve', 'qc', 'foo', '--by', OWNER]);
  assert.equal(r.code, 2);
  assert.match(r.err, /proof-missing: line \d+: the box "Every completion claim backed by shown command output" is ticked but no passing proof after the last code edit \(src\/a\.ts\) is in the evidence ledger: burhan verify foo -- <proof command> records one/);
  writeFileSync(join(folder, 'T2.jsonl'), `${JSON.stringify({ agent: 'claude', session: 'S1', turn: 'T2', seq: 1, item: 'foo', project: dir, kind: 'cmd', ts: '2026-12-08T10:10:00Z', cmd: 'npm test', exit: 0, status: 'ok' })}\n`);
  const ok = await cli(dir, ['approve', 'qc', 'foo', '--by', OWNER]);
  assert.equal(ok.code, 0, ok.err);
});

test('status names each open item whose files hold a problem, on stderr; a closed item is checked only when asked (AC-01, AC-13)', async () => {
  const dir = await projectWithItem();
  write(storyFile(dir), read(storyFile(dir)).replace('- **Status:** Draft', '- **Status:** Draft\n- **Status:** Draft'));
  const r = await cli(dir, ['status']);
  assert.equal(r.code, 0);
  assert.match(r.err, /^status: foo has 1 problem in its files; the first: foo-story\.md story-status-twice: line \d+: a second "- \*\*Status:\*\*" line .*\(burhan item check foo lists them all\)$/m);
  assert.doesNotMatch(r.out, /story-status-twice/, 'the index on stdout is unchanged');
  const done = await completed();
  write(reviewFile(done), read(reviewFile(done)).replace('- **Diff:** working tree', 'no record'));
  write(planFile(done), read(planFile(done)).replace(/^- \[ \] (QC|Knowledge review|Close-out)(.*)$/gm, '- [x] $1$2 — not needed: closed in the test'));
  write(join(itemDir(done), 'reviews', 'foo-qc.md'), `# QC — foo\n- **Contract:** 1\n- **Performed by:** ${BY}\n- **Verdict:** PASS\n- **Accepted by:** ${OWNER} · 2026-12-08\n${RECORD}\n\n## Findings\n\nNo findings.\n`);
  const closed = await cli(done, ['status']);
  assert.doesNotMatch(closed.err, /status: foo/, 'QC PASS: closed, so status does not read it');
  assert.equal((await cli(done, ['item', 'check', 'foo'])).code, 1, 'asked by name, it is checked');
});

test('a box ticked by hand with no evidence is put right by the command item check names: gate tick --evidence writes the evidence after it, still refuses on any other problem, and a box with its evidence stays as it is (036 review #10; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  setBox(dir, '- [ ] Close-out', '- [x] Close-out in the state file'); // ticked by hand, no evidence after it
  const line = read(planFile(dir)).split('\n').findIndex((l) => l.startsWith('- [x] Close-out')) + 1;
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1);
  assert.match(check.out, new RegExp(`gate-record: line ${line}: the box "Close-out in the state file" is ticked with no evidence after it: burhan gate tick foo "Close-out in the state file" --evidence "<what shows it>" writes it after the box`));
  const verification = join(itemDir(dir), 'reviews', 'foo-verification.md');
  const kept = read(verification);
  write(verification, '# gone\n'); // another problem: the repair is still refused
  const refused = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'closed in the state file']);
  assert.equal(refused.code, 2, refused.out);
  assert.match(refused.err, /the item's files do not agree with what was done \(1 problem\): foo-implementation-plan\.md gate-record: line \d+: the box "Real verification/);
  assert.equal(box(dir, '- [x] Close-out'), '- [x] Close-out in the state file', 'nothing was written');
  write(verification, kept);
  const repaired = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'closed in the state file']);
  assert.equal(repaired.code, 0, repaired.err);
  assert.equal(box(dir, '- [x] Close-out'), '- [x] Close-out in the state file — closed in the state file');
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
  assert.match(after.out, /^item check: ok — foo/m);
  const again = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'other words']);
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /gate tick: already ticked: Close-out in the state file — closed in the state file/);
  assert.equal(box(dir, '- [x] Close-out'), '- [x] Close-out in the state file — closed in the state file', 'a box with its evidence is not written again');
});

test('the evidence of a box is what follows the gate\'s own text: a ticked box whose words differ from the gate\'s text is named, never read for evidence (036 review #11; AC-07)', async () => {
  const dir = await projectWithItem();
  await cli(dir, ['approve', 'story', 'foo', '--by', OWNER]);
  await cli(dir, ['approve', 'plan', 'foo', '--by', OWNER]);
  const own = box(dir, '- [ ] Plan re-validated').replace('- [ ] ', '');
  setBox(dir, '- [ ] Plan re-validated', '- [x] Plan re-validated against current code — only what `burhan changed --item foo` lists'); // the gate's own words after " — "
  const line = read(planFile(dir)).split('\n').findIndex((l) => l.startsWith('- [x] Plan re-validated')) + 1;
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out);
  assert.ok(check.out.includes(`gate-record: line ${line}: the box "Plan re-validated against current code — only wha…" is ticked but its words differ from the gate's text: burhan gate tick foo "Plan re-validated against current code" --evidence "<what shows it>" writes the line as "- [x] ${own} — <evidence>"`), check.out);
  setBox(dir, '- [x] Plan re-validated', '- [x] Plan re-validated: no change since abc1234');
  assert.match((await cli(dir, ['item', 'check', 'foo'])).out, /gate-record: line \d+: the box "Plan re-validated: no change since abc1234" is ticked but its words differ from the gate's text/);
  setBox(dir, '- [x] Plan re-validated', `- [x] ${own} — no change since abc1234`);
  const ok = await cli(dir, ['item', 'check', 'foo']);
  assert.doesNotMatch(ok.out, /Plan re-validated/, ok.out);
});

test('a first tick of a box whose words differ from the gate\'s text writes the gate\'s own line with the evidence, and keeps the old words after it: no message asks for a hand edit (036 review #18; AC-07)', async () => {
  const dir = await projectWithItem();
  await cli(dir, ['approve', 'story', 'foo', '--by', OWNER]);
  await cli(dir, ['approve', 'plan', 'foo', '--by', OWNER]);
  const own = box(dir, '- [ ] Plan re-validated').replace('- [ ] ', '');
  setBox(dir, '- [ ] Plan re-validated', '- [ ] Plan re-validated against current code');
  const r = await cli(dir, ['gate', 'tick', 'foo', 'Plan re-validated', '--evidence', 'no change since abc1234']);
  assert.equal(r.code, 0, r.err);
  const written = `- [x] ${own} — no change since abc1234; before: Plan re-validated against current code`;
  assert.equal(box(dir, '- [x] Plan re-validated'), written);
  assert.ok(r.out.includes(`"${written}"`), r.out);
  assert.doesNotMatch((await cli(dir, ['item', 'check', 'foo'])).out, /Plan re-validated/);
});

test('no message of the kit about a gate line asks for a hand edit of the line (036 review #18)', () => {
  for (const file of ['src/lib/gate-tick.ts', 'src/hooks/core/item-audit.mts']) {
    const text = read(join(process.cwd(), file));
    assert.doesNotMatch(text, /write it as "- \[|untick the box|rewrite the line/, file);
  }
});

test('a ticked box with words after the gate\'s text that are not " — <evidence>" is repaired by gate tick --evidence to the gate\'s own line: item check then reads the evidence, and a second run changes nothing (036 review #12; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  setBox(dir, '- [ ] Close-out', '- [x] Close-out in the state file (closed 2026-12-13)'); // ticked by hand, words after the gate's text
  const line = read(planFile(dir)).split('\n').findIndex((l) => l.startsWith('- [x] Close-out')) + 1;
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out);
  assert.ok(check.out.includes(`gate-record: line ${line}: the box "Close-out in the state file (closed 2026-12-13)" is ticked but what follows the gate's text is not " — <evidence>": burhan gate tick foo "Close-out in the state file" --evidence "<what shows it>" writes the line as "- [x] Close-out in the state file — <evidence>"`), check.out);
  const repaired = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'closed line written']);
  assert.equal(repaired.code, 0, repaired.err);
  assert.equal(box(dir, '- [x] Close-out'), '- [x] Close-out in the state file — closed line written; before: (closed 2026-12-13)');
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
  const again = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'again']);
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /gate tick: already ticked/);
  assert.equal(box(dir, '- [x] Close-out'), '- [x] Close-out in the state file — closed line written; before: (closed 2026-12-13)', 'no second " — " part');
});

test('a ticked box with trailing spaces, indented, is repaired to the gate\'s own line with its indentation kept, and item check reads its evidence (036 review #12; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  setBox(dir, '- [ ] Close-out', '  - [x] Close-out in the state file   ');
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /the box "Close-out in the state file" is ticked with no evidence after it: burhan gate tick foo "Close-out in the state file" --evidence/);
  const repaired = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'closed line written']);
  assert.equal(repaired.code, 0, repaired.err);
  assert.equal(box(dir, '  - [x] Close-out'), '  - [x] Close-out in the state file — closed line written');
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
});

test('a ticked box whose words differ from the gate\'s text is repaired by gate tick --evidence to the gate\'s own text with the evidence after it (036 review #12, #14; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  const own = box(dir, '- [x] Plan re-validated').replace(/^- \[x\] /, '').replace(/ — shown in the test$/, '');
  setBox(dir, '- [x] Plan re-validated', '- [x] Plan re-validated: no change since abc1234');
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out);
  assert.ok(check.out.includes(`is ticked but its words differ from the gate's text: burhan gate tick foo "Plan re-validated: no change since" --evidence "<what shows it>" writes the line as "- [x] ${own} — <evidence>"`), check.out);
  const repaired = await cli(dir, ['gate', 'tick', 'foo', 'Plan re-validated', '--evidence', 'no change since abc1234']);
  assert.equal(repaired.code, 0, repaired.err);
  assert.equal(box(dir, '- [x] Plan re-validated'), `- [x] ${own} — no change since abc1234; before: Plan re-validated: no change since abc1234`);
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
});

test('on a route that does not need the QC, a QC box ticked by hand is named with gate tick --evidence "not needed: <why>", which repairs it; a fresh tick takes it too (036 review #13; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Route:\*\* feature \/ architectural/m, '- **Route:** change / bounded'));
  const own = box(dir, '- [ ] QC').replace('- [ ] ', '');
  const before = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(before.code, 0, before.out);
  setBox(dir, '- [ ] QC', `- [x] ${own}`);
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out);
  assert.ok(check.out.includes(`or, as the route change / bounded does not need it, burhan gate tick foo "QC / convergence passed" --evidence "not needed: <why>" writes the line as "- [x] ${own} — not needed: <why>"`), check.out);
  const repaired = await cli(dir, ['gate', 'tick', 'foo', 'QC / convergence', '--evidence', 'not needed: change / bounded']);
  assert.equal(repaired.code, 0, repaired.err);
  assert.equal(box(dir, '- [x] QC'), `- [x] ${own} — not needed: change / bounded`);
  assert.equal((await cli(dir, ['item', 'check', 'foo'])).code, 0);
  setBox(dir, '- [x] QC', `- [ ] ${own}`);
  const fresh = await cli(dir, ['gate', 'tick', 'foo', 'QC / convergence', '--evidence', 'not needed: change / bounded']);
  assert.equal(fresh.code, 0, fresh.err);
  assert.equal(box(dir, '- [x] QC'), `- [x] ${own} — not needed: change / bounded`);
});

test('every message about a ticked gate line names the command that puts it right, never a hand edit of the line (036 review #14; AC-07)', async () => {
  const dir = await projectWithItem();
  const own = box(dir, '- [ ] Plan re-validated').replace('- [ ] ', '');
  setBox(dir, '- [ ] Story approved', '- [x] Story approved'); // a file-record box, its record missing
  setBox(dir, '- [ ] QC', '- [x] QC / convergence passed → `reviews/foo-qc.md`'); // a file-record box the route needs
  setBox(dir, '- [ ] Plan re-validated', '- [x] Plan re-validated: no change since abc1234'); // words that differ
  setBox(dir, '- [ ] Security re-read', '- [x] Security re-read'); // no evidence and words that differ
  setBox(dir, '- [ ] Close-out', '- [x] Close-out in the state file (closed)'); // words after the gate's text
  const check = await cli(dir, ['item', 'check', 'foo']);
  const records = check.out.split('\n').filter((l) => l.includes('gate-record:'));
  assert.equal(records.length, 5, check.out);
  for (const l of records) {
    assert.doesNotMatch(l, /untick|rewrite the line|write it as/i, l);
    assert.match(l, /burhan (approve|review add|gate tick|item set|deviation resolve)/, l);
  }
  assert.ok(records.some((l) => l.includes('the box "Story approved" is ticked but the story is not Approved in the form "Approved — <name> · YYYY-MM-DD": make its record true with burhan approve story foo --by <owner name> (the owner\'s)')), check.out);
  assert.ok(records.some((l) => l.includes('is ticked but there is no QC report: make its record true with burhan review add foo --kind qc')), check.out);
  assert.ok(!records.some((l) => l.includes('QC') && l.includes('not needed')), 'a route that needs the QC is not offered "not needed"');
  assert.ok(records.some((l) => l.includes(`writes the line as "- [x] ${own} — <evidence>"`)), check.out);
});

test('two ticked boxes with no evidence are repaired one by one: the repair of one is not refused by the other\'s gate-record problem, which gate tick also repairs; any other problem still refuses it (036 review #15; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  const security = box(dir, '- [x] Security re-read').replace(/ — shown in the test$/, '');
  const discoveries = box(dir, '- [x] Discoveries handled').replace(/ — shown in the test$/, '');
  setBox(dir, '- [x] Security re-read', security);
  setBox(dir, '- [x] Discoveries handled', discoveries);
  const lineOf = (start: string): number => read(planFile(dir)).split('\n').findIndex((l) => l.startsWith(start)) + 1;
  const before = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(before.code, 1, before.out);
  assert.equal(before.out.split('\n').filter((l) => l.includes('gate-record:')).length, 2, before.out);
  const first = await cli(dir, ['gate', 'tick', 'foo', 'Security re-read', '--evidence', 'read by the reviewer']);
  assert.equal(first.code, 0, first.err);
  assert.equal(box(dir, '- [x] Security re-read'), `${security} — read by the reviewer`);
  const middle = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(middle.code, 1, middle.out);
  const named = middle.out.split('\n').filter((l) => l.includes('gate-record:'));
  assert.equal(named.length, 1, middle.out);
  assert.match(named[0]!, new RegExp(`line ${lineOf('- [x] Discoveries handled')}: the box "Discoveries handled`));
  const verification = join(itemDir(dir), 'reviews', 'foo-verification.md');
  const kept = read(verification);
  write(verification, '# gone\n'); // a problem of another kind still refuses the repair
  const refused = await cli(dir, ['gate', 'tick', 'foo', 'Discoveries handled', '--evidence', 'none found']);
  assert.equal(refused.code, 2, refused.out);
  assert.match(refused.err, /the box "Real verification/);
  write(verification, kept);
  const second = await cli(dir, ['gate', 'tick', 'foo', 'Discoveries handled', '--evidence', 'none found']);
  assert.equal(second.code, 0, second.err);
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
});

test('the repair keeps the box\'s own words after the new evidence as "; before: <old words>" and prints the whole new line (036 review #16; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  const own = box(dir, '- [x] Security re-read').replace(/^- \[x\] /, '').replace(/ — shown in the test$/, '');
  setBox(dir, '- [x] Security re-read', '  - [x] Security re-read (Sara, payments)');
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out);
  const r = await cli(dir, ['gate', 'tick', 'foo', 'Security re-read', '--evidence', 'x']);
  assert.equal(r.code, 0, r.err);
  const written = `  - [x] ${own} — x; before: Security re-read (Sara, payments)`;
  assert.equal(box(dir, '  - [x] Security re-read'), written);
  assert.ok(r.out.includes(`"${written.trim()}"`), r.out);
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
});

test('a first tick keeps the words already written after the gate\'s text of an unticked box, after the new evidence as "; before: <words>" (036 review #19; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  const own = box(dir, '- [x] Security re-read').replace(/^- \[x\] /, '').replace(/ — shown in the test$/, '');
  setBox(dir, '- [x] Security re-read', `- [ ] ${own} — see D-3 and D-4`);
  const r = await cli(dir, ['gate', 'tick', 'foo', 'Security re-read', '--evidence', 'none open']);
  assert.equal(r.code, 0, r.err);
  const written = `- [x] ${own} — none open; before: see D-3 and D-4`;
  assert.equal(box(dir, '- [x] Security re-read'), written);
  assert.ok(r.out.includes(`"${written}"`), r.out);
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
});

test('a tick without --evidence (a box a file decides) prints the line it wrote, never a "; before:" it did not write (036 review #20; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  setBox(dir, '- [x] Plan approved', '- [ ] Plan approved — pending');
  const r = await cli(dir, ['gate', 'tick', 'foo', 'Plan approved']);
  assert.equal(r.code, 0, r.err);
  assert.equal(box(dir, '- [x] Plan approved'), '- [x] Plan approved — pending');
  assert.ok(!r.out.includes('; before:'), r.out);
});

test('gate tick and item check read the Gate checklist the same way: a "## " line inside a code fence in the checklist ends neither, and a box after it is repaired; the code block itself is named (036 review #17, QC r4 #55; AC-07)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  setBox(dir, '- [x] Route stated', `${box(dir, '- [x] Route stated')}\n\n\`\`\`\n## not a heading\n\`\`\`\n`);
  const fence = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(fence.code, 1, 'a code block in the checklist is named (036 QC r4 #55)');
  assert.match(fence.out, /a code block in the Gate checklist/);
  setBox(dir, '- [ ] Close-out', '- [x] Close-out in the state file');
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /the box "Close-out in the state file" is ticked with no evidence after it: burhan gate tick foo "Close-out in the state file"/);
  // gate tick reads the same checklist (gateChecklist): the box after the fence is in it; while the code block stands, the step refuses and names it.
  assert.ok(gateChecklist(read(planFile(dir)))!.boxes.some((b) => b.text.startsWith('Close-out in the state file')));
  const refused = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'closed in the state file']);
  assert.equal(refused.code, 2, refused.err);
  assert.match(refused.err, /a code block in the Gate checklist/);
  write(planFile(dir), read(planFile(dir)).replace('\n```\n## not a heading\n```\n', ''));
  const r = await cli(dir, ['gate', 'tick', 'foo', 'Close-out in the state file', '--evidence', 'closed in the state file']);
  assert.equal(r.code, 0, r.err);
  assert.equal(box(dir, '- [x] Close-out'), '- [x] Close-out in the state file — closed in the state file');
  const after = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(after.code, 0, after.out);
});

test('a contract fault that refuses a step names its line: gate tick and item finish say where the offending line is (036 QC #28; AC-15)', async () => {
  const dir = await projectWithItem();
  await finishable(dir);
  setBox(dir, '- **Why separate:** A3', '- **Why separate:** because');
  const line = read(planFile(dir)).split('\n').findIndex((l) => l === '- **Why separate:** because') + 1;
  const refusals = [
    await cli(dir, ['gate', 'tick', 'foo', 'Knowledge review', '--evidence', 'none']),
    await finish(dir, '--evidence', 'by hand'),
  ];
  for (const r of refusals) {
    assert.equal(r.code, 2, r.out);
    assert.match(r.err, new RegExp(`foo-implementation-plan\\.md plan-subunit-why: line ${line}: Sub-unit \\d: "Why separate: because" is not A1, A2 or A3`));
  }
});
