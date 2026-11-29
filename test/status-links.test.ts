import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { appendNoFollow, verifyFile } from '../src/lib/verify.js';
import { GENERATED_MARK } from '../src/lib/items.js';
import { runCli } from '../src/main.js';
import { capture, symlinkSkip, tmpDir } from './helpers.js';
import { cli, itemDir, projectWithItem, setPlanStatus } from './item-fixture.js';

// AC-01 to AC-04: `status --write` and `verify` never write through a link that leaves the project.
function project(): string {
  const p = tmpDir('burhan-stl-');
  mkdirSync(join(p, '.burhan'), { recursive: true });
  writeFileSync(join(p, '.burhan/workflow.config'), 'WF_DOCS_DIR="work"\n');
  mkdirSync(join(p, 'work/foo'), { recursive: true });
  writeFileSync(join(p, 'work/foo/foo-story.md'), '- **Status:** Approved\n');
  return p;
}
const status = async (p: string, ...flags: string[]): Promise<{ code: number; err: string; out: string }> => {
  const c = capture(p);
  const code = await runCli(['status', p, '--write', ...flags], c.io);
  return { code, err: c.o.err, out: c.o.out };
};
const outsideDir = (): string => tmpDir('burhan-stl-out-');

const TARGETS: Array<[string, string | null]> = [
  ['a file that starts with the generated mark', `${GENERATED_MARK}\nold index\n`],
  ['a hand-written file', 'MY OWN INDEX, outside the project\n'],
  ['a dangling link', null],
];

for (const [name, content] of TARGETS) {
  for (const force of [false, true]) {
    test(`AC-01 status --write ${force ? 'with' : 'without'} --force refuses README.md as a link to ${name} outside the project, and the outside file is unchanged`, { skip: symlinkSkip }, async () => {
      const p = project();
      const outside = join(outsideDir(), 'outside.md');
      if (content !== null) writeFileSync(outside, content);
      symlinkSync(outside, join(p, 'work/README.md'));
      const r = await status(p, ...(force ? ['--force'] : []));
      assert.equal(r.code, 2, r.out);
      assert.match(r.err, /refusing to write .*work[\\/]README\.md: it leads outside the project/);
      if (content === null) assert.equal(existsSync(outside), false, 'the dangling target was not created');
      else assert.equal(readFileSync(outside, 'utf8'), content, 'the outside file is byte-identical');
      assert.equal(existsSync(join(p, 'work/README.md.burhan-backup')), false, 'no backup was made');
    });
  }
}

test('AC-02 a backup path that is a link leaving the project is refused, and the hand-written README.md and the outside file stay as they were', { skip: symlinkSkip }, async () => {
  const p = project();
  const outside = join(outsideDir(), 'outside.md');
  writeFileSync(outside, 'OUTSIDE TEXT\n');
  writeFileSync(join(p, 'work/README.md'), 'MY OWN INDEX\n');
  symlinkSync(outside, join(p, 'work/README.md.burhan-backup'));
  const r = await status(p, '--force');
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /refusing to write .*README\.md\.burhan-backup: it leads outside the project/);
  assert.equal(readFileSync(outside, 'utf8'), 'OUTSIDE TEXT\n');
  assert.equal(readFileSync(join(p, 'work/README.md'), 'utf8'), 'MY OWN INDEX\n', 'the hand-written index was not replaced');
});

test('AC-03 status --write still works for a plain file, an absent file and a link that stays inside the project, with the same output', async () => {
  const absent = project();
  const a = await status(absent);
  assert.equal(a.code, 0, a.err);
  assert.equal(a.out, '  index → work/README.md\n');
  assert.match(readFileSync(join(absent, 'work/README.md'), 'utf8'), /Spec ready/);

  const plain = project();
  writeFileSync(join(plain, 'work/README.md'), `${GENERATED_MARK}\nold\n`);
  const b = await status(plain);
  assert.equal(b.code, 0, b.err);
  assert.equal(b.out, '  index → work/README.md\n');
  assert.match(readFileSync(join(plain, 'work/README.md'), 'utf8'), /Spec ready/);

  const forced = project();
  writeFileSync(join(forced, 'work/README.md'), 'MY OWN INDEX\n');
  const c = await status(forced, '--force');
  assert.equal(c.code, 0, c.err);
  assert.equal(c.out, '  saved the hand-written index to work/README.md.burhan-backup\n  index → work/README.md\n');
  assert.equal(readFileSync(join(forced, 'work/README.md.burhan-backup'), 'utf8'), 'MY OWN INDEX\n');
});

