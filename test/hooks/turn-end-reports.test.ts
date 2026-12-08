import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../../src/hooks/main.mjs';
import { autopilotRuns, decisionRuns, fenceBreaks } from '../../src/hooks/core/autopilot-cmds.mjs';
import { projectWithItem } from '../item-fixture.js';
import { tmpDir } from '../helpers.js';

const SESSION = 'S1';
async function setup(extra: string[] = []): Promise<{ dir: string; store: string }> {
  const dir = await projectWithItem();
  const store = tmpDir('burhan-turn-end-reports-');
  writeFileSync(join(dir, '.burhan/workflow.config'), ['WF_DOCS_DIR=.burhan/work', 'WF_STATE_FILE=.burhan/local/PROGRESS.md', `WF_EVIDENCE_DIR='${store}'`, "WF_CODE_REGEX='[.]ts$'", "WF_TEST_REGEX='[.]test[.]ts$'", ...extra, ''].join('\n'));
  return { dir, store };
}
const audit = async (c: { dir: string; store: string }, o: { shell?: string[]; edited?: string[]; text?: string; steps?: unknown[] }): Promise<string> =>
  (await run(['core', 'turn-audit'], JSON.stringify({ event: 'turn_end', session: SESSION, project_dir: c.dir, turn: { files_created: [], files_edited: (o.edited ?? []).map((f) => join(c.dir, f)), shell_commands: o.shell ?? [], skills_used: ['burhan-build', 'burhan-done'], assistant_text: o.text ?? 'saved', steps: o.steps ?? [] } }), { ...process.env, WF_EVIDENCE_DIR: c.store })).stdout;
const message = (out: string): string => (out === '' ? '' : (JSON.parse(out) as { message: string }).message);

test('decisionRuns reads the command, the item and the name of an approve, a finding decide and a deviation resolve given with --by (AC-02)', () => {
  assert.deepEqual(decisionRuns(['node dist/cli.js approve plan 032-fix-agent-bypasses --by dev-dabour']), [{ command: 'approve plan', item: '032-fix-agent-bypasses', by: 'dev-dabour' }]);
  assert.deepEqual(decisionRuns(['npx burhan-kit approve --by "Ahmed Dabour" story foo']), [{ command: 'approve story', item: 'foo', by: 'Ahmed Dabour' }]);
  assert.deepEqual(decisionRuns(['burhan finding decide foo 3 --fixed unit:1 --by=dev-dabour']), [{ command: 'finding decide', item: 'foo', by: 'dev-dabour' }]);
  assert.deepEqual(decisionRuns(['burhan finding decide foo --said "fix 1; accept 2" --by dev-dabour --entry "1 fixed unit:1"']), [{ command: 'finding decide', item: 'foo', by: 'dev-dabour' }]);
  assert.deepEqual(decisionRuns(['cd app && burhan deviation resolve foo 2 --approved --by dev-dabour']), [{ command: 'deviation resolve', item: 'foo', by: 'dev-dabour' }]);
  assert.deepEqual(decisionRuns(["burhan approve qc foo --by 'Ahmed Dabour' --docs work"]), [{ command: 'approve qc', item: 'foo', by: 'Ahmed Dabour' }]);
});

test('decisionRuns leaves out --under, a run with no --by, the other commands and a quoted mention (AC-02)', () => {
  for (const cmd of [
    'burhan approve plan foo --under autopilot:run-one',
    'burhan approve plan foo --by dev-dabour --under autopilot:run-one',
    'burhan deviation resolve foo 1 --approved --under autopilot:run-one --decision "the recommendation"',
    'burhan approve plan foo',
    'burhan finding discover foo --by dev-dabour',
    'burhan item close foo --already-satisfied "the code does it" --by dev-dabour',
    'burhan finding add foo --in review:1 --severity Minor --text "x"',
    'burhan deviation add foo --unit 1 --what x --where y --output z',
    'git commit -m "burhan approve plan foo --by dev-dabour"',
    "echo 'burhan approve plan foo --by dev-dabour'",
    'cat <<EOF\nburhan approve plan foo --by dev-dabour\nEOF',
  ]) assert.deepEqual(decisionRuns([cmd]), [], cmd);
});

