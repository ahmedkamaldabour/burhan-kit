import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cli, planFile, projectWithItem, read, write } from './item-fixture.js';
import { addFinding, addQc, BY, OWNER, reviewsDecided, withReviews } from './findings-fixture.js';
import { runCli } from '../src/main.js';
import { capture } from './helpers.js';

/** Item foo with ten findings entered in mixed order: six Minor, three Important, one Critical. Their numbers are 1 to 10, in the order of entry. */
async function ten(): Promise<string> {
  const dir = await withReviews([1, 2]);
  const order = ['Minor', 'Important', 'Minor', 'Critical', 'Minor', 'Important', 'Minor', 'Minor', 'Important', 'Minor'];
  for (const [i, severity] of order.entries()) {
    const r = await addFinding(dir, `review:${1 + (i % 2)}`, severity, `src/part${i}.ts:${10 + i} the check in part ${i} repeats the same work on every call`);
    assert.equal(r.code, 0, r.err);
  }
  return dir;
}

/** Item foo at the stage "all sub-units reviewed": story approved, plan In progress, both sub-units Reviewed (each with a review section). */
async function reviewed(): Promise<string> {
  const dir = await projectWithItem();
  assert.equal((await cli(dir, ['approve', 'story', 'foo', '--by', OWNER])).code, 0);
  for (const n of [1, 2]) await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', String(n), '--by', BY]);
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** In progress').replace(/· ⬜ Draft$/gm, '· ✅ Reviewed'));
  return dir;
}