test('AC-03 a README.md that is a link to a file inside the project is written through, as before', { skip: symlinkSkip }, async () => {
  const p = project();
  writeFileSync(join(p, 'real-index.md'), `${GENERATED_MARK}\nold\n`);
  symlinkSync(join(p, 'real-index.md'), join(p, 'work/README.md'));
  const r = await status(p);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, '  index → work/README.md\n');
  assert.match(readFileSync(join(p, 'real-index.md'), 'utf8'), /Spec ready/);
  assert.equal(lstatSync(join(p, 'work/README.md')).isSymbolicLink(), true, 'the link stays a link');
});

test('AC-04 verify appends nothing and exits 2 when the command itself turned the record file into a link leaving the project', { skip: symlinkSkip }, async () => {
  const dir = await projectWithItem();
  setPlanStatus(dir, 'In progress');
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const outside = join(outsideDir(), 'outside.jsonl');
  writeFileSync(outside, 'OUTSIDE TEXT\n');
  const file = verifyFile(itemDir(dir), 'foo');
  const r = await cli(dir, ['verify', 'foo', '--', process.execPath, '-e', 'require("fs").symlinkSync(process.argv[1], process.argv[2])', outside, file]);
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /refusing to write .*foo-verify\.jsonl: it leads outside the project; the command changed it while it ran, so nothing was recorded/);
  assert.equal(readFileSync(outside, 'utf8'), 'OUTSIDE TEXT\n', 'the outside file is byte-identical');
});

test('AC-04 a record file that is a plain file stays appended to, and a command that does not touch it records as before', async () => {
  const dir = await projectWithItem();
  setPlanStatus(dir, 'In progress');
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const r = await cli(dir, ['verify', 'foo', '--', process.execPath, '-e', '0']);
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(verifyFile(itemDir(dir), 'foo'), 'utf8').trim().split('\n').length, 1);
});

test('AC-04 verify appends nothing and exits 2 when the command turned the record file into a directory (not a plain file)', async () => {
  const dir = await projectWithItem();
  setPlanStatus(dir, 'In progress');
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const file = verifyFile(itemDir(dir), 'foo');
  const r = await cli(dir, ['verify', 'foo', '--', process.execPath, '-e', 'require("fs").mkdirSync(process.argv[1])', file]);
  assert.equal(r.code, 2, r.out);
  assert.match(r.err, /refusing to write .*foo-verify\.jsonl: it is not a plain file; the command changed it while it ran, so nothing was recorded/);
  assert.equal(lstatSync(file).isDirectory(), true);
});

test('AC-04 the final append refuses a record file that is a link leaving the project and writes nothing', { skip: symlinkSkip }, () => {
  const p = project();
  const outside = join(outsideDir(), 'outside.jsonl');
  writeFileSync(outside, 'OUTSIDE TEXT\n');
  const inside = join(p, 'work/foo/foo-verify.jsonl');
  symlinkSync(outside, inside);
  assert.throws(() => appendNoFollow(p, inside, 'X\n'), /refusing to write/);
  assert.equal(readFileSync(outside, 'utf8'), 'OUTSIDE TEXT\n');
});

test('AC-04 appendNoFollow appends to a plain file and creates an absent one', () => {
  const p = project();
  const f = join(p, 'work/foo/foo-verify.jsonl');
  appendNoFollow(p, f, 'a\n');
  appendNoFollow(p, f, 'b\n');
  assert.equal(readFileSync(f, 'utf8'), 'a\nb\n');
});