test('decisionRuns reads the body of bash -c, sh -c and zsh -c as the command line it runs (review finding 1, AC-02)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  assert.deepEqual(decisionRuns(['bash -c "burhan approve plan foo --by dev"']), plan);
  assert.deepEqual(decisionRuns(["sh -c 'npx burhan-kit approve plan foo --by dev'"]), plan);
  assert.deepEqual(decisionRuns(['zsh -lc "cd app && burhan approve plan foo --by dev"']), plan);
  assert.deepEqual(decisionRuns(['/bin/bash -c "burhan deviation resolve foo 1 --approved --by \\"Ahmed Dabour\\""']), [{ command: 'deviation resolve', item: 'foo', by: 'Ahmed Dabour' }]);
  for (const cmd of ['bash -c "burhan approve plan foo --by dev --under autopilot:x"', 'bash -c "echo burhan"', "bash -c 'echo \"burhan approve plan foo --by dev\"'", 'bash script.sh approve plan foo --by dev']) assert.deepEqual(decisionRuns([cmd]), [], cmd);
});

test('decisionRuns drops a shell comment before it looks for --under (review finding 2, AC-02)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  assert.deepEqual(decisionRuns(['burhan approve plan foo --by dev # --under autopilot:x']), plan);
  assert.deepEqual(decisionRuns(['burhan approve plan foo --by dev #--under autopilot:x']), plan);
  assert.deepEqual(decisionRuns(['# burhan approve plan bar --by dev\nburhan approve plan foo --by dev']), plan);
  assert.deepEqual(decisionRuns(['burhan approve plan foo --by "dev # one" --under autopilot:x']), [], 'a # inside quotes is no comment');
  assert.deepEqual(decisionRuns(['burhan approve plan foo --by dev --under autopilot:x#1']), [], 'a # inside a word is no comment');
});

test('decisionRuns knows timeout, npx with a version, npm exec and pnpm exec as launches of burhan (review finding 3, AC-02)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  for (const cmd of [
    'timeout 30 burhan approve plan foo --by dev',
    'timeout -k 5 -s KILL 30s burhan approve plan foo --by dev',
    'npx -y burhan-kit@0.10.0 approve plan foo --by dev',
    'npx burhan-kit@latest approve plan foo --by dev',
    'npm exec burhan-kit -- approve plan foo --by dev',
    'npm exec --yes -- burhan approve plan foo --by dev',
    'npm x burhan-kit@0.10.0 -- approve plan foo --by dev',
    'pnpm exec burhan approve plan foo --by dev',
    'timeout 60 bash -c "npm exec burhan-kit -- approve plan foo --by dev"',
  ]) assert.deepEqual(decisionRuns([cmd]), plan, cmd);
  for (const cmd of ['npm exec eslint -- approve plan foo --by dev', 'timeout 30 make approve --by dev', 'pnpm install burhan-kit']) assert.deepEqual(decisionRuns([cmd]), [], cmd);
});

test('decisionRuns reads the here-document a shell is fed as the command lines it runs (review finding 4, AC-02)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  assert.deepEqual(decisionRuns(['bash <<EOF\nburhan approve plan foo --by dev\nEOF']), plan);
  assert.deepEqual(decisionRuns(["sh -s <<'EOF'\ncd app\nnpx burhan-kit approve plan foo --by dev\nEOF"]), plan);
  assert.deepEqual(decisionRuns(['bash -s one <<-EOF\n\tburhan approve plan foo --by dev\n\tEOF']), plan);
  for (const cmd of [
    'bash <<EOF\nburhan approve plan foo --by dev --under autopilot:x\nEOF',
    'bash script.sh <<EOF\nburhan approve plan foo --by dev\nEOF',
    'bash -c "echo hi" <<EOF\nburhan approve plan foo --by dev\nEOF',
    'cat <<EOF | tee x\nburhan approve plan foo --by dev\nEOF',
  ]) assert.deepEqual(decisionRuns([cmd]), [], cmd);
});

