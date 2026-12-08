import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { reportLanguage } from '../src/lib/autopilot-report.js';
import { localTime, zoneName } from '../src/lib/local-time.js';
import { cli, itemDir, planFile, read, write } from './item-fixture.js';
import { addItem, answer, cliWith, editRun, git, gitProject, realCommit, recorder, runDirOf, runFile, shippableRun, startRun } from './autopilot-fixture.js';

const report = (dir: string): string => read(join(runDirOf(dir), 'report.md'));
const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Story `slug` made to read as QC PASS: its plan Completed and a QC report that passed and was accepted. */
function passQcOf(dir: string, slug: string): void {
  write(planFile(dir, slug), read(planFile(dir, slug)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** Completed'));
  write(join(itemDir(dir, slug), 'reviews', `${slug}-qc.md`), '# QC\n- **Verdict:** PASS\n- **Accepted by:** dev-dabour · 2026-11-24\n');
}

/** A run of bar, foo and baz that ended at its deadline: bar done, foo half built with a choice, a finding and an approval, baz never started. */
async function endedRun(): Promise<{ dir: string; barSha: string; fooSha: string }> {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await addItem(dir, 'baz');
  await startRun(dir, 'run-one', 'bar,foo,baz');
  passQcOf(dir, 'bar');
  const barSha = realCommit(dir);
  assert.equal((await cli(dir, ['autopilot', 'done', 'run-one', 'bar', '--commit', barSha])).code, 0);
  assert.equal((await cli(dir, ['approve', 'story', 'foo', '--under', 'autopilot:run-one'])).code, 0);
  assert.equal((await cli(dir, ['autopilot', 'decided', 'run-one', '--story', 'foo', '--ac', 'AC-01', '--question', 'Which name?', '--options', 'one | two', '--chosen', 'two', '--why', 'it reads better'])).code, 0);
  assert.equal((await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', 'Claude · Opus · fresh subagent'])).code, 0);
  assert.equal((await cli(dir, ['finding', 'add', 'foo', '--in', 'review:1', '--severity', 'Minor', '--text', 'src/a.ts:3 a helper repeats a check'])).code, 0);
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** In progress').replace(/^(### Sub-unit 1 — .*) · ⬜ Draft$/m, '$1 · ✅ Reviewed'));
  write(join(dir, 'half.txt'), 'half\n');
  git(dir, 'add', 'half.txt');
  git(dir, 'commit', '-q', '-m', 'foo: the first half');
  const fooSha = git(dir, 'rev-parse', '--short', 'HEAD');
  editRun(dir, 'run-one', (r) => { r.deadline = '2026-01-01T00:00:00.000Z'; });
  return { dir, barSha, fooSha };
}

test('local time: a record time reads as the wall clock of a zone, and the zone is named with its offset (AC-06)', () => {
  assert.equal(localTime('2026-12-07T15:02:08.936Z', 'Africa/Cairo'), '2026-12-07 17:02');
  assert.equal(localTime('2026-12-07T15:02:08.936Z', 'UTC'), '2026-12-07 15:02');
  assert.equal(localTime('not a time', 'UTC'), 'not a time');
  assert.equal(zoneName('Africa/Cairo', new Date('2026-12-07T15:02:08.936Z')), 'Africa/Cairo (GMT+2)');
  assert.equal(localTime('2026-12-07T15:02:08.936Z', 'No/Such_Zone'), '2026-12-07T15:02:08.936Z', 'a zone Intl does not know leaves the text as it is');
});

test('the report language follows the chat language of the bindings: Arabic when it names Arabic, else English (AC-05)', () => {
  for (const v of ['Egyptian Arabic', 'arabic', 'العربية']) assert.equal(reportLanguage(v), 'ar', v);
  for (const v of [undefined, '', 'English', 'Spanish']) assert.equal(reportLanguage(v), 'en', String(v));
});

test('the report of an ended run: how it ended, then one section per story with its real state, its choices, findings and approvals, then what is wanted with exact commands (AC-07, AC-08, AC-09, AC-10)', async () => {
  const { dir, barSha, fooSha } = await endedRun();
  const r = await cli(dir, ['autopilot', 'report', 'run-one']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Read first: 1 of 3 stories done, 0 parked, 2 not finished · 1 choice made for you · 1 finding waiting for you\./);
  const text = report(dir);
  const run = JSON.parse(read(runFile(dir))) as { started: string; stories: Array<{ at: string }> };
  const order = ['# Autopilot run run-one — final report', '> Read first:', 'times are local', '## How the run ended', '## Stories', '### 1. bar — done', '### 2. foo — building', '### 3. baz — not started (the story is not approved)', '## What is wanted from you', '## Not measured'];
  let at = -1;
  for (const part of order) { const i = text.indexOf(part); assert.ok(i > at, `${part} comes next`); at = i; }
  for (const part of [
    `| Ended | the deadline passed (${localTime('2026-01-01T00:00:00.000Z')}) |`, `| Started | ${localTime(run.started)} |`, '| Authorized by | dev-dabour |', '| Pull request | not opened |',
    `- **State:** done · commit \`${barSha}\` · marked ${localTime(run.stories[0]!.at)}`, '- **What is left:** nothing in the run: you review it in the pull request',
    '- **State:** sub-units reviewed: 1 of 2 · QC: none yet', `- **Commits that name it:** \`${fooSha}\` (not marked done)`,
    '- **What is left:** the run ended before it: a new run can take it (What is wanted from you)',
    '**Choices made for you (1)**', '| # | Question | Options | Chosen | Why |', '| 1 | AC-01: Which name? | (a) one · (b) two | (b) | it reads better |',
    '**Findings waiting for you (1)**', '| 1 | Minor | review Sub-unit 1 | src/a.ts:3 a helper repeats a check | no decision yet |',
    '**Approvals made under the run (1)**', '· approve story', '**Approvals made under the run:** none.',
    '1. Decide the 1 finding of foo: `burhan finding list foo`, then `burhan finding decide foo --said "<your words>" --by dev-dabour --entry "<n> fixed unit:<N>"`',
    '2. Read the 1 choice made for you, under each story above',
    `3. The run may not ship any more: the deadline passed (${localTime('2026-01-01T00:00:00.000Z')}).`, 'by hand: `git push --set-upstream origin autopilot/run-one`, then `gh pr create --draft --base main --head autopilot/run-one --body-file .burhan/local/autopilot/run-one/pr-body.md`',
    '4. Start a new run for the stories not reached, in your own terminal: `burhan autopilot start --by dev-dabour --stories foo,baz`',
    '- CI was not measured: the kit does not read checks; the owner looks at the pull request.',
  ]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, ISO, 'no raw ISO time is left');
  assert.ok(!text.includes('— —') && !text.includes('not reached |'), 'the old run-together forms are gone');
});

test('a story the run did not mark done but whose files say QC PASS reads as QC PASS, with the commit that names it (AC-07)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo,bar');
  passQcOf(dir, 'foo');
  write(join(dir, 'done.txt'), 'done\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'foo: everything');
  const sha = git(dir, 'rev-parse', '--short', 'HEAD');
  editRun(dir, 'run-one', (r) => { r.deadline = '2026-01-01T00:00:00.000Z'; });
  assert.equal((await cli(dir, ['autopilot', 'report', 'run-one'])).code, 0);
  const text = report(dir);
  for (const part of ['### 1. foo — QC PASS, not marked done', `- **Commits that name it:** \`${sha}\` (not marked done)`, '- **What is left:** nothing to build; the run ended before it was marked done', `| Commits not marked done | \`${sha}\` foo: everything |`, '`burhan autopilot start --by dev-dabour --stories bar`']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('--stories foo'), 'a QC PASS story is not offered to a new run');
});

test('the report is written in Arabic when the chat language is Arabic, with commands, ids and states in English (AC-05, AC-10)', async () => {
  const dir = await gitProject();
  write(join(dir, '.burhan', 'workflow.config'), "WF_CHAT_LANGUAGE='Egyptian Arabic'\n");
  await startRun(dir);
  await shippableRun(dir);
  const r = await cli(dir, ['autopilot', 'report', 'run-one']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Read first: 1 of 1 story done/, 'the terminal line is English (deviation 4)');
  assert.doesNotMatch(r.out, /[\u0600-\u06FF]/, 'no Arabic letter on the terminal');
  const text = report(dir);
  assert.ok(text.includes('اقرا الأول: خلص 1 من 1 stories'), 'the report file keeps the chat language');
  for (const part of ['# التقرير الأخير لـ autopilot run run-one', '## الـ run انتهى إزاي', '## الـ stories', '### 1. foo — خلصت (done)', '## المطلوب منك', '`burhan autopilot push run-one`', '`burhan autopilot pr run-one`', '## اللي ما اتقاسش', 'الـ CI ما اتقاسش']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('## Stories') && !text.includes('What is wanted'), 'no English heading is left');
  assert.doesNotMatch(text, ISO);
});

test('after the deadline, report also writes an English pr-body.md and the by-hand gh pr create line names it; the terminal line is English (deviations 3 and 4)', async () => {
  const dir = await gitProject();
  write(join(dir, '.burhan', 'workflow.config'), "WF_CHAT_LANGUAGE='Egyptian Arabic'\n");
  await startRun(dir);
  await shippableRun(dir);
  editRun(dir, 'run-one', (r) => { r.deadline = '2026-01-01T00:00:00.000Z'; });
  const r = await cli(dir, ['autopilot', 'report', 'run-one']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /written to \.burhan\/local\/autopilot\/run-one\/report\.md/);
  assert.match(r.out, /Read first: 1 of 1 story done, 0 parked, 0 not finished/);
  assert.doesNotMatch(r.out, /[\u0600-\u06FF]/, 'no Arabic letter on the terminal');
  const text = report(dir);
  assert.ok(text.includes('# التقرير الأخير لـ autopilot run run-one'), 'report.md stays in the chat language');
  assert.ok(text.includes('--body-file .burhan/local/autopilot/run-one/pr-body.md'), 'the by-hand command names pr-body.md');
  assert.ok(!text.includes('--body-file .burhan/local/autopilot/run-one/report.md'), 'not report.md');
  const body = read(join(runDirOf(dir), 'pr-body.md'));
  for (const part of ['# Autopilot run run-one — final report', '> Read first: 1 of 1 story done', '### 1. foo — done', '| Pull request | this one |', 'Review this draft pull request, then merge or close it: the run never does.', '## Story foo']) assert.ok(body.includes(part), part);
  assert.doesNotMatch(body, /[\u0600-\u06FF]/, 'no Arabic letter in pr-body.md');
  assert.ok(!body.includes('| Pushed |'), 'a pull request opened by hand exists only after its push: the body has no Pushed row (review 3 finding 2)');
});

test('a chat language the kit has no report text for gives the English report and says so (AC-05)', async () => {
  const dir = await gitProject();
  write(join(dir, '.burhan', 'workflow.config'), "WF_CHAT_LANGUAGE='Spanish'\n");
  await startRun(dir);
  assert.equal((await cli(dir, ['autopilot', 'report', 'run-one'])).code, 0);
  assert.ok(report(dir).includes('Written in English: the kit has report text in English and Arabic only, not in Spanish.'));
});

test('the report of a live run says it is on the current story and how to stop it; nothing to ship yet (AC-10)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  assert.equal((await cli(dir, ['autopilot', 'report', 'run-one'])).code, 0);
  const text = report(dir);
  for (const part of ['| Ended | not ended: the run is on foo |', '### 1. foo — not started (the story is not approved) — the run is on it', '- **What is left:** the run is on it', 'Nothing to ship yet: the run is live, on foo. To stop it: `burhan autopilot stop run-one`.']) assert.ok(text.includes(part), part);
});

test('a finished run that is pushed with a pull request open asks only for the review of that pull request (AC-10)', async () => {
  const dir = await gitProject();
  await startRun(dir);
  await shippableRun(dir);
  editRun(dir, 'run-one', (r) => { r.pushed = '2026-12-07T17:48:27.605Z'; r.pr = 'https://github.com/o/r/pull/3'; });
  assert.equal((await cli(dir, ['autopilot', 'report', 'run-one'])).code, 0);
  const text = report(dir);
  assert.ok(text.includes(`| Pushed | ${localTime('2026-12-07T17:48:27.605Z')} |`), 'the push time is local');
  assert.ok(text.includes('1. Review the draft pull request https://github.com/o/r/pull/3, then merge or close it: the run never does.'));
});

test('the pull request description is English whatever the chat language, while the report file stays in it (AC-13, Q-2)', async () => {
  const dir = await gitProject();
  write(join(dir, '.burhan', 'workflow.config'), "WF_CHAT_LANGUAGE='Egyptian Arabic'\n");
  await startRun(dir);
  await shippableRun(dir);
  const rec = recorder((cmd, args) => (cmd === 'gh' ? answer('https://github.com/o/r/pull/9\n') : cmd === 'git' && args[0] === 'push' ? answer() : undefined));
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run)).code, 0);
  const r = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(r.code, 0, r.err);
  const body = read(join(runDirOf(dir), 'pr-body.md'));
  for (const part of ['# Autopilot run run-one — final report', '> Read first: 1 of 1 story done', '## How the run ended', '### 1. foo — done', '| Pull request | this one |', 'Review this draft pull request, then merge or close it: the run never does.', '## Not measured', '## Story foo']) assert.ok(body.includes(part), part);
  assert.doesNotMatch(body, /[\u0600-\u06FF]/, 'no Arabic letter in the pull request description');
  assert.ok(!body.includes('Written in English: the kit has report text'), 'the English body is not the fallback for another language');
  assert.ok(body.includes('| Pushed | ') && !body.includes('| Pushed | no |'), 'autopilot pr pushed the branch: the body keeps its push time');
  const text = report(dir);
  assert.ok(text.includes('# التقرير الأخير لـ autopilot run run-one'), 'the report file stays in the chat language');
  assert.ok(!text.includes('this one') && !text.includes('ده |'), 'the report file is not the pull request body');
});