test('finding list with 10 undecided findings: a counts header, most serious first, one line each, at most 25 lines and 3,500 characters (AC-01)', async () => {
  const dir = await ten();
  const r = await cli(dir, ['finding', 'list', 'foo']);
  assert.equal(r.code, 0, r.err);
  const lines = r.out.trimEnd().split('\n');
  assert.equal(lines[0], 'finding list: foo — 10 findings, 10 without a decision');
  assert.equal(lines[1], "10 findings need the owner's decision, most serious first (1 Critical, 3 Important, 6 Minor):");
  const rows = lines.filter((l) => /^ {2}#\d+ (Critical|Important|Minor) · /.test(l));
  assert.equal(rows.length, 10);
  assert.deepEqual(rows.map((l) => /^ {2}#\d+ (\w+) /.exec(l)![1]), ['Critical', 'Important', 'Important', 'Important', 'Minor', 'Minor', 'Minor', 'Minor', 'Minor', 'Minor']);
  assert.deepEqual(lines.slice(2, 12), rows, 'the ten finding lines follow the counts, with nothing between');
  for (const l of rows) assert.match(l, /^ {2}#\d+ \w+ · review Sub-unit \d · src\/part\d\.ts:\d+ the check in part \d repeats/);
  assert.ok(lines.length <= 25, `${lines.length} lines`);
  assert.ok(r.out.length <= 3500, `${r.out.length} characters`);
});

test('the commands appear once, as a template, and no finding line carries one (AC-02)', async () => {
  const dir = await ten();
  const out = (await cli(dir, ['finding', 'list', 'foo'])).out;
  assert.equal((out.match(/burhan finding decide/g) ?? []).length, 1);
  assert.equal((out.match(/burhan finding discover/g) ?? []).length, 1);
  for (const l of out.split('\n').filter((x) => /^ {2}#\d+ /.test(x))) assert.doesNotMatch(l, /burhan finding/);
  assert.match(out, /^ {2}burhan finding decide foo --said "<the owner's words, quoted>" --by <owner name> --entry "<n> fixed unit:<N>" --entry "<n> discovery <file>" --entry "<n> accepted <reason>"$/m);
  assert.match(out, /^reply like: 1 fixed, 2 discovery, 3 accepted "<reason>" or: all recommendations$/m);
});

test('findings with a decision follow the undecided ones, one line each, and the header counts them (AC-03)', async () => {
  const dir = await ten();
  assert.equal((await cli(dir, ['finding', 'decide', 'foo', '1', '--accepted', 'cosmetic only', '--by', OWNER])).code, 0);
  assert.equal((await cli(dir, ['finding', 'decide', 'foo', '2', '--fixed', 'unit:1', '--by', OWNER])).code, 0);
  const lines = (await cli(dir, ['finding', 'list', 'foo'])).out.trimEnd().split('\n');
  assert.equal(lines[0], 'finding list: foo — 10 findings, 8 without a decision (2 decided)');
  assert.equal(lines[1], "8 findings need the owner's decision, most serious first (1 Critical, 2 Important, 5 Minor):");
  const decided = lines.map((l, i) => (/^ {2}#\d+ \w+ · [^·]+ · (fixed|accepted|discovery) \(/.test(l) ? i : -1)).filter((i) => i >= 0);
  const open = lines.map((l, i) => (/^ {2}#\d+ \w+ · /.test(l) && !decided.includes(i) ? i : -1)).filter((i) => i >= 0);
  assert.equal(decided.length, 2);
  assert.equal(open.length, 8);
  assert.ok(Math.min(...decided) > Math.max(...open), 'the decided findings follow the undecided ones');
  assert.ok(lines.indexOf('decided already:') > Math.max(...open));
});

test('guide at "all sub-units reviewed" prints the same owner view as finding list, and next: points at it instead of repeating it (AC-04)', async () => {
  const dir = await reviewed();
  await addFinding(dir, 'review:1', 'Minor', 'src/a.ts:1 small');
  await addFinding(dir, 'review:2', 'Critical', 'src/b.ts:2 big');
  const list = (await cli(dir, ['finding', 'list', 'foo'])).out;
  const view = list.split('\n').slice(1).join('\n');
  const g = await cli(dir, ['guide', 'foo']);
  assert.equal(g.code, 0, g.err);
  assert.ok(g.out.includes(view), g.out);
  assert.equal((g.out.match(/need the owner's decision/g) ?? []).length, 1);
  assert.doesNotMatch(g.out, /put them to the owner as one question/);
  assert.match(g.out, /^next: the findings of the reviews are not all decided \(2 open\): burhan finding list foo shows the question for the owner, whose answer you record with burhan finding decide, then tick the remaining gates/m);
});

test('guide at "QC passed, not accepted" prints the same owner view (AC-04)', async () => {
  const dir = await reviewed();
  await cli(dir, ['finding', 'add', 'foo', '--in', 'review:1', '--none']);
  await cli(dir, ['finding', 'add', 'foo', '--in', 'review:2', '--none']);
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** Completed'));
  await addQc(dir, 'PASS');
  await addFinding(dir, 'qc', 'Minor', 'src/q.ts:7 a QC finding');
  const list = (await cli(dir, ['finding', 'list', 'foo'])).out;
  const view = list.split('\n').slice(1).join('\n');
  const g = await cli(dir, ['guide', 'foo']);
  assert.match(g.out, /^stage: QC passed, not accepted$/m);
  assert.ok(g.out.includes(view), g.out);
  assert.doesNotMatch(g.out, /put them to the owner as one question/);
  assert.match(g.out, /^next: the findings of the QC are not all decided \(1 open\): burhan finding list foo shows the question for the owner, whose answer you record with burhan finding decide, then ask the owner to accept the QC/m);
});

test('item finish names every open gate with its whole text (AC-10)', async () => {
  const dir = await projectWithItem();
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** In progress').replace(/· ⬜ Draft$/gm, '· ✅ Reviewed'));
  await reviewsDecided(dir);
  const plan = read(planFile(dir));
  const from = plan.indexOf('## Gate checklist');
  const list = plan.slice(from, plan.indexOf('\n## ', from + 5));
  const open = [...list.matchAll(/^- \[ \] (.*)$/gm)].map((m) => m[1]!.trim()).filter((t) => !/^(Close-out|QC|Knowledge review)/i.test(t));
  assert.ok(open.some((t) => t.length > 40), 'the plan has an open gate longer than 40 characters');
  const r = await cli(dir, ['item', 'finish', 'foo']);
  assert.equal(r.code, 2);
  for (const t of open) assert.ok(r.err.includes(`"${t}"`), `the gate is named whole: ${t}`);
});

test('an unknown command, no command and init without --agents print the error and a pointer, not the usage; --help is unchanged (AC-12)', async () => {
  const cases: Array<[string[], RegExp, RegExp]> = [
    [['frobnicate'], /^burhan: unknown command: frobnicate\n/, /burhan --help lists every command/],
    [[], /^burhan: no command given\n/, /burhan --help lists every command/],
    [['init'], /^burhan: init needs --agents claude\[,codex\]\n/, /burhan init --help shows its options/],
  ];
  for (const [args, error, pointer] of cases) {
    const c = capture();
    c.io.interactive = false;
    assert.equal(await runCli(args, c.io), 2, args.join(' '));
    assert.match(c.o.err, error);
    assert.match(c.o.err, pointer);
    assert.equal(c.o.err.trimEnd().split('\n').length, 2, c.o.err);
    assert.equal(c.o.out, '', 'nothing on stdout');
  }
  const help = capture();
  assert.equal(await runCli(['--help'], help.io), 0);
  assert.match(help.o.out, /^usage: burhan <command> \[options\]\n/);
  assert.ok(help.o.out.split('\n').length > 60, 'the full usage is still printed for --help');
  const one = capture();
  assert.equal(await runCli(['finding', '--help'], one.io), 0);
  assert.match(one.o.out, /^ {2}finding add /m);
});

test('with only a Critical open, the reply line and the command offer no accepted option, since a Critical is never accepted (QC finding 1)', async () => {
  const dir = await withReviews([1]);
  await addFinding(dir, 'review:1', 'Critical', 'src/c.ts:3 a critical finding');
  const out = (await cli(dir, ['finding', 'list', 'foo'])).out;
  assert.match(out, /^reply like: 1 fixed, 2 discovery or: all recommendations$/m);
  assert.doesNotMatch(out, /3 accepted|<n> accepted|accepted "<reason>"/);
  assert.match(out, /--entry "<n> discovery <file> \| <why this code is outside the item>"/);
});

test('with a non-Critical finding open, the reply line and the command keep the accepted option (QC finding 1)', async () => {
  const dir = await withReviews([1]);
  await addFinding(dir, 'review:1', 'Critical', 'src/c.ts:3 a critical finding');
  await addFinding(dir, 'review:1', 'Minor', 'src/a.ts:1 a small finding');
  const out = (await cli(dir, ['finding', 'list', 'foo'])).out;
  assert.match(out, /^reply like: 1 fixed, 2 discovery, 3 accepted "<reason>" or: all recommendations$/m);
  assert.match(out, /--entry "<n> accepted <reason>"/);
});