test('decisionRuns reads script -c, a here-document piped into a shell and a here-string as the command lines they run (QC finding 11, AC-02)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  for (const cmd of [
    "script -qec 'burhan approve plan foo --by dev' /dev/null",
    'script -q -c "npx burhan-kit@0.10.0 approve plan foo --by dev"',
    'cat <<EOF | bash\nburhan approve plan foo --by dev\nEOF',
    "cat <<'EOF' | sh -s\nburhan approve plan foo --by dev\nEOF",
    "bash <<< 'burhan approve plan foo --by dev'",
    'sh <<<"burhan approve plan foo --by dev"',
  ]) assert.deepEqual(decisionRuns([cmd]), plan, cmd);
  for (const cmd of [
    "script -qec 'burhan approve plan foo --by dev --under autopilot:x' /dev/null",
    'cat <<EOF | bash script.sh\nburhan approve plan foo --by dev\nEOF',
    "bash <<< 'echo burhan approve plan foo --by dev'",
    'bash -c "echo hi" <<< "burhan approve plan foo --by dev"',
    "grep approve <<< 'burhan approve plan foo --by dev'",
  ]) assert.deepEqual(decisionRuns([cmd]), [], cmd);
});

test('decisionRuns knows npx --package, pnpm dlx, pnpm and yarn scripts, yarn dlx and bunx as launches of burhan (review finding 5, AC-02)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  for (const cmd of [
    'npx --package burhan-kit burhan approve plan foo --by dev',
    'npx -p burhan-kit@0.10.0 burhan approve plan foo --by dev',
    'pnpm dlx burhan-kit approve plan foo --by dev',
    'pnpm burhan approve plan foo --by dev',
    'yarn burhan approve plan foo --by dev',
    'yarn dlx burhan-kit@latest approve plan foo --by dev',
    'bunx burhan-kit approve plan foo --by dev',
  ]) assert.deepEqual(decisionRuns([cmd]), plan, cmd);
  for (const cmd of ['npx -p burhan-kit eslint approve plan foo --by dev', 'pnpm dlx eslint approve plan foo --by dev', 'yarn add burhan-kit', 'bunx eslint approve plan foo --by dev']) assert.deepEqual(decisionRuns([cmd]), [], cmd);
});

test('decisionRuns counts -c only before the first word of the shell that is not an option (review finding 6, AC-02)', () => {
  assert.deepEqual(decisionRuns(['bash script.sh -c "burhan approve plan foo --by dev"']), [], 'bash runs script.sh; -c is its argument');
  assert.deepEqual(decisionRuns(['bash -e -o pipefail -c "burhan approve plan foo --by dev"']), [{ command: 'approve plan', item: 'foo', by: 'dev' }]);
});

/** Lines that leave the shared reader an empty or odd word list: a launcher with nothing after it, an empty shell or script body, a lone comment, an empty here-document. */
const ODD_LINES = [
  '', ' ', '#', '# x', ';', ';;', '&&', '||', '|', '()', '{ }', '!', 'then', '\\', '"', "'", '""', "''", '"unterminated', "'unterminated", '$(', '$()', '``', '`', '$(unterminated',
  'timeout', 'timeout --help', 'timeout --version', 'timeout 5', 'timeout -s KILL', 'timeout -k', 'timeout -s', 'timeout -k 5 -s KILL', 'timeout timeout', 'timeout 5 timeout 5', 'timeout --version >/dev/null',
  'npx', 'npx -y', 'npx -p', 'npx --package', 'npx -p burhan-kit', 'npm exec', 'npm x', 'npm exec --', 'npm exec burhan-kit', 'npm exec burhan-kit --', 'bunx', 'bunx burhan-kit',
  'pnpm', 'pnpm exec', 'pnpm dlx', 'pnpm -C', 'pnpm --dir', 'pnpm --filter', 'pnpm -C app', 'pnpm --filter app exec', 'pnpm exec burhan', 'yarn', 'yarn exec', 'yarn dlx', 'yarn --cwd', 'yarn --cwd app',
  'bash -c ""', "bash -c ''", 'bash -c', 'sh -s', 'bash --', 'bash -o', 'bash --rcfile', 'zsh -lc ""', 'bash -c "timeout --version"', 'bash -c "#"',
  'script', 'script -c ""', 'script -c', 'script --command', 'script --command=', 'script -qec "" /dev/null', 'script -qec "timeout 5" /dev/null', 'script -qec "#" /dev/null',
  'bash <<EOF\nEOF', 'bash <<EOF', 'cat <<EOF | sh\nEOF', 'sh -s <<\'EOF\'\n\nEOF', 'bash <<EOF\ntimeout --version\nEOF', 'bash <<<', 'bash <<< ""', '<<<', '<<', 'bash <<< "timeout 5"',
  'eval ""', "eval ''", 'eval', 'env', 'sudo', 'sudo -u', 'xargs -I', 'nohup', 'x=1', 'a=1 b=2', 'node', 'node cli.js', 'git', 'git -C', 'git push', 'git tag', 'gh pr merge', 'npm publish',
];