test('a pull request opened while the run is live asks for its review, not to stop the run (AC-10, review 2 finding 1)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  await startRun(dir, 'run-one', 'foo,bar');
  await shippableRun(dir);
  const rec = recorder((cmd, args) => (cmd === 'gh' ? answer('https://github.com/o/r/pull/9\n') : cmd === 'git' && args[0] === 'push' ? answer() : undefined));
  assert.equal((await cliWith(dir, ['autopilot', 'push', 'run-one'], rec.run)).code, 0);
  const r = await cliWith(dir, ['autopilot', 'pr', 'run-one'], rec.run);
  assert.equal(r.code, 0, r.err);
  const body = read(join(runDirOf(dir), 'pr-body.md'));
  assert.ok(body.includes('| Ended | not ended: the run is on bar |'), 'the run is live');
  assert.ok(body.includes('Review this draft pull request, then merge or close it: the run never does.'));
  assert.ok(!body.includes('Nothing to ship yet') && !body.includes('To stop it'), 'no stop line in the pull request body');
});

test('a chat language that names English in another form is English, with no fallback line (AC-05, review 2 finding 4, review 3 finding 1)', async () => {
  for (const v of ['English (UK)', 'english', 'EN', 'en-GB', 'British English', 'American English', 'en-us']) {
    const dir = await gitProject();
    write(join(dir, '.burhan', 'workflow.config'), `WF_CHAT_LANGUAGE='${v}'\n`);
    await startRun(dir);
    assert.equal((await cli(dir, ['autopilot', 'report', 'run-one'])).code, 0);
    assert.ok(!report(dir).includes('Written in English: the kit has report text'), v);
  }
});
