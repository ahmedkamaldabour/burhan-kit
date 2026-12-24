import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { auditFolder, type AuditProblem } from '../src/hooks/core/item-audit.mjs';
import { checkText, crossCheck, fieldValue, openMaterial, storyIsApproved, type Fault } from '../src/hooks/core/item-contract.mjs';
import { fenced, overallStatus } from '../src/hooks/core/item-model.mjs';
import { KNOWN_LABELS, readItemFindings, reviewScopes } from '../src/hooks/core/findings-read.mjs';
import { readItem } from '../src/lib/items.js';
import { cli, itemDir, planFile, projectWithItem, read, storyFile, write } from './item-fixture.js';
import { addFinding, BY, OWNER, RECORD, reviewFile, withReviews } from './findings-fixture.js';
import { tmpDir } from './helpers.js';
import { kitDir } from '../src/lib/kit.js';

const HEAD = '| # | Severity | Finding (file:line) | Decision | Pointer or reason | Decided by |\n|---|----------|---------------------|----------|-------------------|------------|';
const DATE = 'dev-dabour · 2026-12-08';
const section = (n: number, body: string): string => `## Sub-unit ${n} — review\n- **Performed by:** claude · opus · fresh subagent\n- **Diff:** working tree\n\n**Checks run:** node --test: pass\n\n${body}`;
const reviewText = (...sections: string[]): string => `# Review — foo\n- **Contract:** 1\n\n${sections.join('\n')}`;
const codes = (ps: AuditProblem[]): string[] => ps.map((p) => `${p.code}@${p.file}:${p.line}`);
/** An item folder with the given files (names under the folder) and a story with the contract line, so the audit reads it. */
function folder(files: Record<string, string>): string {
  const dir = tmpDir('burhan-audit-');
  mkdirSync(join(dir, 'reviews'), { recursive: true });
  if (!('foo-story.md' in files)) writeFileSync(join(dir, 'foo-story.md'), '# foo\n- **Route:** change / bounded\n- **Status:** Draft\n- **Contract:** 1\n');
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

test('the 035 shape: a second Findings heading no longer hides the rows under it; every row is read and the heading is named (AC-02, AC-14)', () => {
  const text = reviewText(section(2, `### Findings\n\n### Findings\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n| 2 | Minor | b |  |  |  |\n`));
  const [s] = reviewScopes('reviews/foo-review.md', text);
  assert.deepEqual(s!.findings.map((f) => f.id), [1, 2]);
  assert.deepEqual(s!.problems.map((p) => p.line), [12]);
  assert.match(s!.problems[0]!.message, /a second Findings heading in review Sub-unit 2 \(the first is line 10\): delete this heading/);
});

test('inside a findings part, what cannot be placed is named with its line: a heading with other words, a heading that cuts the table off, a list before the table (the allow-list, 036 QC #33), "No findings." beside rows (AC-02)', () => {
  const words = reviewScopes('f', reviewText(section(1, `### Findings (round 2)\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n`)))[0]!;
  assert.deepEqual(words.findings.map((f) => f.id), [1], 'the rows are still read');
  assert.match(words.problems[0]!.message, /the heading "### Findings \(round 2\)" is read as the Findings heading of review Sub-unit 1 but has other words: write it as "### Findings"/);
  const cut = reviewScopes('f', reviewText(section(1, `### Findings\n\n#### Details\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n`)))[0]!;
  assert.deepEqual(cut.findings, []);
  assert.equal(cut.state, 'missing');
  assert.match(cut.problems[0]!.message, /a findings table row that is not read: it is outside the findings part of review Sub-unit 1, which runs from line 10 to line 11/);
  const list = reviewScopes('f', reviewText(section(1, `### Findings\n\n- Minor: src/a.ts:1 a\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n\n**Limitations:**\n- a note after the table is fine\n`)))[0]!;
  assert.deepEqual(list.problems.map((p) => p.line), [12]);
  assert.match(list.problems[0]!.message, /^this line is not understood in the findings part of review Sub-unit 1: a finding goes in the table \(burhan finding add\); a note goes after it under a known label/);
  const both = reviewScopes('f', reviewText(section(1, `### Findings\n\nNo findings.\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n`)))[0]!;
  assert.match(both.problems[0]!.message, /"No findings\." stands next to finding rows in review Sub-unit 1: delete the line/);
});

test('a finding row inside a code block still holds its number: the next number skips it (036 QC r6 #61; AC-03)', () => {
  const dir = folder({});
  writeFileSync(join(dir, 'reviews', 'foo-review.md'), reviewText(
    section(1, `### Findings\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n`),
    section(2, `### Findings\n\n\`\`\`\n${HEAD}\n| 8 | Minor | hidden in a block |  |  |  |\n\`\`\`\n`),
  ));
  assert.equal(readItemFindings(dir, 'foo').maxId, 8);
});

test('a finding number is used once across the whole item, re-reviewed sections included: a reused number names both lines, and the next number skips every row written (AC-03)', () => {
  const dir = folder({});
  writeFileSync(join(dir, 'reviews', 'foo-review.md'), reviewText(
    section(2, `### Findings\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n| 4 | Minor | d |  |  |  |\n`),
    section(2, `### Findings\n\n${HEAD}\n| 1 | Minor | again | fixed | unit 2 | ${DATE} |\n`),
    section(3, `### Findings\n\n#### cut\n\n${HEAD}\n| 7 | Minor | not read |  |  |  |\n`),
  ));
  const all = readItemFindings(dir, 'foo');
  assert.deepEqual(all.findings.map((f) => f.id), [1, 4]);
  assert.equal(all.maxId, 7, 'a row that is not read still holds its number');
  const lines = read(join(dir, 'reviews', 'foo-review.md')).split('\n');
  const at = (start: string): number => lines.findIndex((l) => l.startsWith(start)) + 1;
  const twice = all.problems.find((p) => /used twice/.test(p.message))!;
  assert.equal(twice.line, at('| 1 | Minor | again'));
  assert.match(twice.message, new RegExp(`finding 1: the number is used twice in this item \\(also reviews/foo-review\\.md:${at('| 1 | Minor | a |')}\\)`));
});

test('finding add never hands out a number already written in the item, even one the reader could not read (AC-03)', async () => {
  const dir = await withReviews([1, 2]);
  write(reviewFile(dir), `${read(reviewFile(dir))}\n#### old notes\n\n${HEAD}\n| 5 | Minor | an old row under another heading |  |  |  |\n`);
  const r = await addFinding(dir, 'review:1', 'Minor', 'src/a.ts:1 new');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /#6 Minor recorded/);
});

test('a finding of a section a later re-review replaced still counts: item finish names it and item check is not ok (AC-04, AC-01)', async () => {
  const dir = await withReviews([1, 2]);
  await addFinding(dir, 'review:1', 'Minor', 'src/a.ts:1 found first');
  await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY, '--text', RECORD]);
  for (const n of [1, 2]) await cli(dir, ['finding', 'add', 'foo', '--in', `review:${n}`, '--none']);
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** In progress').replace(/· ⬜ Draft$/gm, '· ✅ Reviewed'));
  const finish = await cli(dir, ['item', 'finish', 'foo', '--evidence', 'by hand']);
  assert.equal(finish.code, 2);
  assert.match(finish.err, /1 without a decision \(#1 Minor\)/);
  const check = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(check.code, 1);
  assert.match(check.out, /finding-undecided: line \d+: finding #1 \(Minor, review Sub-unit 1\) has no decision/);
  await cli(dir, ['finding', 'decide', 'foo', '1', '--fixed', 'unit:1', '--by', OWNER]);
  assert.doesNotMatch((await cli(dir, ['item', 'check', 'foo'])).out, /finding-undecided/);
});

test('every decision is checked again at each step: a pointer to a sub-unit, a Deviations row or a discovery file that does not hold is a problem (AC-05)', () => {
  const plan = `# p\n- **Route:** change / bounded\n- **Overall status:** In progress\n- **Contract:** 1\n\n### Sub-unit 1 — a · 🔵 In progress\n\n## 10. Deviations\n\n| # | Sub-unit | What | Where | Output | Status | Decision | Carried out in |\n|---|---|---|---|---|---|---|---|\n| 1 | 1 | w | x | o | open |  |  |\n| 2 | 1 | w | x | o | applied | applied by the agent · 2026-12-08 — a known fix here |  |\n`;
  const rows = [
    `| 1 | Minor | a | fixed | unit 9 | ${DATE} |`, `| 2 | Minor | b | fixed | deviation 3 | ${DATE} |`, `| 3 | Minor | c | fixed | deviation 1 | ${DATE} |`,
    `| 4 | Minor | d | fixed | done by hand | ${DATE} |`, `| 5 | Minor | e | discovery | gone.md | ${DATE} |`, `| 6 | Minor | f | discovery | here.md — owner said: "ok" | ${DATE} |`,
    `| 7 | Minor | g | fixed | deviation 2 — owner said: "yes" | ${DATE} |`, `| 8 | Minor | h | fixed | unit 1 | ${DATE} |`,
  ];
  const dir = folder({ 'foo-implementation-plan.md': plan });
  writeFileSync(join(dir, 'reviews', 'foo-review.md'), reviewText(section(1, `### Findings\n\n${HEAD}\n${rows.join('\n')}\n`)));
  const discovery = tmpDir('burhan-discovery-');
  writeFileSync(join(discovery, 'here.md'), '# d\n');
  const ps = auditFolder(dir, 'foo', { discoveryDir: discovery }).filter((p) => p.code === 'finding-pointer');
  assert.deepEqual(ps.map((p) => /finding #(\d+)/.exec(p.message)![1]), ['1', '2', '3', '4', '5']);
  assert.match(ps[0]!.message, /decided fixed but the plan has no Sub-unit 9/);
  assert.match(ps[1]!.message, /the plan's Deviations table has no row 3/);
  assert.match(ps[2]!.message, /Deviations row 1 is open, not approved or applied/);
  assert.match(ps[3]!.message, /its pointer "done by hand" is not "unit <N>" or "deviation <n>"/);
  assert.match(ps[4]!.message, /the discovery file gone\.md does not exist/);
  assert.ok(ps.every((p) => p.when === 'always' && !p.advice));
});

test('each review section and each QC report carries its own Performed by, the changes it read and the checks it ran; a "No findings." section without them is named (AC-09)', async () => {
  const dir = await projectWithItem();
  await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '1', '--by', BY, '--text', RECORD]);
  await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', '2', '--by', BY, '--text', 'looked at it']);
  for (const n of [1, 2]) assert.equal((await cli(dir, ['finding', 'add', 'foo', '--in', `review:${n}`, '--none'])).code, 0);
  await cli(dir, ['review', 'add', 'foo', '--kind', 'qc', '--by', BY, '--verdict', 'PASS', '--text', '**Diff:** a1b2c3d..HEAD']);
  await cli(dir, ['finding', 'add', 'foo', '--in', 'qc', '--none']);
  write(reviewFile(dir), `${read(reviewFile(dir))}\n## Sub-unit 1 — review\n\n### Findings\n\nNo findings.\n`);
  const out = (await cli(dir, ['item', 'check', 'foo'])).out;
  const records = out.split('\n').filter((l) => l.includes('section-record:'));
  assert.equal(records.length, 6, out);
  assert.match(out, /section-record: line \d+: review Sub-unit 2 does not say which changes it read/);
  assert.match(out, /section-record: line \d+: review Sub-unit 2 does not say which checks it ran/);
  assert.match(out, /section-record: line \d+: review Sub-unit 1 has no "- \*\*Performed by:\*\*" line of its own/);
  assert.match(out, /section-record: no line \(it is not in the file\): QC does not say which checks it ran/);
});

test('a status is read only from its own field line, and a Material cell of **Yes** counts; a question row the reader cannot place is named (AC-10, AC-02)', () => {
  const story = (body: string): string => `# foo\n- **Route:** change / bounded\n${body}\n- **Contract:** 1\n`;
  assert.equal(storyIsApproved(story('The old text said **Status:** Approved — dev · 2026-12-01 in prose.\n- **Status:** Draft')), false);
  assert.equal(storyIsApproved(story('```\n- **Status:** Approved — dev · 2026-12-01\n```\n- **Status:** Draft')), false);
  assert.equal(storyIsApproved(story('- **Status:** Approved — dev · 2026-12-01')), true);
  const questions = '\n## Open questions — one round\n\n| ID | Category | Material (yes / no) | Question | Answer |\n|----|----|----|----|----|\n| Q-1 | business | **Yes** | Which? |  |\n| Q-2 | business | maybe | How? | a |\n| Q-3 | business | no | Why? | a | extra |\n\n## Codebase verification\n| Q-9 | business | yes | stray? |  |\n';
  const text = story(`- **Status:** Draft\n- **Status:** Approved — dev · 2026-12-01${questions}`);
  assert.deepEqual(openMaterial(text), ['Q-1', 'Q-9']);
  const dir = folder({ 'foo-story.md': text });
  assert.deepEqual(codes(auditFolder(dir, 'foo', { discoveryDir: null })), ['story-status-twice@foo-story.md:4', 'question-material@foo-story.md:10', 'question-row@foo-story.md:11', 'question-stray@foo-story.md:14']);
  const project = tmpDir('burhan-audit-items-');
  const item = join(project, 'foo');
  mkdirSync(item);
  writeFileSync(join(item, 'foo-story.md'), story('Notes: **Status:** Approved — dev · 2026-12-01\n- **Status:** Draft'));
  assert.equal(readItem(item, 'foo', project).state, 'Draft');
  writeFileSync(join(item, 'foo-implementation-plan.md'), '# p\n- **Route:** change / bounded\nThe plan was **Overall status:** In progress once.\n');
  assert.equal(readItem(item, 'foo', project).state, 'Draft', 'a status in prose is not the field');
  writeFileSync(join(item, 'foo-implementation-plan.md'), '# p\n- **Route:** change / bounded\n- **Story:** ./foo-story.md · **Overall status:** In progress · **Mode:** auto\n');
  assert.equal(readItem(item, 'foo', project).state, 'In progress', 'a decision-card line holds the field after " · "');
});

test('the plan\'s parts are read strictly: a second Deviations heading, a sub-unit number used twice, a Gate checklist line that is not a box, a Deviations row of the wrong width (AC-02)', () => {
  const plan = ['# p', '- **Route:** change / patch', '- **Overall status:** In progress', '- **Contract:** 1', '- **Sub-units:** 1 — a', '## Gate checklist', '- [x] Route stated (type / scope / reason)', '  and the gates it requires known', '* [ ] Plan approved', 'Some prose.', '## 5. Sub-unit breakdown',
    '### Sub-unit 1 — a · 🔵 In progress', '### Sub-unit 1 — b · ⬜ Draft', '', '## 10. Deviations', '', '| # | Sub-unit | What | Where | Output | Status | Decision | Carried out in |', '|---|---|---|---|---|---|---|---|', '| 1 | 1 | w | x | o |', '',
    '## 11. Deviations', '| 2 | 1 | w | x | o | open |  |  |', ''].join('\n');
  const dir = folder({ 'foo-implementation-plan.md': plan });
  assert.deepEqual(codes(auditFolder(dir, 'foo', { discoveryDir: null })), ['subunit-twice@foo-implementation-plan.md:13', 'deviations-twice@foo-implementation-plan.md:21', 'deviation-row@foo-implementation-plan.md:19', 'gate-line@foo-implementation-plan.md:9', 'gate-line@foo-implementation-plan.md:10']);
});

test('an item with no contract line has no audit problem; a file without the line is advice (AC-01)', () => {
  const old = tmpDir('burhan-audit-old-');
  writeFileSync(join(old, 'foo-story.md'), '# foo\n- **Status:** Draft\n- **Status:** Approved\n');
  assert.deepEqual(auditFolder(old, 'foo', { discoveryDir: null }), []);
  const dir = folder({});
  writeFileSync(join(dir, 'reviews', 'foo-review.md'), `# Review\n\n${section(1, `### Findings\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n`)}`);
  const [p] = auditFolder(dir, 'foo', { discoveryDir: null });
  assert.equal(p!.code, 'finding-undecided');
  assert.equal(p!.advice, true);
});

test('item check over a whole item: ok only when nothing is open, the same list whichever file holds the problem (AC-01)', async () => {
  const dir = await withReviews([1, 2]);
  for (const n of [1, 2]) await cli(dir, ['finding', 'add', 'foo', '--in', `review:${n}`, '--none']);
  assert.equal((await cli(dir, ['item', 'check', 'foo'])).code, 0);
  write(storyFile(dir), read(storyFile(dir)).replace('- **Status:** Draft', '- **Status:** Draft\n- **Status:** Draft'));
  const r = await cli(dir, ['item', 'check', 'foo']);
  assert.equal(r.code, 1);
  assert.match(r.out, /foo-story\.md \(story\)\n {2}story-status-twice: line \d+: a second "- \*\*Status:\*\*" line/);
  void itemDir;
});

// ---- review findings of sub-unit 1 (036 review #1–#6), each fixed test-first ----

const PLAN_U1 = '# p\n- **Route:** change / bounded\n- **Overall status:** In progress\n- **Contract:** 1\n- **Sub-units:** 1 — a\n## 5. Sub-unit breakdown\n### Sub-unit 1 — a · 🟢 Implemented\n\n## 10. Deviations\n| # | Sub-unit | What | Where | Output | Status | Decision | Carried out in |\n|---|---|---|---|---|---|---|---|\n';
const REC = '- **Performed by:** claude · opus · fresh subagent\n- **Diff:** working tree\n\n**Checks run:** node --test: pass\n\n';
const CRIT = '| 1 | Critical | auth bypass a.ts:3 |  |  |  |';
const auditOf = (files: Record<string, string>): AuditProblem[] => auditFolder(folder(files), 'foo', { discoveryDir: null });
const reviewAudit = (review: string): AuditProblem[] => { const dir = folder({ 'foo-implementation-plan.md': PLAN_U1 }); writeFileSync(join(dir, 'reviews', 'foo-review.md'), review); return auditFolder(dir, 'foo', { discoveryDir: null }); };

test('a findings row or a Findings heading outside every Sub-unit section is named with its line and where it belongs, and item check then does not advise --none (036 review #1; AC-02)', () => {
  const under = reviewAudit(`# Review\n\n## Sub-unit 1 — a\n${REC}### Findings\nNo findings.\n\n## Notes\n${HEAD}\n${CRIT}\n`);
  assert.deepEqual(codes(under), ['finding-row@reviews/foo-review.md:13']);
  assert.match(under[0]!.message, /a findings table row outside every Sub-unit section of the review file \(under "## Notes", line 12\): it is not read; move it under the "### Findings" heading of the section it belongs to \(a section starts "## Sub-unit N — …"\)/);
  const before = reviewAudit(`# Review\n${HEAD}\n${CRIT}\n\n## Sub-unit 1 — a\n${REC}### Findings\nNo findings.\n`);
  assert.deepEqual(codes(before), ['finding-row@reviews/foo-review.md:2']);
  assert.match(before[0]!.message, /outside every Sub-unit section of the review file \(before the first section\)/);
  const lower = reviewAudit(`# Review\n\n## Review of sub-unit 1\n${REC}### Findings\n${HEAD}\n${CRIT}\n`);
  assert.deepEqual(codes(lower), ['finding-row@reviews/foo-review.md:9']);
  assert.match(lower[0]!.message, /a Findings heading outside every Sub-unit section of the review file \(under "## Review of sub-unit 1", line 3\): its rows are not read/);
  const shallow = reviewAudit(`# Review\n\n### Sub-unit 1 — a\n${REC}## Findings\n${HEAD}\n${CRIT}\n`);
  assert.deepEqual(codes(shallow), ['finding-row@reviews/foo-review.md:9', 'finding-part-missing@reviews/foo-review.md:3']);
  assert.match(shallow[0]!.message, /the heading "## Findings" ends review Sub-unit 1 \(line 3\) instead of standing inside it: write it one level deeper than the section's heading, as "#### Findings"/);
  assert.doesNotMatch(shallow[1]!.message, /--none/);
  assert.match(shallow[1]!.message, /the review file has findings outside every Sub-unit section \(line 9\): move this section's findings under a "### Findings" heading inside it/);
  assert.ok(readItemFindings(dirOf(`# Review\n${HEAD}\n${CRIT}\n`), 'foo').problems.some((p) => p.line === 2), 'a review file with no section at all: its rows are still named');
});
const dirOf = (review: string): string => { const dir = folder({}); writeFileSync(join(dir, 'reviews', 'foo-review.md'), review); return dir; };

test('an Open questions table is read from its first row, whatever that row\'s first cell: a row with the wrong cell count and a Material cell that is not yes or no are named (036 review #2; AC-02, AC-10)', () => {
  const story = '# foo\n- **Route:** change / bounded\n- **Status:** Draft\n- **Contract:** 1\n\n## Open questions\n\n| # | Category | Material | Question | Answer |\n|---|---|---|---|---|\n| Q-1 | business | no | q | a | extra |\n| Q-2 | business | maybe | q | a |\n';
  assert.deepEqual(codes(auditOf({ 'foo-story.md': story })), ['question-row@foo-story.md:10', 'question-material@foo-story.md:11']);
});

test('a Deviations row is compared with the width of the table\'s header: 7 cells under an 8-column header is named (036 review #3; AC-02)', () => {
  const ps = auditOf({ 'foo-implementation-plan.md': `${PLAN_U1}| 1 | 1 | w | x | o | applied | d |\n` });
  assert.deepEqual(codes(ps), ['deviation-row@foo-implementation-plan.md:12']);
  assert.match(ps[0]!.message, /Deviations row 1 has 7 cells and the table has 8 columns/);
});

test('a Gate checklist heading of another level than ## is named, never silently unread (036 review #4; AC-02)', () => {
  const ps = auditOf({ 'foo-implementation-plan.md': `${PLAN_U1}\n### Gate checklist\n- [x] Story approved\nsome prose\n` });
  // The three lines stand in the Deviations section, so they are named there too (036 QC r3 #48).
  assert.deepEqual(codes(ps), ['deviation-line@foo-implementation-plan.md:13', 'deviation-line@foo-implementation-plan.md:14', 'deviation-line@foo-implementation-plan.md:15', 'gate-heading@foo-implementation-plan.md:13']);
  assert.match(ps[3]!.message, /the heading "### Gate checklist" is not read as the plan's Gate checklist: write it as "## Gate checklist"/);
});

test('after "No findings." or a table, a list or prose line is a note only under a known label line; otherwise it is named (036 review #5, QC #33; AC-02)', () => {
  const prose = reviewScopes('f', reviewText(section(1, '### Findings\n\nNo findings.\nCritical: auth bypass at a.ts:3, not fixed.\n')))[0]!;
  assert.deepEqual(prose.problems.map((p) => p.line), [13]);
  assert.match(prose.problems[0]!.message, /^this line is not understood in the findings part of review Sub-unit 1: a finding goes in the table \(burhan finding add\); a note goes after it under a known label \(Checks run, Limitations, /);
  const list = reviewScopes('f', reviewText(section(1, `### Findings\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n- Critical: auth bypass at a.ts:3\n`)))[0]!;
  assert.deepEqual(list.problems.map((p) => p.line), [15]);
  assert.match(list.problems[0]!.message, /^this line is not understood in the findings part of review Sub-unit 1: a finding goes in the table \(burhan finding add\); a note goes after it under a known label/);
  const notes = reviewScopes('f', reviewText(section(1, '### Findings\n\nNo findings.\n\n**Checks run:** npm test: pass\n- node --test: pass\n\n**Limitations:**\nthe Windows run was not read.\n- **Notes:** none\n')))[0]!;
  assert.deepEqual(notes.problems, []);
});

test('a note label is a bold span that ends in a colon, and a bold span that opens with a severity is never a label: a bold finding after "No findings." or a table is named (036 review #7; AC-02)', () => {
  const after = (body: string): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n\n${body}`)))[0]!.problems.map((p) => p.line);
  assert.deepEqual(after('No findings.\n**Critical:** auth bypass at a.ts:3\n'), [13]);
  assert.deepEqual(after('No findings.\n**Note** auth bypass at a.ts:3\n'), [13]);
  assert.deepEqual(after(`${HEAD}\n| 1 | Minor | a |  |  |  |\n**Critical:** auth bypass at a.ts:3\n`), [15]);
  assert.deepEqual(after(`${HEAD}\n| 1 | Minor | a |  |  |  |\n- **Important** a.ts:9 missing auth check\n`), [15]);
  assert.deepEqual(after('No findings.\n\n**Checks run:** npm test: pass\n- **Limitations:** none\n'), []);
});

test('a bold span that names a severity anywhere before its colon or period is a finding, never a label (036 review #9; AC-02)', () => {
  const after = (body: string): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n\n${body}`)))[0]!.problems.map((p) => p.line);
  assert.deepEqual(after('No findings.\n**#1 Critical:** auth bypass at a.ts:3\n'), [13]);
  assert.deepEqual(after('No findings.\n**[Critical]:** auth bypass at a.ts:3\n'), [13]);
  assert.deepEqual(after('No findings.\n- **O1 (Minor, a.ts:3):** the cache is never cleared\n'), [13]);
  assert.deepEqual(after('No findings.\n- **N-1 (Minor, owner call).** the cache is never cleared\n'), [13]);
  assert.deepEqual(after('No findings.\n\n**Checks run:** npm test: pass, 0 Critical\n**Proposed verdict: PASS** no Minor left\n'), []);
});

test('a note label reaches only its own block: a plain line after a blank line needs its own label (036 review #8; AC-02)', () => {
  const after = (body: string): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n\n${body}`)))[0]!.problems.map((p) => p.line);
  assert.deepEqual(after('No findings.\n\n**Checks run:**\n- npm test: pass\n\nCritical auth bypass at a.ts:3\n'), [17]);
  assert.deepEqual(after('No findings.\n\n**Checks run:**\n- npm test: pass\n\n- node --test: pass\n\n**Limitations:**\nthe Windows run was not read.\n'), []);
});

test('the plan\'s Overall status is read the way every field is: on its own field line or after " · " on a decision-card line, never in prose or a code fence (036 review #6; AC-01, AC-10)', () => {
  assert.equal(overallStatus('# p\n- **Story:** ./s.md · **Overall status:** In progress · **Mode:** auto\n'), 'In progress');
  assert.equal(overallStatus('# p\n- **Overall status:** **Completed** · **Mode:** auto\n'), 'Completed');
  assert.equal(overallStatus('# p\nThe plan was **Overall status:** In progress once.\n'), null);
  assert.equal(overallStatus('# p\n```\n- **Overall status:** In progress\n```\n'), null);
  assert.equal(overallStatus('# p\n- **Story:** ./s.md · **Overall status:** Completed (committed) · **Mode:** auto\n'), fieldValue('# p\n- **Story:** ./s.md · **Overall status:** Completed (committed) · **Mode:** auto\n', 'Overall status', true));
});

test('a code block in a findings part is named at its opening line, a finding row in it included: it is never skipped (036 QC #27, #32; AC-02)', () => {
  const FENCE = '```';
  // Lines: 10 ### Findings, 12-14 the table, 16 the label, 17 fence (named), 18 a command, 19 a fenced finding row, 20 fence.
  const row = reviewScopes('f', reviewText(section(1, `### Findings\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n\n**Checks run:**\n${FENCE}\nnpm test\n| 2 | Critical | hidden |  |  |  |\n${FENCE}\n`)))[0]!;
  assert.deepEqual(row.findings.map((f) => f.id), [1]);
  assert.deepEqual(row.problems.map((p) => p.line), [17]);
  assert.match(row.problems[0]!.message, /^this code block is not understood in the findings part of review Sub-unit 1: a finding goes in the table/);
  // a QC report whose only table is fenced: the block is named at its opening line; "No findings." does not hide it
  const qc = readItemFindings(folder({ 'reviews/foo-qc.md': `# QC\n- **Performed by:** claude · opus · fresh subagent\n- **Verdict:** PASS\n\n## Findings\n\nNo findings.\n\n${FENCE}\n${HEAD}\n| 1 | Critical | x |  |  |  |\n${FENCE}\n` }), 'foo');
  assert.deepEqual(qc.findings, []);
  assert.deepEqual(qc.problems.filter((p) => /code block/.test(p.message)).map((p) => `${p.file}:${p.line}`), ['reviews/foo-qc.md:9']);
  // fenced commands and logs are named too (the allow-list, 036 QC #32): a note writes them as list lines under a known label
  const logs = reviewScopes('f', reviewText(section(1, `### Findings\n\nNo findings.\n\n**Checks run:**\n${FENCE}\nnpm test\n| a | b |\n# tests 3\n${FENCE}\n`)))[0]!;
  assert.deepEqual(logs.problems.map((p) => p.line), [15]);
});

test('every contract fault names its line, the line where a missing part belongs, or says it has none (036 QC #28; AC-15)', () => {
  const plan = [
    '# foo — Implementation Plan', '- **Route:** change / bounded', '- **Overall status:** Completed', '- **Contract:** 1', '',
    '```', '## Executor rules', '```', // 6-8: a fenced heading is no section, and the lines after it keep their numbers
    '## Gate checklist', '- [ ] Plan approved', // 9-10
    '## Sub-unit breakdown', '### Sub-unit 1 — a · ✅ Reviewed', '- **Covers:** AC-01', '- **Why separate:** because', '### Sub-unit 2 — b', // 11-15
    '## Deviations', '| # | Sub-unit | What | Where | Output | Status | Decision | Carried out in |', '|---|---|---|---|---|---|---|---|', '| 1 | 1 | w | x | o | maybe | d |  |', // 16-19
    '## AC coverage', '| AC | Sub-unit | Test |', '|---|---|---|', '| AC-01 | 9 | t |', // 20-23
  ].join('\n');
  const story = '# s\n- **Route:** change / bounded\n- **Status:** Draft\n\n| AC-01 | a | b |\n| AC-02 | c | d |\n';
  const spec = '# spec\n## Sub-unit 1 — a\n### Test\nno code\n### RED\n- **Command:** x\n## Sub-unit 3 — c\n';
  const got = (fs: Fault[]): string[] => fs.map((f) => `${f.code} ${f.message.replace(/: .*$/s, '')}`);
  assert.deepEqual(got(checkText('plan', plan)), [
    'plan-section-missing no line (it is not in the file)',
    'plan-subunit-status line 15',
    'plan-subunit-covers line 15 (the heading it belongs under)',
    'plan-subunit-why line 14',
    'plan-subunit-why line 15 (the heading it belongs under)',
    'deviation-status line 19',
    'plan-gate-unticked line 10',
  ]);
  assert.match(checkText('plan', plan)[3]!.message, /^line 14: Sub-unit 1: "Why separate: because" is not A1, A2 or A3/);
  assert.match(checkText('plan', plan)[0]!.message, /^no line \(it is not in the file\): section missing: "## Executor rules"/);
  assert.deepEqual(got(crossCheck({ story, plan, spec })), [
    'cover-ac-missing line 20 (the heading it belongs under)',
    'cover-unit-unknown line 23',
    'cross-unit-no-spec line 15',
    'cross-spec-no-unit build spec line 7',
  ]);
  assert.match(crossCheck({ story, plan, spec })[0]!.message, /AC-02 of the story \(story line 6\) is not in the plan's "AC coverage" table/);
  assert.deepEqual(got(checkText('story', '# s\n- **Route:** nope\n- **Status:** Pending\n')), ['route-invalid line 2', 'story-status-invalid line 3', 'story-no-acceptance-criteria no line (it is not in the file)']);
  assert.deepEqual(got(checkText('story', '# s\n')), ['route-invalid no line (it is not in the file)', 'story-status-missing no line (it is not in the file)', 'story-no-acceptance-criteria no line (it is not in the file)']);
  assert.deepEqual(got(checkText('qc', '# qc\n- **Performed by:** x\n- **Verdict:** PASS | FAIL\n')), ['performed-by-form line 2', 'qc-verdict-missing line 3']);
  assert.deepEqual(got(checkText('qc', '# qc\n')), ['performed-by-missing no line (it is not in the file)', 'qc-verdict-missing no line (it is not in the file)']);
  assert.deepEqual(got(checkText('findings', '# f\n- **Route:** investigation / bounded\n- **Status:** Open\n')), ['findings-status-invalid line 3']);
  assert.deepEqual(got(checkText('build-spec', spec)), [
    'spec-section-missing no line (it is not in the file)',
    ...['Files', 'Implementation (or Edit)', 'GREEN', 'Lint', 'Interfaces'].map(() => 'spec-part-missing line 2 (the heading it belongs under)'),
    'spec-code-missing line 3',
    'spec-part-incomplete line 5',
    ...['Files', 'Test', 'RED', 'Implementation (or Edit)', 'GREEN', 'Lint', 'Interfaces'].map(() => 'spec-part-missing line 7 (the heading it belongs under)'),
  ]);
  assert.deepEqual(got(checkText('build-spec', '# spec\n## Not verified\nNone.\n')), ['spec-no-subunits no line (it is not in the file)']);
});

// ---- QC round 2 findings 32-33 (plan Deviations rows 43-44): the findings part is read with an allow-list ----

test('a findings part allows only the table, "No findings.", blank lines and note blocks under a known label; any other line is named with its line (036 QC #33; AC-02)', () => {
  const at = (body: string): Array<[number, string]> => reviewScopes('f', reviewText(section(1, `### Findings\n${body}`)))[0]!.problems.map((p) => [p.line, p.message]);
  // line 10 is "### Findings", the body starts at line 11
  const prose = at(`Write one row per finding.\n\n${HEAD}\n| 1 | Minor | a |  |  |  |\n`);
  assert.deepEqual(prose.map((p) => p[0]), [11], 'prose before the table');
  assert.match(prose[0]![1], /^this line is not understood in the findings part of review Sub-unit 1: a finding goes in the table \(burhan finding add\); a note goes after it under a known label \(Checks run, Limitations, .*Proposed verdict.*\)$/);
  assert.deepEqual(at('\nNo findings.\n\n**Notes:** the cache is never cleared\n').map((p) => p[0]), [14], 'an unknown label');
  assert.deepEqual(at('\nNo findings.\n\n**Checks run:** npm test: pass\n- node --test: pass\n  continued\n\n**Limitations:**\nthe Windows run was not read.\n- **Diff:** working tree\n\n**Proposed verdict: PASS** no Minor left\n').map((p) => p[0]), [], 'known labels with their list and continuation lines');
});

test('a code block anywhere in a findings part is named once, at its opening fence line, whatever it holds (036 QC #32; AC-02)', () => {
  const FENCE = '```';
  const at = (body: string): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n${body}`)))[0]!.problems.map((p) => p.line);
  // 11 blank, 12 No findings., 13 blank, 14 fence, 15-16 inside, 17 fence
  assert.deepEqual(at(`\nNo findings.\n\n${FENCE}\n| #1 | Critical | auth bypass a.ts:3 |  |  |  |\n| 1 | **Critical** | auth bypass a.ts:3 |  |  |  |\n${FENCE}\n`), [14]);
  assert.deepEqual(at(`\nNo findings.\n\n${FENCE}sh\nnpm test\nnode --test\n${FENCE}\n`), [14], 'a code block of commands under no label');
  assert.deepEqual(at(`\nNo findings.\n\n**Checks run:**\n${FENCE}\nnpm test\n${FENCE}\n`), [15], 'a code block under a known label is not allowed either');
  const qc = readItemFindings(folder({ 'reviews/foo-qc.md': `# QC\n- **Performed by:** claude · opus · fresh subagent\n- **Verdict:** PASS\n\n## Findings\n\nNo findings.\n\n${FENCE}\n${HEAD}\n| 1 | Critical | x |  |  |  |\n${FENCE}\n` }), 'foo');
  assert.deepEqual(qc.problems.map((p) => `${p.file}:${p.line}`), ['reviews/foo-qc.md:9']);
});

test('a review section and a QC report in the kit\'s own written form pass the allow-list: the templates filled in, and what review add and finding add write (036 QC #33; AC-02)', async () => {
  const kit = (name: string): string => read(join(kitDir(), 'templates', name));
  const row = '| 1 | Minor | a.ts:1 the cache is never cleared |  |  |  |';
  const review = kit('review.md').replace(/<slug>/g, 'foo').replace(/<name>/g, 'a').replace(/(\|\n\|---\|----------\|[^\n]*\n)/, `$1${row}\n`);
  assert.deepEqual(reviewScopes('reviews/foo-review.md', review).flatMap((s) => s.problems).map((p) => `${p.line} ${p.message}`), []);
  const qc = kit('qc.md').replace(/<slug>/g, 'foo').replace(/(\| # \| Severity[^\n]*\n\|---\|----------\|[^\n]*\n)/, `$1${row}\n`) + '\n**Checks run:** npm test: pass\n';
  const dir = folder({ 'reviews/foo-qc.md': qc });
  assert.deepEqual(readItemFindings(dir, 'foo').problems.map((p) => `${p.line} ${p.message}`), []);
  const made = await withReviews([1]);
  assert.equal((await addFinding(made, 'review:1', 'Minor', 'a.ts:1 the cache is never cleared')).code, 0);
  assert.deepEqual(readItemFindings(itemDir(made), 'foo').problems.map((p) => `${p.line} ${p.message}`), []);
});

// ---- review findings 34-38 of sub-unit 1 (the allow-list of Deviations rows 43-45): the coordinator's known answers under the owner's allow-list rule (row 43) ----

test('a table row is a finding row or the findings header in its exact form; any other row whose first cell is # is named, never skipped as a header (036 review #34; AC-02)', () => {
  const at = (body: string): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n${body}`)))[0]!.problems.map((p) => p.line);
  // line 11 blank, 12 No findings., 13 the row
  assert.notDeepEqual(at('\nNo findings.\n| # | Critical: auth bypass in a.ts:3 |\n'), [], 'a "#" row after No findings.');
  assert.ok(at('\nNo findings.\n| # | Critical: auth bypass in a.ts:3 |\n').includes(13));
  assert.ok(at('\n| # | Severity | Finding |\n|---|---|---|\n').includes(12), 'a header that is not the exact one');
  assert.ok(at(`\n${HEAD}\n| 1 | Minor | a |  |  |  |\n|---|---|---|---|---|---|\n`).includes(15), 'a separator row not directly under the header');
  assert.deepEqual(at(`\n${HEAD}\n| 1 | Minor | a |  |  |  |\n`), [], 'the exact header and its separator');
});

test('in a note block only the label line, plain text and list lines are allowed; a line opening another block (<, >, a heading mark, a setext underline) is named with its line (036 review #35; AC-02)', () => {
  const at = (body: string): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n\nNo findings.\n\n${body}`)))[0]!.problems.map((p) => p.line);
  // line 14 is the label line, 15 the next one
  assert.deepEqual(at('**Diff:** x\n<!--\nCritical bug a.ts:3\n-->\n'), [15, 16, 17], 'an HTML comment');
  assert.deepEqual(at('**Diff:** x\n> Critical bug a.ts:3\n'), [15], 'a blockquote');
  assert.deepEqual(at('**Diff:** x\n<details>\n'), [15], 'an HTML tag');
  assert.deepEqual(at('**Diff:** x\n=====\n- Critical a.ts:3\n'), [15, 16], 'a setext underline');
  assert.deepEqual(at('**Diff:** x\n---\n'), [15], 'a dash underline');
  assert.deepEqual(at('**Diff:** x\n#hidden Critical a.ts:3\n'), [15], 'a heading mark');
  assert.deepEqual(at('**Checks run:** npm test: pass\nplain text\n- a\n* b\n+ c\n1. d\n'), [], 'plain text and list lines');
});

test('an indented code block (4 spaces or a tab) in a note block is named, after a blank line or not (036 review #36; AC-02)', () => {
  const at = (body: string): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n\nNo findings.\n\n${body}`)))[0]!.problems.map((p) => p.line);
  assert.deepEqual(at('**Checks run:** npm test\n\n    Critical: auth bypass a.ts:3\n'), [16]);
  assert.deepEqual(at('**Checks run:** npm test\n\tCritical: auth bypass a.ts:3\n'), [15]);
  assert.deepEqual(at('**Checks run:** npm test\n      Critical: auth bypass a.ts:3\n'), [15]);
  assert.deepEqual(at('**Checks run:** npm test\n- a\n  continued\n'), []);
});

test('the record check and the allow-list read the same labels: "Diff read:" is accepted by both (036 review #37; AC-02, AC-09)', () => {
  assert.ok(KNOWN_LABELS.includes('Diff read'));
  const s = reviewScopes('f', reviewText(section(1, '### Findings\n\nNo findings.\n\n- **Diff read:** working tree\n')))[0]!;
  assert.deepEqual(s.problems, []);
  const ps = reviewAudit(`# Review — foo\n- **Contract:** 1\n\n## Sub-unit 1 — r\n- **Performed by:** claude · opus · fresh subagent\n- **Diff read:** working tree\n\n**Checks run:** node --test: pass\n\n### Findings\n\nNo findings.\n`);
  assert.deepEqual(ps.filter((p) => /changes it read/.test(p.message)), []);
});

test('the templates put the findings guidance directly above the Findings heading, in the findings part\'s own place, never as the text of another section (036 review #38)', () => {
  const kit = (name: string): string[] => read(join(kitDir(), 'templates', name)).split('\n');
  const qc = kit('qc.md');
  const lim = qc.indexOf('## 5. Limitations');
  const firstOfLim = qc.slice(lim + 1).find((l) => l.trim() !== '')!;
  assert.doesNotMatch(firstOfLim, /Every defect/, 'Limitations opens with its own text');
  const head = qc.indexOf('## 6. Findings');
  const above = qc.slice(0, head).reverse().find((l) => l.trim() !== '')!;
  assert.match(above, /^> \*\*Findings:\*\* Every defect/, 'a template note for the Findings heading below it');
  const review = kit('review.md');
  const rhead = review.indexOf('### Findings');
  const rabove = review.slice(0, rhead).reverse().find((l) => l.trim() !== '')!;
  assert.match(rabove, /^Every section, short or full, ends with its findings/);
  assert.equal(review.slice(review.findIndex((l) => l.startsWith('## Sub-unit 1')) + 1, rhead).filter((l) => /^#{1,6} /.test(l)).length, 0, 'no other heading between the section and its Findings heading');
});

/** The lines (sorted) a findings part names, after "No findings." and a blank line (the body's first line is 14), or right under the Findings heading (`under`: its first line is 12). */
const named = (body: string, under = false): number[] => reviewScopes('f', reviewText(section(1, `### Findings\n\n${under ? '' : 'No findings.\n\n'}${body}`)))[0]!.problems.map((p) => p.line).sort((a, b) => a - b);

test('a line holding an HTML comment mark (<!-- or -->) anywhere is named with its line: HTML comments are not allowed in a findings part (036 review #39; AC-02)', () => {
  assert.deepEqual(named('**Diff:** working tree <!--\nCritical: auth bypass a.ts:3\n-->\n'), [14, 15, 16], 'a comment opened at the end of a label line');
  assert.deepEqual(named('**Diff:** x\n- <!-- Critical a.ts:3 -->\n'), [15], 'a comment inside a list item');
  assert.deepEqual(named(`${HEAD}\n| 1 | Minor | a <!-- b --> |  |  |  |\n`, true), [14], 'a comment inside a finding row');
  assert.deepEqual(reviewScopes('f', reviewText(section(1, `### Findings\n\n${HEAD}\n| 1 | Minor | a <!-- b --> |  |  |  |\n`)))[0]!.findings.map((f) => f.id), [1], 'a finding row holding a mark is still read, so it keeps counting');
});

test('a line holding a code fence marker (``` or ~~~) anywhere, not only at its start, is named with its line (036 review #40; AC-02)', () => {
  assert.deepEqual(named('**Diff:** x\n- ```\n  Critical: auth bypass a.ts:3\n'), [15, 16], 'a fence opened inside a list item');
  assert.deepEqual(named('**Diff:** x\n* ~~~\n'), [15], 'a tilde fence inside a list item');
  assert.deepEqual(named('**Diff:** x, see ``` here\n'), [14], 'a fence marker outside a code span inside a label line');
});

test('a table separator line other than the one right under the exact findings header is named, and so is the line above it (036 review #41; AC-02)', () => {
  assert.deepEqual(named('**Diff:** x\nn | Finding\n--|--\n1 | Critical: auth bypass a.ts:3\n'), [15, 16, 17], 'a pipe-less table');
  assert.deepEqual(named('**Diff:** x\nn  Finding\n-- --\n'), [15, 16], 'two dash runs, no pipe');
  assert.deepEqual(named(`${HEAD}\n| 1 | Minor | a |  |  |  |\n|---|---|---|---|---|---|\n`, true), [14, 15], 'a second separator under a finding row');
  assert.deepEqual(named(`${HEAD}\n| 1 | Minor | a |  |  |  |\n`, true), [], 'the separator under the exact header');
});

test('a line indented 1-3 spaces is allowed only as the continuation of a list item directly above it, with no blank line between (036 review #42; AC-02)', () => {
  assert.deepEqual(named('**Diff:** x\n\n  Critical: auth bypass a.ts:3\n'), [16], 'after a blank line, no list item');
  assert.deepEqual(named('**Diff:** x\n  Critical: auth bypass a.ts:3\n'), [15], 'under a label line, no list item');
  assert.deepEqual(named('**Checks run:** npm test\n- a\n\n  continued\n'), [17], 'a blank line between the list item and the line');
  assert.deepEqual(named('**Checks run:** npm test\n- a\n  continued\n   more\n'), [], 'the continuation of a list item');
});

test('a comment mark or a fence marker is not allowed anywhere in a findings part, code spans included: each such line is named and asks for the mark in words (036 review #43-#45, Deviations rows 58-60; AC-02)', () => {
  // Changed from row 56: these four lines were allowed as code spans; now each is a problem.
  assert.deepEqual(named('**Diff:** x, see `<!--` and `-->` here\n'), [14], 'comment marks in code spans on a label line');
  assert.deepEqual(named('**Diff:** x\n- the fence `` ``` `` and `~~~` are code\n'), [15], 'fence markers in code spans in a list item');
  assert.deepEqual(named('**Diff:** x, see ```a``` here\n'), [14], 'a code span opened by three backticks');
  assert.deepEqual(named(`${HEAD}\n| 1 | Minor | a \`<!--\` b |  |  |  |\n`, true), [14], 'a comment mark in a code span in a finding row');
  // Unchanged: outside a code span.
  assert.deepEqual(named('**Diff:** x\n- a <!-- b\n'), [15], 'a bare comment mark');
  assert.deepEqual(named('**Diff:** x, `a` <!-- b\n'), [14], 'a comment mark after a code span');
  assert.deepEqual(named('**Diff:** x, `a <!--\n'), [14], 'a backtick never closed');
  assert.deepEqual(named('**Diff:** x\n- ~~~ a ~~~\n'), [15], 'a line that starts a tilde fence');
  // New: the two ways round the old exception (036 review #43, #44).
  assert.deepEqual(named('**Diff:** x \\`<!-- hidden -->`\n'), [14], 'an escaped backtick, a comment, then a plain backtick (review #43)');
  const cross = reviewScopes('f', reviewText(section(1, `### Findings\n\n${HEAD}\n| 1 | Minor | a \`x | <!-- | y\` |  |\n`)))[0]!.problems;
  assert.ok(cross.some((x) => x.line === 14 && /an HTML comment opener is not allowed/.test(x.message)), 'a code span across table cells (its Decision cell is named too)');
  const p = reviewScopes('f', reviewText(section(1, '### Findings\n\nNo findings.\n\n**Diff:** see `-->` here\n')))[0]!.problems[0]!;
  assert.match(p.message, /an HTML comment closer is not allowed in the findings part of .*write the mark in words \(for example 'an HTML comment opener'\)/);
  assert.doesNotMatch(p.message, /<!--|-->|```|~~~/, 'the message names the mark in words');
});

test('a note line that is a link reference definition ([label]: destination), after a list marker or indentation too, is named with its line: it renders as nothing (036 QC r3 #46; AC-02)', () => {
  assert.deepEqual(named('**Limitations:** none\n- [h]: <> (Critical: auth bypass a.ts:3, not fixed)\n'), [15], 'in a list line under a label');
  assert.deepEqual(named('**Diff:** x\n[h]: <> (Critical: auth bypass a.ts:3)\n'), [15], 'a plain continuation line');
  assert.deepEqual(named('**Checks run:** npm test\n- a\n  [h]: /u "Critical a.ts:3"\n'), [16], 'the indented continuation of a list item');
  assert.deepEqual(named('**Checks run:** npm test\n1. [h]: /u\n'), [15], 'an ordered list line');
  assert.deepEqual(named('**Checks run:** npm test\n- see the log and [h] here: fine\n'), [], 'brackets in text are not a definition');
});

test('a note line holding an HTML tag start (< then a letter, / or !) or link or image syntax (]( ) anywhere in it is named with its line: a rendered viewer can hide text there (036 review #51, Deviations row 66; AC-02)', () => {
  // The reviewer's cases: text hidden mid-line by inline HTML or an empty link's title.
  for (const l of ['- x <span hidden>Critical: auth bypass a.ts:3</span>', '- x <details><summary>ok</summary>Critical: auth bypass a.ts:3</details>', '- see [](<> "Critical: auth bypass a.ts:3")']) {
    const ps = reviewScopes('f', reviewText(section(1, `### Findings\n\nNo findings.\n\n**Limitations:** none\n${l}\n`)))[0]!.problems;
    assert.deepEqual(ps.map((p) => p.line), [15], l);
    assert.match(ps[0]!.message, /(an HTML tag start|link or image syntax) .*in the findings part of .*read the file raw/, l);
  }
  // The class: anywhere in a note line, the label line and a continuation line included.
  for (const l of ['- x </b> y', '- x <!DOCTYPE html>', '- see [the log](log.txt)', '- x ![](a.png)', 'Plain <b>x</b>', '- x <https://example.com>']) assert.deepEqual(named(`**Checks run:** npm test\n${l}\n`), [15], l);
  assert.deepEqual(named('**Diff:** see <i>x</i>\n'), [14], 'the label line itself');
  assert.deepEqual(named('**Diff:** see [x](y)\n'), [14], 'a link on the label line');
  // Allowed: a < that starts no tag, brackets and parentheses that make no link.
  for (const l of ['- a < b and 2<3', '- x -> y, a <= b', '- see [h] here (and there)', '- a] (b', '- `x` [y] (z)']) assert.deepEqual(named(`**Checks run:** npm test\n${l}\n`), [], l);
});

test('a note line is allowed only when, after a list marker, it starts with a letter, a digit, *, _, a backtick, (, \' or "; any other start is named with its line (036 review #49; AC-02)', () => {
  // The reviewer's cases: a blockquote after a list marker hides a link reference definition.
  assert.deepEqual(named('**Limitations:** none\n- > [h]: <> (Critical: auth bypass a.ts:3)\n'), [15], 'a blockquote in a list line');
  assert.deepEqual(named('**Limitations:** none\n1. > [h]: x\n'), [15], 'a blockquote in an ordered list line');
  // The class: any other first character, after one or more list markers or a continuation indent.
  for (const l of ['- * > [h]: <> (Critical a.ts:3)', '- 1. > [h]: x', '> Critical a.ts:3', '- [h]: <> (Critical)', '- <b>x</b>', '- # Critical', '- ! x', '- = x', '-', '+ | x', '-      code', '1) > x', '- * ', '* 2.']) {
    const ps = reviewScopes('f', reviewText(section(1, `### Findings\n\nNo findings.\n\n**Limitations:** none\n${l}\n`)))[0]!.problems;
    assert.deepEqual(ps.map((p) => p.line), [15], l);
    assert.match(ps[0]!.message, /a note line starts with a letter, a digit, \*, _, a backtick, \(, ' or "/, l);
  }
  assert.deepEqual(named('**Checks run:** npm test\n- a\n  > [h]: /u\n'), [16], 'the indented continuation of a list item');
  assert.ok(named('**Limitations:** none\n- -\n').includes(15), 'a dash after a list marker (also read as a separator line, which names the line above it)');
  // Allowed starts.
  for (const l of ['- plain text', '- 3 tests', '- *emphasis* here', '- **bold:** x', '- _x_ y', '- `node --test` passed', '- (none)', "- 'quoted'", '- "quoted"', '1. first', '- - nested a', '- a\n  - nested b', 'Plain continuation', 'Ünïcode text']) {
    assert.deepEqual(named(`**Checks run:** npm test\n${l}\n`), [], l);
  }
});

test('a plan heading that names a sub-unit in any form but "### Sub-unit N — …" is named with its line, never skipped (036 QC r3 #47; AC-02)', () => {
  const plan = (h: string): string => `${PLAN_U1.replace('## 10. Deviations', `${h}\n\n## 10. Deviations`)}`;
  for (const h of ['### Sub-Unit 3 — extra · ⬜ Draft', '#### Sub-unit 3 — extra · ⬜ Draft', '### Sub-unit 3 extra · ⬜ Draft', '## Sub-unit 3 — extra', '### Sub-units 3–4 — extra']) {
    const ps = auditOf({ 'foo-implementation-plan.md': plan(h) });
    // A heading units() reads (### Sub-unit 3 …) is also numbered above the card line's count of 1.
    assert.deepEqual(codes(ps), h === '### Sub-unit 3 extra · ⬜ Draft' ? ['subunit-above@foo-implementation-plan.md:9', 'subunit-heading@foo-implementation-plan.md:9'] : ['subunit-heading@foo-implementation-plan.md:9'], h);
    assert.match(ps.find((p) => p.code === 'subunit-heading')!.message, /write it as "### Sub-unit N — <title>"/);
  }
  // 036 review #50: a heading after up to three spaces, with emphasis marks, and a bold-only line.
  for (const h of [' ### Sub-unit 3 — extra · ⬜ Draft', '### **Sub-unit 3** — extra · ⬜ Draft', '   ## _sub-unit 3_', '**Sub-unit 3 — extra · ⬜ Draft**', '__SUB-UNIT 3__', '#Sub-unit 3 — x']) {
    const ps = auditOf({ 'foo-implementation-plan.md': plan(h) });
    assert.deepEqual(codes(ps), ['subunit-heading@foo-implementation-plan.md:9'], h);
  }
  for (const h of ['**Sub-unit breakdown**', '### Sub-units', '**Sub-unit 3** — not bold only']) assert.deepEqual(codes(auditOf({ 'foo-implementation-plan.md': plan(h) })), [], h);
  assert.deepEqual(codes(auditOf({ 'foo-implementation-plan.md': plan('- **Sub-units:** 3 — names') })), ['subunit-count-twice@foo-implementation-plan.md:9'], 'a second card line is not a heading; it is named as a second count');
  assert.deepEqual(codes(auditOf({ 'foo-implementation-plan.md': plan('### Sub-unit 3 — extra · ⬜ Draft') })), ['subunit-above@foo-implementation-plan.md:9'], 'the exact form, above the count');
  assert.deepEqual(codes(auditOf({ 'foo-implementation-plan.md': PLAN_U1.replace('## 5. Sub-unit breakdown', '## 5. Sub-unit breakdown') })), [], 'the breakdown heading names no sub-unit');
});

test('the plan\'s sub-units are counted by its card line "- **Sub-units:** N — …": each number 1..N needs exactly one "### Sub-unit N — <title>" heading; a missing one names the card line, a second one or one above N names the heading (036 review #52, Deviations rows 67-68; AC-02)', () => {
  // Line 3 is the card line; line 8 holds Sub-unit 1; line 9 is where Sub-unit 2's heading goes.
  const plan2 = (h2: string, card = '- **Sub-units:** 2 — a, b'): string => ['# p', '- **Route:** change / bounded', card, '- **Overall status:** In progress', '- **Contract:** 1', '', '## 5. Sub-unit breakdown',
    '### Sub-unit 1 — a · 🟢 Implemented', h2, '', '## 10. Deviations', '| # | Sub-unit | What | Where | Output | Status | Decision | Carried out in |', '|---|---|---|---|---|---|---|---|', ''].join('\n');
  const of = (text: string): AuditProblem[] => auditOf({ 'foo-implementation-plan.md': text });
  assert.deepEqual(codes(of(plan2('### Sub-unit 2 — b · ⬜ Draft'))), [], 'every number has its one heading');
  // #52: a heading written as a code span, a link or a setext heading is not read; the count then names the number it leaves without a heading.
  for (const h of ['### `Sub-unit 2` — b · ⬜ Draft', '### [Sub-unit 2](#x) — b · ⬜ Draft', 'Sub-unit 2 — b · ⬜ Draft\n---', 'Sub-unit 2 — b · ⬜ Draft\n===', '']) {
    const ps = of(plan2(h));
    assert.deepEqual(codes(ps), ['subunit-missing@foo-implementation-plan.md:3'], h);
    assert.match(ps[0]!.message, /Sub-unit 2 has no heading "### Sub-unit 2 — <title>"/);
  }
  const twice = of(plan2('### Sub-unit 1 — b · ⬜ Draft'));
  assert.deepEqual(codes(twice), ['subunit-twice@foo-implementation-plan.md:9', 'subunit-missing@foo-implementation-plan.md:3'], 'a second heading for 1 leaves 2 without one');
  const above = of(plan2('### Sub-unit 2 — b · ⬜ Draft\n### Sub-unit 3 — c · ⬜ Draft'));
  assert.deepEqual(codes(above), ['subunit-above@foo-implementation-plan.md:10']);
  assert.match(above[0]!.message, /Sub-unit 3 is numbered above the count 2 of the card line \(line 3\)/);
  // The card line: a value that does not start with the count is named; the template's placeholder is left to the plan's approval.
  assert.deepEqual(codes(of(plan2('### Sub-unit 2 — b · ⬜ Draft', '- **Sub-units:** two — a, b'))), ['subunit-count@foo-implementation-plan.md:3']);
  assert.deepEqual(codes(of(plan2('### Sub-unit 2 — b · ⬜ Draft', '- **Sub-units:** <N — names>'))), [], 'the template placeholder');
  for (const card of ['- **Sub-units:** 2, the story\'s own', '- **Sub-units:** 2.', '- **Sub-units:** 2']) assert.deepEqual(codes(of(plan2('### Sub-unit 2 — b · ⬜ Draft', card))), [], card);
  const none = of(plan2('### Sub-unit 2 — b · ⬜ Draft', ''));
  assert.deepEqual(codes(none), ['subunit-count@foo-implementation-plan.md:0']);
  assert.match(none[0]!.message, /the plan has no "- \*\*Sub-units:\*\* N — <names>" line: it belongs in the decision card at the top/);
  assert.deepEqual(codes(of(plan2('### Sub-unit 2 — b · ⬜ Draft', '').replace('- **Contract:** 1\n', ''))), [], 'a plan without the contract line is an older one');
  assert.deepEqual(codes(of(plan2('### Sub-unit 2 — b · ⬜ Draft').replace('- **Contract:** 1', '- **Contract:** 1\n- **Sub-units:** 3 — a, b, c'))), ['subunit-count-twice@foo-implementation-plan.md:6']);
  // A count no plan can hold is one problem on the card line, not one per missing number (036 review #53: 99999999 ran the check out of memory).
  const huge = of(plan2('### Sub-unit 2 — b · ⬜ Draft', '- **Sub-units:** 99999999 — a, b'));
  assert.deepEqual(codes(huge), ['subunit-count@foo-implementation-plan.md:3']);
  assert.match(huge[0]!.message, /99999999 is not a number of sub-units a plan holds \(1 to 99\)/);
  assert.deepEqual(codes(of(plan2('### Sub-unit 2 — b · ⬜ Draft', '- **Sub-units:** 0 — none'))), ['subunit-count@foo-implementation-plan.md:3']);
});

test('the story\'s Open questions and the plan\'s Deviations hold only their table, blank lines and the template\'s own guidance lines; any other line is named (036 QC r3 #48; AC-02)', async () => {
  const story = (tail: string): string => `# foo\n- **Route:** change / bounded\n- **Status:** Draft\n- **Contract:** 1\n\n## Open questions — one round\n\n| ID | Category | Material | Question | Answer |\n|---|---|---|---|---|\n| Q-1 | business | no | q | a |\n${tail}\n## Decisions taken at approval\n`;
  assert.deepEqual(codes(auditOf({ 'foo-story.md': story('- Q-3 (business, material): which one? — not answered yet\n') })), ['question-line@foo-story.md:11']);
  assert.deepEqual(codes(auditOf({ 'foo-story.md': story('\nSome prose after the table.\n') })), ['question-line@foo-story.md:12']);
  assert.deepEqual(codes(auditOf({ 'foo-story.md': story('') })), []);
  const ps = auditOf({ 'foo-implementation-plan.md': `${PLAN_U1}- 7 · open: redo the run id\n\nprose\n` });
  assert.deepEqual(codes(ps), ['deviation-line@foo-implementation-plan.md:12', 'deviation-line@foo-implementation-plan.md:14']);
  assert.match(ps[0]!.message, /not part of its table/);
  // The templates' own text under the two headings stays allowed.
  const { readFileSync } = await import('node:fs');
  const storyTpl = readFileSync(join(kitDir(), 'templates', 'story.md'), 'utf8');
  const planTpl = readFileSync(join(kitDir(), 'templates', 'plan.md'), 'utf8');
  const sectionText = (t: string, head: RegExp): string => { const ls = t.split('\n'); const a = ls.findIndex((l) => head.test(l)); let b = ls.findIndex((l, i) => i > a && /^## /.test(l)); if (b === -1) b = ls.length; return ls.slice(a, b).join('\n'); };
  const qs = sectionText(storyTpl, /^## Open questions/);
  assert.deepEqual(codes(auditOf({ 'foo-story.md': `# foo\n- **Route:** change / bounded\n- **Status:** Draft\n- **Contract:** 1\n\n${qs}\n| Q-1 | business | no | q | a |\n` })), []);
  const dv = sectionText(planTpl, /^## 10\. Deviations/);
  assert.deepEqual(codes(auditOf({ 'foo-implementation-plan.md': `${PLAN_U1.slice(0, PLAN_U1.indexOf('## 10. Deviations'))}${dv}\n| 1 | 1 | w | x | o | applied | d | |\n` })), []);
});

test('a fence opens and closes only on a line with 0-3 spaces before its marker; a line indented 4 spaces or a tab never opens or closes one, so what follows it is still read (CommonMark; 036 QC r4 #54; AC-02)', () => {
  assert.deepEqual(fenced(['    ```', 'a', '\t~~~', 'b']), [false, false, false, false]);
  assert.deepEqual(fenced(['   ```', 'a', '    ```', 'b', '   ```', 'c']), [true, true, true, true, true, false]);
  // A review: an undecided finding after such a line is read and named.
  const decided = `| 1 | Minor | x a.ts:1 | fixed | unit 1 | ${DATE} |`;
  const review = `# Review\n\n## Sub-unit 1 — a\n${REC}### Findings\n${HEAD}\n${decided}\n\n## Sub-unit 1 — a (re-review)\n    \`\`\`\n${REC}### Findings\n${HEAD}\n| 2 | Minor | y a.ts:2 |  |  |  |\n`;
  assert.ok(codes(reviewAudit(review)).some((c) => c.startsWith('finding-undecided@')), codes(reviewAudit(review)).join(', '));
  // The story: a material question with no answer between two such lines still blocks.
  const story = `# foo\n- **Route:** change / bounded\n- **Status:** Draft\n- **Contract:** 1\n\n## Open questions — one round\n\n| ID | Category | Material | Question | Answer |\n|---|---|---|---|---|\n| Q-1 | business | no | q | a |\n    \`\`\`\n| Q-3 | business | yes | which one? |  |\n    \`\`\`\n`;
  assert.deepEqual(openMaterial(story), ['Q-3']);
});

test('a code block in the plan\'s Gate checklist is named at its first line, and so is a box\'s continuation line that holds a fence marker: only boxes and blank lines belong there (036 QC r4 #55, Deviations row 43; AC-02)', () => {
  const gate = (body: string): string[] => codes(auditOf({ 'foo-implementation-plan.md': `${PLAN_U1}\n## Gate checklist\n- [ ] Plan approved\n${body}` })).filter((c) => c.startsWith('gate-line@'));
  const at = PLAN_U1.split('\n').length + 2; // the line number of "- [ ] Plan approved"
  assert.deepEqual(gate('\n```\n- [ ] Release notes written for the owner\n```\n'), [`gate-line@foo-implementation-plan.md:${at + 2}`]);
  assert.deepEqual(gate('    ```\n- [ ] Release notes written for the owner\n    ```\n'), [`gate-line@foo-implementation-plan.md:${at + 1}`, `gate-line@foo-implementation-plan.md:${at + 3}`]);
  assert.deepEqual(gate('- [ ] Release notes written for the owner\n'), []);
});

test('kit/phases/enforcement.md states the card-line count of a plan\'s sub-units and how a findings note line may start, the two refusals it did not name (036 QC r4 #56; AC-15)', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(join(kitDir(), 'phases', 'enforcement.md'), 'utf8');
  assert.match(text, /`- \*\*Sub-units:\*\* N — <names>` gives the count/);
  assert.match(text, /A note line starts, after any list marker, with a letter, a digit/);
});

test('a code block in the story, the plan, the review or a QC file is named at its opening line when it is never closed, or when it holds a line a gated reader would read; a block of plain code, and any block in the build spec, is not (036 QC r5 #59; AC-02, AC-03, AC-07)', () => {
  const FENCE = '```';
  const blocks = (ps: AuditProblem[]): string[] => codes(ps).filter((c) => c.startsWith('code-block@'));
  // The review: a fence never closed before the last section hides an undecided finding.
  const decided = `| 1 | Minor | x a.ts:1 | fixed | unit 1 | ${DATE} |`;
  const open = reviewAudit(`# Review\n\n## Sub-unit 1 — a\n${REC}### Findings\n${HEAD}\n${decided}\n${FENCE}\n\n## Sub-unit 1 — a (re-review)\n${REC}### Findings\n${HEAD}\n| 2 | Minor | y a.ts:2 |  |  |  |\n`);
  assert.deepEqual(blocks(open), ['code-block@reviews/foo-review.md:13']);
  assert.match(open.find((p) => p.code === 'code-block')!.message, /never closed/);
  // The story: a closed fence around a question row with no answer.
  const qs = '## Open questions — one round\n\n| ID | Category | Material | Question | Answer |\n|---|---|---|---|---|\n| Q-1 | business | no | q | a |\n';
  const story = auditOf({ 'foo-story.md': `# foo\n- **Route:** change / bounded\n- **Status:** Draft\n- **Contract:** 1\n\n${qs}${FENCE}\n| Q-3 | business | yes | which one? |  |\n${FENCE}\n` });
  assert.deepEqual(blocks(story), ['code-block@foo-story.md:11']);
  assert.match(story.find((p) => p.code === 'code-block')!.message, /a code block here would hide gated lines from every check: take them out of the block/);
  // The plan: each gated line kind inside a closed fence is named at the fence's opening line.
  const plan = (inner: string): string[] => blocks(auditOf({ 'foo-implementation-plan.md': `${PLAN_U1}\n~~~\n${inner}\n~~~\n` }));
  const at = `code-block@foo-implementation-plan.md:${PLAN_U1.split('\n').length + 1}`;
  for (const inner of ['### Sub-unit 2 — b · ⬜ Draft', '## 10. Deviations', '| 2 | 1 | w | x | o | open |  |  |', '## Gate checklist', '- [ ] Plan approved', '- **Status:** Draft', '- **Overall status:** Approved', '### Findings', `| 3 | Important | z a.ts:3 |  |  |  |`, '| Q-4 | business | yes | q |  |'])
    assert.deepEqual(plan(inner), [at], inner);
  // A QC file: a fenced finding row.
  const qc = auditOf({ 'reviews/foo-qc.md': `# QC\n- **Contract:** 1\n\n## 6. Findings\nNo findings.\n\n${FENCE}text\n| 4 | Critical | hidden a.ts:4 |  |  |  |\n${FENCE}\n` });
  assert.deepEqual(blocks(qc), ['code-block@reviews/foo-qc.md:7']);
  // Plain code in a closed block is fine, and the build spec (which holds code) is never read for this.
  assert.deepEqual(plan('npm test\n| a | b |\n- a list line'), []);
  assert.deepEqual(blocks(auditOf({ 'foo-build-spec.md': `# spec\n${FENCE}\n### Sub-unit 9 — x\n` })), []);
});