test('the shared reader never throws, whatever line it is given; an approve beside an odd line is still read (QC finding 16, review findings 13 and 14)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  for (const line of ODD_LINES) {
    assert.doesNotThrow(() => decisionRuns([line]), line);
    assert.doesNotThrow(() => autopilotRuns([line]), line);
    assert.doesNotThrow(() => fenceBreaks([line], ['autopilot/x']), line);
    assert.deepEqual(decisionRuns([line, 'burhan approve plan foo --by dev']), plan, `${line} | approve`);
    assert.deepEqual(autopilotRuns([line, 'burhan autopilot start --by dev --stories foo']), ['start'], `${line} | start`);
  }
  for (const cmd of ['timeout --help >/dev/null; burhan approve plan foo --by dev', 'timeout 5 && burhan approve plan foo --by dev', 'timeout --version\nburhan approve plan foo --by dev']) assert.deepEqual(decisionRuns([cmd]), plan, cmd);
});

/** The odd lines a turn may also have run, each of which once silenced the turn's reports. */
const EMPTY_FORMS = ['timeout --version', 'timeout --help', 'timeout 5', 'npx', 'pnpm exec', 'bash -c ""', 'script -c ""', '#', 'bash <<EOF\nEOF'];

test('the decision report still names a run with --by in a turn that also ran timeout --version or another empty form (QC finding 16, review finding 13)', async () => {
  const c = await setup();
  for (const odd of EMPTY_FORMS) {
    const same = odd.startsWith('#') ? [] : [[`${odd.split('\n')[0]} >/dev/null; burhan approve plan foo --by dev-dabour`]]; // after a # the rest of the line is a comment
    for (const shell of [[odd, 'burhan approve plan foo --by dev-dabour'], ...same]) {
      assert.match(message(await audit(c, { shell })), /OWNER DECISION: this turn ran `burhan approve plan` for foo with --by dev-dabour/, shell.join(' | '));
    }
  }
});

/** Shell calls in which a here-document comes before the run, on its own line or on the same line as the marker, or closed by `EOF)` (review findings 17, 18 and 20, QC finding 19). */
const AFTER_HEREDOC = (run: string): string[] => [
  `git commit -m "$(cat <<'EOF'\nfix: a message\nEOF\n)" && ${run}`,
  `cat > notes.txt <<EOF\nhi\nEOF\n${run}`,
  `git commit -F - <<'EOF'\nmsg\nEOF\n${run}`,
  `bash <<EOF\necho hi\nEOF\n${run}`,
  `cat > notes.txt <<EOF && ${run}\nhi\nEOF`,
  `git commit -m "$(cat <<'EOF'\nfix: a message\nEOF)" && ${run}`,
];

test('decisionRuns reads a run that follows a here-document in the same shell call; the here-document body itself is not read (review findings 17 and 20, QC finding 19, AC-02)', async () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  for (const cmd of AFTER_HEREDOC('burhan approve plan foo --by dev')) assert.deepEqual(decisionRuns([cmd]), plan, cmd);
  for (const cmd of [
    'cat > notes.txt <<EOF\nburhan approve plan foo --by dev\nEOF',
    'git commit -m "$(cat <<\'EOF\'\nburhan approve plan foo --by dev\nEOF\n)"',
    'cat > notes.txt <<EOF && echo done\nburhan approve plan foo --by dev\nEOF',
    'git commit -m "$(cat <<\'EOF\'\nburhan approve plan foo --by dev\nEOF)"',
  ]) assert.deepEqual(decisionRuns([cmd]), [], cmd);
  assert.deepEqual(decisionRuns(['cat > notes.txt <<EOF\nburhan approve plan bar --by dev\nEOF\nburhan approve plan foo --by dev']), plan, 'body silent, the next line read');
  const c = await setup();
  for (const cmd of AFTER_HEREDOC('burhan approve plan foo --by dev-dabour')) {
    assert.match(message(await audit(c, { shell: [cmd] })), /OWNER DECISION: this turn ran `burhan approve plan` for foo with --by dev-dabour/, cmd);
  }
});

