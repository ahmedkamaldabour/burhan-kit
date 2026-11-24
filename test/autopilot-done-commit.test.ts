import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { runCli } from '../src/main.js';
import { realRunner, type Runner } from '../src/lib/autopilot-git.js';
import { capture } from './helpers.js';
import { read, write } from './item-fixture.js';
import { gitProject, git, passQc, runFile, startRun } from './autopilot-fixture.js';

// Review finding 5 of sub-unit 1 (027-autopilot-mode). The runner is a recorder over local git only: no remote is touched.

const recorded = (calls: string[][]): Runner => (cmd, args, cwd) => {
  calls.push([cmd, ...args]);
  return realRunner(cmd, args, cwd);
};

async function runWith(dir: string, args: string[], runner: Runner): Promise<{ code: number; out: string; err: string }> {
  const c = capture(dir);
  const code = await runCli(args, c.io, undefined, { unnumberedItems: true, runner });
  return { code, ...c.o };
}

test('done checks through the runner that the commit exists and is on the run branch (review 5)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  passQc(dir);
  const calls: string[][] = [];

  const unknown = await runWith(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', 'abcdef1'], recorded(calls));
  assert.equal(unknown.code, 2, unknown.out);
  assert.match(unknown.err, /commit abcdef1 is not in this repository/);
  assert.ok(calls.some((c) => c[0] === 'git' && c[1] === 'cat-file'), 'the commit is looked up through the runner');

  // a real commit on a line the run branch does not have: made with plumbing, so the working tree (the QC files) is not touched
  const elsewhere = git(dir, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'elsewhere');
  const off = await runWith(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', elsewhere.slice(0, 7)], recorded(calls));
  assert.equal(off.code, 2, off.out);
  assert.match(off.err, /is not on autopilot\/run-one/);

  // a commit the run made on its own branch: the base commit itself is refused (review 6)
  write(join(dir, 'story.txt'), 'the story\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'the story');
  const head = git(dir, 'rev-parse', 'HEAD');
  const ok = await runWith(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', head.slice(0, 7)], recorded(calls));
  assert.equal(ok.code, 0, ok.err);
  assert.ok(calls.some((c) => c[0] === 'git' && c[1] === 'merge-base'), 'the branch is checked through the runner');
});

test('done refuses the run base commit, and a commit before the run: nothing is written; a commit the run made passes (review 6)', async () => {
  const dir = await gitProject();
  await startRun(dir, 'run-one', 'foo');
  passQc(dir);
  const before = read(runFile(dir));
  const base = (JSON.parse(before) as { base: { sha: string } }).base.sha;
  const calls: string[][] = [];

  const refused = await runWith(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', base.slice(0, 7)], recorded(calls));
  assert.equal(refused.code, 2, refused.out);
  assert.match(refused.err, /is the run's base commit/);
  assert.equal(read(runFile(dir)), before, 'nothing is written on a refusal');

  write(join(dir, 'story.txt'), 'the story\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'the story');
  const made = git(dir, 'rev-parse', 'HEAD');
  const ok = await runWith(dir, ['autopilot', 'done', 'run-one', 'foo', '--commit', made.slice(0, 7)], recorded(calls));
  assert.equal(ok.code, 0, ok.err);
  assert.equal((JSON.parse(read(runFile(dir))) as { stories: Array<{ commit: string }> }).stories[0]!.commit, made.slice(0, 7));
});
