import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimatedTokens, footprintRows, paidBytes } from '../src/lib/footprint.js';
import { run } from '../src/hooks/main.mjs';
import { runCli } from '../src/main.js';
import { capture, symlinkSkip, tmpDir } from './helpers.js';
import { installedProject } from './footprint-fixture.js';

/** Every file under `dir` with its size, time and hash: a write anywhere changes it. */
function tree(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(dir, rel)).sort()) {
      const p = join(rel, name);
      const st = statSync(join(dir, p));
      if (st.isDirectory()) { out.push(`${p}/`); walk(p); }
      else out.push(`${p} ${st.size} ${st.mtimeMs} ${createHash('sha256').update(readFileSync(join(dir, p))).digest('hex')}`);
    }
  };
  walk('');
  return out;
}

test('footprint names every text burhan puts in the context, grouped by when it is paid, with bytes and estimated tokens (AC-01)', async () => {
  const d = await installedProject();
  const c = capture(d);
  assert.equal(await runCli(['footprint'], c.io), 0, c.o.err);
  const out = c.o.out;
  assert.match(out, /tokens are an estimate \(bytes ÷ 4\)/);
  for (const head of ['every request — ', 'once per session — ', 'per prompt — ', 'turn end — ', 'on demand — ']) assert.match(out, new RegExp(`^${head}`, 'm'), head);
  // Said once per item since item 034: the skill line and the test-first reminder are no longer paid per prompt or per edit.
  const once = out.slice(out.indexOf('once per session — '), out.indexOf('per prompt — '));
  assert.ok(once.includes('skill line of the prompt router') && once.includes('test-first reminder'), once);
  assert.doesNotMatch(out, /^per edit — /m, 'no per-edit text without a sensitive-path note');
  for (const what of ['CLAUDE.md: the burhan block', '.burhan/WORKFLOW.md (imported by CLAUDE.md)', '.burhan/bindings.md (imported by CLAUDE.md)',
    'session start: the gates', "session start: this project's state", 'router lines', 'skill line', 'test-first reminder',
    'OWNER DECISION report', 'PATCH LANE report', 'AUTOPILOT START report',
    'skill .claude/skills/burhan-story/SKILL.md', 'phase file .burhan/phases/stage-build.md', 'command .claude/commands/burhan/qc.md', 'agent definition .claude/agents/burhan-reviewer.md']) {
    assert.ok(out.includes(what), `footprint names ${what}`);
  }
  const workflow = statSync(join(d, '.burhan/WORKFLOW.md')).size;
  assert.match(out, new RegExp(`^ +${workflow} B  ~ +${estimatedTokens(workflow)} tokens  \\.burhan/WORKFLOW\\.md`, 'm'), 'a file is measured to the byte, its tokens are bytes ÷ 4');
  assert.equal(estimatedTokens(10), 3);
  assert.equal(estimatedTokens(4000), 1000);
});

test("footprint's session start is the hook's own message for this project, byte for byte, state lines included (AC-01)", async () => {
  const d = await installedProject();
  const ev = tmpDir('burhan-footprint-ev-');
  const r = await run(['core', 'session-gates'], JSON.stringify({ event: 'session_start', project_dir: d }), { ...process.env, WF_EVIDENCE_DIR: ev });
  const message = (JSON.parse(r.stdout) as { message: string }).message;
  assert.match(message, /CURRENT STATE/);
  const rows = footprintRows(d).filter((row) => row.what.startsWith('session start:'));
  assert.equal(rows.reduce((n, row) => n + row.bytes, 0), Buffer.byteLength(message, 'utf8'));
  // The install writes CLAUDE.md with the block alone, so the three files are measured whole.
  assert.equal(paidBytes(footprintRows(d), 'every request'), ['CLAUDE.md', '.burhan/WORKFLOW.md', '.burhan/bindings.md'].reduce((n, f) => n + statSync(join(d, f)).size, 0));
});

test('footprint runs no hook and writes nothing: the project and the session store are unchanged (AC-01)', async () => {
  const d = await installedProject();
  const store = tmpDir('burhan-footprint-store-');
  const before = tree(d);
  const c = capture(d);
  const prev = { xdg: process.env.XDG_STATE_HOME, dir: process.env.WF_EVIDENCE_DIR };
  process.env.XDG_STATE_HOME = store; process.env.WF_EVIDENCE_DIR = join(store, 'evidence');
  try { assert.equal(await runCli(['footprint', d], c.io), 0, c.o.err); }
  finally {
    if (prev.xdg === undefined) delete process.env.XDG_STATE_HOME; else process.env.XDG_STATE_HOME = prev.xdg;
    if (prev.dir === undefined) delete process.env.WF_EVIDENCE_DIR; else process.env.WF_EVIDENCE_DIR = prev.dir;
  }
  assert.deepEqual(tree(d), before);
  assert.deepEqual(readdirSync(store), []);
});

test('footprint takes one folder at most, and a project without burhan prints only what applies', async () => {
  const d = await installedProject();
  const c = capture(d);
  assert.equal(await runCli(['footprint', d, 'extra'], c.io), 2);
  assert.match(c.o.err, /unexpected argument: extra/);
  const empty = tmpDir('burhan-footprint-none-');
  const e = capture(empty);
  assert.equal(await runCli(['footprint'], e.io), 0, e.o.err);
  assert.doesNotMatch(e.o.out, /CLAUDE\.md/);
  assert.match(e.o.out, /session start: the gates/);
});

test('footprint does not read through a folder or file link that leads outside the project; it names what it skipped (review finding 1)', { skip: symlinkSkip }, async () => {
  const d = await installedProject();
  const outside = tmpDir('burhan-footprint-outside-');
  mkdirSync(join(outside, 'phases'));
  writeFileSync(join(outside, 'phases', 'x.md'), 'x'.repeat(700));
  writeFileSync(join(outside, 'agent.md'), 'y'.repeat(500));
  renameSync(join(d, '.burhan/phases'), join(d, 'phases-moved'));
  symlinkSync(join(outside, 'phases'), join(d, '.burhan/phases'));
  symlinkSync(join(outside, 'agent.md'), join(d, '.claude/agents/burhan-linked.md'));
  const c = capture(d);
  assert.equal(await runCli(['footprint'], c.io), 0, c.o.err);
  assert.doesNotMatch(c.o.out, /phase file \.burhan\/phases\/x\.md/);
  assert.doesNotMatch(c.o.out, /burhan-linked\.md \(each spawn\)/);
  assert.ok(footprintRows(d).every((row) => row.bytes !== 700 && row.bytes !== 500));
  assert.match(c.o.out, /^skipped: \.burhan\/phases \(a link that leads outside the project\)$/m);
  assert.match(c.o.out, /^skipped: \.claude\/agents\/burhan-linked\.md \(a link that leads outside the project\)$/m);
});

test('footprint of a folder that does not exist exits 2 with one line, as inspect does (review finding 2)', async () => {
  const d = tmpDir('burhan-footprint-gone-');
  const c = capture(d);
  assert.equal(await runCli(['footprint', join(d, 'nope')], c.io), 2);
  assert.equal(c.o.out, '');
  assert.match(c.o.err, /footprint: .*nope is not a folder/);
  assert.equal(c.o.err.trim().split('\n').length, 1, c.o.err);
});
