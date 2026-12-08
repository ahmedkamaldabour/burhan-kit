import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readVerifyRecords, VERIFY_TAIL } from '../src/lib/verify.js';
import { cli, itemDir, projectWithItem, setPlanStatus } from './item-fixture.js';
import { notOnWindows, tmpDir } from './helpers.js';

const NODE = process.execPath;
const LOG = '.burhan/local/verify/foo.log';
async function gitItem(): Promise<string> {
  const dir = await projectWithItem();
  setPlanStatus(dir, 'In progress');
  spawnSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}
/** A node program that prints `n` numbered lines on stdout (and line 3 on stderr too), then exits with `code`. */
const lines = (n: number, code: number): string[] => [NODE, '-e', `for (let i = 1; i <= ${n}; i++) console.log('line ' + i); console.error('err 3'); process.exit(${code})`];
const verify = (dir: string, argv: string[]) => cli(dir, ['verify', 'foo', '--', ...argv]);

test('a passing run prints the record line and the last 20 output lines; the full output is in a git-ignored file under .burhan/local, its path printed (AC-05)', async () => {
  const dir = await gitItem();
  const r = await verify(dir, lines(500, 0));
  assert.equal(r.code, 0, r.err);
  assert.equal(VERIFY_TAIL.pass, 20);
  assert.match(r.out, new RegExp(`verify: the last 20 of 501 output lines; all of them are in ${LOG.replace(/\./g, '\\.')}`));
  assert.match(r.out, /^line 500$/m);
  assert.match(r.out, /^line 482$/m);
  assert.doesNotMatch(r.out, /^line 480$/m, 'line 480 is not in the last 20');
  assert.match(r.out, /verify: passed — exit 0/);
  const log = readFileSync(join(dir, LOG), 'utf8');
  assert.match(log, /^line 1$/m);
  assert.match(log, /^line 500$/m);
  assert.match(log, /^err 3$/m, 'stderr goes to the log too');
  const [rec] = readVerifyRecords(itemDir(dir), 'foo');
  assert.deepEqual([rec!.status, rec!.exit, rec!.argv.length], ['ok', 0, 3], 'the record keeps its fields');
  assert.equal(Object.keys(rec!).includes('log'), false, 'the record shape is unchanged');
  const again = await verify(dir, lines(500, 0));
  assert.equal(again.code, 0);
  const [first, second] = readVerifyRecords(itemDir(dir), 'foo');
  assert.equal(second!.fingerprint, first!.fingerprint, 'the log under .burhan/local is not part of the code state');
});

test('a failed run prints its whole output, so the error on line 1 of 300 lines shows; a short output is printed whole too (AC-05, owner 2026-12-08)', async () => {
  const dir = await gitItem();
  assert.equal(Object.keys(VERIFY_TAIL).join(), 'pass', 'only a pass prints a tail');
  const r = await verify(dir, [NODE, '-e', "console.log('Error: boom at the start'); for (let i = 2; i <= 300; i++) console.log('line ' + i); process.exit(3)"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /verify: all 300 output lines \(also in \.burhan\/local\/verify\/foo\.log\):\nError: boom at the start\nline 2\n/);
  for (const n of [2, 150, 300]) assert.match(r.out, new RegExp(`^line ${n}$`, 'm'));
  assert.doesNotMatch(r.out, /look(s)? like a failure|the last \d+ of/);
  assert.match(r.out, /verify: FAILED — exit 3/);
  const short = await verify(dir, lines(5, 0));
  assert.match(short.out, /verify: all 6 output lines \(also in \.burhan\/local\/verify\/foo\.log\):/);
  assert.match(short.out, /^line 1$/m);
  const quiet = await verify(dir, [NODE, '-e', 'process.exit(0)']);
  assert.match(quiet.out, /verify: the command printed nothing\n/);
  const missing = await verify(dir, ['burhan-no-such-program-xyz']);
  assert.match(missing.out, /could not start/);
});

test('a failed run prints a very long line whole, never cut (owner 2026-12-08)', async () => {
  const dir = await gitItem();
  const r = await verify(dir, [NODE, '-e', "console.log('y'.repeat(5000)); process.exit(1)"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /^y{5000}$/m);
  assert.doesNotMatch(r.out, /more characters in the log/);
});

test('a very long output line is cut in the shown tail, never in the log (AC-05)', async () => {
  const dir = await gitItem();
  const r = await verify(dir, [NODE, '-e', "console.log('x'.repeat(5000))"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^x{500}… \(4500 more characters in the log\)$/m);
  assert.equal(readFileSync(join(dir, LOG), 'utf8'), `${'x'.repeat(5000)}\n`);
});

test('a log path that leads outside the project is refused before the command runs, and nothing is recorded (AC-05)', { skip: notOnWindows('symbolic links need extra rights on Windows') }, async () => {
  const dir = await gitItem();
  const outside = tmpDir('burhan-verify-outside-');
  mkdirSync(join(dir, '.burhan/local'), { recursive: true });
  symlinkSync(outside, join(dir, '.burhan/local/verify'));
  const r = await verify(dir, [NODE, '-e', "require('fs').writeFileSync('ran.txt', 'x')"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /leads outside the project/);
  assert.equal(existsSync(join(dir, 'ran.txt')), false, 'the command did not run');
  assert.deepEqual(readVerifyRecords(itemDir(dir), 'foo'), []);
});