test('a marker followed by `)` ends a here-document only when it was opened inside an unclosed `$(`: at top level `EOF)` is body, as bash reads it (review finding 21)', () => {
  const approve = 'burhan approve plan foo --by x';
  const start = 'burhan autopilot start --by x --stories foo';
  const push = 'git push origin main';
  const top = (run: string): string => `cat <<EOF\nEOF)\n${run}\nEOF`;
  assert.deepEqual(decisionRuns([top(approve)]), [], 'approve');
  assert.deepEqual(autopilotRuns([top(start)]), [], 'start');
  assert.deepEqual(fenceBreaks([top(push)], ['autopilot/x']), [], 'fence');
  assert.deepEqual(decisionRuns([`cat <<EOF\nEOF) && ${approve}\nEOF`]), [], 'EOF) && on a top-level body line');
  const inSub = (run: string): string => `git commit -m "$(cat <<'EOF'\nmsg\nEOF)" && ${run}`;
  assert.deepEqual(decisionRuns([inSub(approve)]), [{ command: 'approve plan', item: 'foo', by: 'x' }], 'approve after $( … EOF)');
  assert.equal(autopilotRuns([inSub(start)]).length, 1, 'start after $( … EOF)');
  assert.deepEqual(fenceBreaks([inSub(push)], ['autopilot/x']), [push], 'fence after $( … EOF)');
});

test('a backslash-escaped `\\$(` before a `<<` opens no substitution: the here-document is at top level and `EOF)` stays body (review finding 22)', () => {
  const approve = 'burhan approve plan foo --by x';
  const start = 'burhan autopilot start --by x --stories foo';
  const push = 'git push origin main';
  const escaped = (run: string): string => `echo "\\$(" ; cat <<EOF\nEOF)\n${run}\nEOF`;
  assert.deepEqual(decisionRuns([escaped(approve)]), [], 'approve');
  assert.deepEqual(autopilotRuns([escaped(start)]), [], 'start');
  assert.deepEqual(fenceBreaks([escaped(push)], ['autopilot/x']), [], 'fence');
  const inSub = (run: string): string => `echo "$(cat <<'EOF'\nmsg\nEOF)" && ${run}`;
  assert.deepEqual(decisionRuns([inSub(approve)]), [{ command: 'approve plan', item: 'foo', by: 'x' }], 'approve after $( … EOF)');
  assert.equal(autopilotRuns([inSub(start)]).length, 1, 'start after $( … EOF)');
  assert.deepEqual(fenceBreaks([inSub(push)], ['autopilot/x']), [push], 'fence after $( … EOF)');
});

test('decisionRuns skips the options pnpm and yarn take before the package name, with their value (review finding 15, AC-02)', () => {
  const plan = [{ command: 'approve plan', item: 'foo', by: 'dev' }];
  for (const cmd of [
    'pnpm -C app burhan approve plan foo --by dev',
    'pnpm --dir app burhan approve plan foo --by dev',
    'pnpm --dir=app burhan approve plan foo --by dev',
    'pnpm --filter app exec burhan approve plan foo --by dev',
    'pnpm -F app exec burhan approve plan foo --by dev',
    'pnpm -C app dlx burhan-kit approve plan foo --by dev',
    'yarn --cwd app burhan approve plan foo --by dev',
    'yarn --cwd app exec burhan approve plan foo --by dev',
  ]) assert.deepEqual(decisionRuns([cmd]), plan, cmd);
  for (const cmd of ['pnpm -C burhan install', 'pnpm --filter burhan test', 'yarn --cwd burhan build', 'pnpm -C app eslint approve plan foo --by dev']) assert.deepEqual(decisionRuns([cmd]), [], cmd);
});

