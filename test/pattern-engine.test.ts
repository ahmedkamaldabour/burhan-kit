import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ere, ereRefusal } from '../src/hooks/core/ere.mjs';
import { patternOf } from '../src/lib/pattern.js';
import { fullRunOf, type FullRun } from '../src/lib/full-run.js';
import { projectKey, summarizeLedger, type LedgerRecord } from '../src/lib/evidence.js';
import { judgeVerify, type VerifyRecord } from '../src/lib/verify.js';
import { packageRoot } from '../src/lib/kit.js';
import { tmpDir } from './helpers.js';
import { planFile, projectWithItem, read, write } from './item-fixture.js';
import { reviewsDecided } from './findings-fixture.js';

// AC-05 to AC-07: the CLI reads a WF_*_REGEX the way the hooks read it, so no pattern can hang it and the two never disagree.

/** [pattern, text, answer]; answer null = the hooks refuse the pattern. The answers are the hooks' (measured against GNU grep in test/hooks/ere.test.ts). */
const TABLE: Array<[string, string, boolean | null]> = [
  ['^foo$', 'bar\nfoo\nbaz', true],
  ['^$', '', false],
  ['^$', '\n', true],
  ['\\d', '5', false],
  ['\\d', 'd', true],
  ['*a', '*a', true],
  ['a**', 'aaa', true],
  ['a|*b', '*b', true],
  ['(a)\\1', 'aa', null],
  ['[a-c-e]', 'd', null],
  ['(', '(', null],
  ['[[:alpha:]]', 'é', true],
  ['[[:alpha:]]', '5', false],
  ['\\<word\\>', 'a word here', true],
  ['\\<word\\>', 'swords', false],
  ['^npm[[:space:]]+test', 'npm  test', true],
];

// Every file under src/ is scanned. A file may build a JavaScript RegExp only when it is listed here, with the reason
// its pattern is not a WF_*_REGEX value or any other text the owner or a project typed. A new CLI file that builds a
// RegExp fails this check until a person reads it and lists it, so a user pattern cannot reach a backtracking engine by accident.
const REGEXP_ALLOWED: Record<string, string> = {
  'src/hooks/core/ere.mts': 'the ERE matcher itself: one bracket class per code point, no backtracking possible',
  'src/lib/pattern.ts': 'the one reader of user patterns; it validates through the ERE matcher',
  'src/lib/autopilot.ts': 'escaped slug and story names',
  'src/lib/codex-trust.ts': 'a hex-length constant',
  'src/lib/finding.ts': 'escaped slug',
  'src/lib/findings.ts': 'escaped slug and a heading depth',
  'src/lib/item-new.ts': 'escaped slug',
  'src/lib/items.ts': 'escaped field labels and slug',
  'src/lib/state-set.ts': 'escaped slug',
  'src/lib/setup/engine.ts': 'fixed binding row names',
  'src/hooks/core/config.mts': 'the config key grammar, constants',
  'src/hooks/core/item-contract.mts': 'escaped labels and titles',
  'src/hooks/core/item-model.mts': 'fixed labels',
  'src/hooks/core/item-stage.mts': 'fixed labels',
  'src/hooks/core/lib.mts': 'fixed heading grammar',
  'src/hooks/core/pre-edit-skill.mts': 'skill-name alternation from the kit table',
  'src/hooks/core/prompt-router.mts': 'its own sed expressions in code, validated by ere() first',
  'src/hooks/core/skill-line.mts': 'fixed labels and status words',
  'src/hooks/core/skill-table.mts': 'skill-name alternation from the kit table',
  'src/hooks/core/state-write.mts': 'an escaped state-file path',
  'src/hooks/core/turn-audit.mts': 'escaped slug',
};

function srcFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? srcFiles(join(dir, e.name)) : /\.(ts|mts)$/.test(e.name) ? [join(dir, e.name)] : []));
}

/** Files under root that build a RegExp (or call ereToJs) without being listed, and listed files with a line that names a user pattern. */
function regexpBreaches(root: string): string[] {
  const out: string[] = [];
  for (const file of srcFiles(join(root, 'src'))) {
    const rel = relative(root, file).split(sep).join('/');
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/ereToJs|(^|[^\w.])RegExp\(/.test(line)) return;
      if (!(rel in REGEXP_ALLOWED)) out.push(`${rel}:${i + 1} builds a RegExp and is not listed`);
      else if (rel !== 'src/hooks/core/ere.mts' && rel !== 'src/lib/pattern.ts' && /_REGEX|cfg\.|patternOf|pattern/i.test(line)) out.push(`${rel}:${i + 1} builds a RegExp on a line that names a user pattern`);
    });
  }
  return out;
}

test('AC-06 an empty or absent pattern is no pattern, and no file under src/ builds a JavaScript RegExp from a user pattern', () => {
  assert.equal(patternOf(undefined), null);
  assert.equal(patternOf(''), null);
  assert.deepEqual(regexpBreaches(packageRoot()), []);
  assert.ok(/patternOf/.test(readFileSync(join(packageRoot(), 'src', 'lib', 'full-run.ts'), 'utf8')), 'full-run.ts reads its patterns through patternOf');
});

test('AC-06 the source check can fail: a planted file and a planted line are both caught', () => {
  const root = tmpDir('pattern-scan-');
  mkdirSync(join(root, 'src', 'lib'), { recursive: true });
  writeFileSync(join(root, 'src', 'lib', 'new-reader.ts'), "export const f = (cfg: Record<string, string>) => new RegExp(cfg.WF_CODE_REGEX ?? '');\n");
  assert.match(regexpBreaches(root).join('\n'), /src\/lib\/new-reader\.ts:1 builds a RegExp and is not listed/);
  writeFileSync(join(root, 'src', 'lib', 'bare.ts'), "export const h = (p: string) => RegExp(p);\n");
  assert.match(regexpBreaches(root).join('\n'), /src\/lib\/bare\.ts:1 builds a RegExp and is not listed/);
  writeFileSync(join(root, 'src', 'lib', 'items.ts'), "export const g = (cfg: Record<string, string>) => new RegExp(cfg.WF_CODE_REGEX ?? '');\n");
  assert.match(regexpBreaches(root).join('\n'), /src\/lib\/items\.ts:1 builds a RegExp on a line that names a user pattern/);
});

const CATASTROPHIC = '^npm( ?[a-z]+)+$';
const LONG = 'npm testtesttesttesttesttesttesttest --x';

test('AC-07 a pattern the hooks refuse is "not usable" in every reader of the CLI: no match, no stack trace', () => {
  const rec = (cmd: string): LedgerRecord => ({ ts: '2026-11-23T10:00:00Z', agent: 'claude', session: 'S', turn: 'T', seq: 1, kind: 'cmd', cmd, exit: 0, status: 'ok', item: 'foo', project: '/p' });
  assert.equal(summarizeLedger([rec('npm test')], '(a)\\1').evidenceRuns, 0);
  const edit: LedgerRecord = { ...rec('x'), kind: 'edit', file: 'a.ts', cmd: undefined };
  const refused: FullRun = fullRunOf([edit, rec('npm test')], { full: '(a)\\1', code: '[.]ts$' });
  assert.equal(refused.state, 'unknown');
  assert.match(refused.why ?? '', /WF_FULL_TEST_REGEX is empty or not usable/);
  const proof = patternOf('[a-c-e]');
  assert.equal(proof, null);
  const vr: VerifyRecord = { schema: 1, ts: 't', cmd: 'npm test', argv: ['npm', 'test'], exit: 0, status: 'ok', fingerprint: null, files: 0, platform: 'linux', node: 'v22' };
  assert.equal(judgeVerify([vr], { value: null, files: 0 }, patternOf('npm test')).kind, 'stated');
});

/** The four keys of a project and the catastrophic value of one of them; everything else is harmless. */
function config(dir: string, key: string | null, value: string): void {
  const keys: Record<string, string> = { WF_CODE_REGEX: '[.]ts$', WF_TEST_REGEX: '[.]test[.]ts$', WF_EVIDENCE_REGEX: 'npm test', WF_FULL_TEST_REGEX: '^npm test$' };
  if (key !== null) keys[key] = value;
  write(join(dir, '.burhan', 'workflow.config'), Object.entries(keys).map(([k, v]) => `${k}='${v}'\n`).join(''));
}
function ledger(dir: string, state: string): void {
  const folder = join(state, 'burhan', 'evidence', projectKey(dir), 'S1');
  mkdirSync(folder, { recursive: true });
  const rows = [
    { kind: 'edit', ts: '2026-11-23T10:00:00Z', file: 'src/a.ts' },
    { kind: 'edit', ts: '2026-11-23T10:01:00Z', file: LONG },
    { kind: 'cmd', ts: '2026-11-23T10:05:00Z', cmd: LONG, exit: 0, status: 'ok' },
    { kind: 'cmd', ts: '2026-11-23T10:06:00Z', cmd: 'npm test', exit: 0, status: 'ok' },
  ];
  writeFileSync(join(folder, 'T1.jsonl'), rows.map((r, i) => JSON.stringify({ agent: 'claude', session: 'S1', turn: 'T1', seq: i + 1, item: 'foo', project: dir, ...r })).join('\n') + '\n');
}
/** The built CLI in a child process: a hang cannot freeze this test, it is killed at 3 seconds and the test says so. */
function run(dir: string, state: string, args: string[]): { code: number | null; ms: number; killed: boolean } {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [join(packageRoot(), '.test-build/src/cli.js'), ...args], { cwd: dir, encoding: 'utf8', timeout: 3000, env: { ...process.env, XDG_STATE_HOME: state } });
  return { code: r.status, ms: Date.now() - t0, killed: r.signal !== null };
}
async function finishable(): Promise<string> {
  const dir = await projectWithItem();
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** In progress').replace(/· ⬜ Draft$/gm, '· ✅ Reviewed').replace(/- \[ \]/g, '- [x]'));
  await reviewsDecided(dir);
  return dir;
}

/** The harmless pattern that gives the answer the catastrophic one gives on the ledger below: `npm test` matches both of the two command keys, and no file name matches either of the two file keys. */
const CONTROL: Record<string, string> = { WF_FULL_TEST_REGEX: '^npm test$', WF_EVIDENCE_REGEX: '^npm test$', WF_CODE_REGEX: '^nothing-matches-this$', WF_TEST_REGEX: '^nothing-matches-this$' };
for (const key of Object.keys(CONTROL)) {
  test(`AC-05 ${key} set to ${CATASTROPHIC}: evidence --item, guide, stats and item finish return at once, with the exit code a harmless pattern gives`, async () => {
    const harmless = await finishable();
    const bad = await finishable();
    const stateA = tmpDir('burhan-hang-a-');
    const stateB = tmpDir('burhan-hang-b-');
    config(harmless, key, CONTROL[key]!);
    config(bad, key, CATASTROPHIC);
    ledger(harmless, stateA);
    ledger(bad, stateB);
    for (const args of [['evidence', '--item', 'foo'], ['guide', 'foo'], ['stats'], ['item', 'finish', 'foo']]) {
      const control = run(harmless, stateA, args);
      const r = run(bad, stateB, args);
      assert.equal(r.killed, false, `${args.join(' ')} did not return in 3 seconds (${key})`);
      assert.equal(r.code, control.code, `${args.join(' ')} exit code differs from a harmless pattern`);
    }
  });
}