test('a turn that ran approve, finding decide or deviation resolve with --by names each one with its item and name, and asks the owner (AC-02)', async () => {
  const c = await setup();
  const out = message(await audit(c, { shell: ['node dist/cli.js approve plan foo --by dev-dabour', 'burhan finding decide foo 2 --accepted "a reason of several words" --by "Ahmed Dabour"', 'burhan deviation resolve foo 1 --rejected --by dev-dabour'] }));
  assert.match(out, /^⚠ OWNER DECISION: this turn ran `burhan approve plan` for foo with --by dev-dabour; `burhan finding decide` for foo with --by Ahmed Dabour; `burhan deviation resolve` for foo with --by dev-dabour\. Each writes the owner's decision in the item files under that name \(WORKFLOW §4 D\)\. Owner: was this your word\? If not, say so now: the files keep it until it is undone\.$/m);
  assert.equal(out.match(/OWNER DECISION/g)!.length, 1, 'one line for the turn');
});

test('the decision report says nothing for a turn with no such command, an --under run, or a run that failed (AC-02)', async () => {
  const c = await setup();
  for (const shell of [[], ['burhan guide foo'], ['burhan approve plan foo --under autopilot:run-one'], ['burhan finding discover foo --by dev-dabour'], ['echo "burhan approve plan foo --by dev-dabour"']]) {
    assert.doesNotMatch(message(await audit(c, { shell })), /OWNER DECISION/, shell.join(' | '));
  }
  const failed = await audit(c, { shell: ['burhan approve plan foo --by dev-dabour'], steps: [{ seq: 1, kind: 'cmd', cmd: 'burhan approve plan foo --by dev-dabour', status: 'failed', exit: '2' }] });
  assert.doesNotMatch(message(failed), /OWNER DECISION/);
});

test('the decision report names at most five runs, then how many more (AC-02)', async () => {
  const c = await setup();
  const shell = [1, 2, 3, 4, 5, 6, 7].map((n) => `burhan deviation resolve foo ${n} --approved --by dev-dabour`);
  const out = message(await audit(c, { shell }));
  assert.equal(out.match(/`burhan deviation resolve` for foo/g)!.length, 5);
  assert.match(out, /; and 2 more\. Each writes/);
});

test('a patch turn that changed more than one code file is named with its files; tests do not count (AC-05)', async () => {
  const c = await setup();
  const out = message(await audit(c, { text: 'patch — fix two typos', edited: ['src/a.ts', 'src/b.ts', 'src/a.test.ts'] }));
  assert.match(out, /^⚠ PATCH LANE: this turn has the patch routing line and changed 2 code files \(`src\/a\.ts`, `src\/b\.ts`\)\. A patch is one obvious change with no escalator and nothing sensitive \(WORKFLOW §3\); if this is more, route it with burhan item new \(scope bounded\) and tell the owner\.$/m);
});

test('a patch turn that changed a file the sensitive pattern names is named, even alone (AC-05)', async () => {
  const c = await setup(["WF_SENSITIVE_REGEX='auth'"]);
  const out = message(await audit(c, { text: 'patch — one line', edited: ['src/auth.ts'] }));
  assert.match(out, /⚠ PATCH LANE: this turn has the patch routing line and changed a file the sensitive pattern names \(`src\/auth\.ts`\)\./);
  const both = message(await audit(c, { text: '> **patch** – wording', edited: ['src/auth.ts', 'src/b.ts', 'src/auth-docs.md'] }));
  assert.match(both, /changed 2 code files \(`src\/auth\.ts`, `src\/b\.ts`\) and 2 files the sensitive pattern names \(`src\/auth-docs\.md`, `src\/auth\.ts`\)\./);
});

test('the patch report is silent for one code file, for a code file with its test, and for a turn with no patch line (AC-05)', async () => {
  const c = await setup(["WF_SENSITIVE_REGEX='auth'"]);
  for (const [text, edited] of [['patch — one typo', ['src/a.ts']], ['patch — one typo', ['src/a.ts', 'src/a.test.ts', 'README.md']], ['fixed two files', ['src/a.ts', 'src/b.ts']], ['the patch — no, a plan', ['src/a.ts', 'src/b.ts']]] as Array<[string, string[]]>) {
    assert.doesNotMatch(message(await audit(c, { text, edited })), /PATCH LANE/, `${text} / ${edited.join(',')}`);
  }
});
