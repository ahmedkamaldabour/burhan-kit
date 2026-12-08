import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { RUN_ID, parseRun } from '../src/hooks/core/autopilot-run.mjs';
import { RUN_ID_MAX, runIdFor } from '../src/lib/autopilot.js';
import { localTime } from '../src/lib/local-time.js';
import { cli, read } from './item-fixture.js';
import { addItem, AT_TERMINAL, git, gitProject, OWNER, runFile } from './autopilot-fixture.js';

const AT = new Date('2026-12-07T15:02:08.936Z');
const free = (): boolean => false;
const start = (dir: string, ...args: string[]) => cli(dir, ['autopilot', 'start', ...args], AT_TERMINAL);

test('the run id is the local date, each story\'s number with the first words of its name, and the owner\'s name (AC-01)', () => {
  assert.equal(runIdFor(AT, ['032-fix-agent-bypasses', '034-token-savings'], 'dev-dabour', free, 'Africa/Cairo'), '2026-12-07-032-fix-agent-bypasses-034-token-savings-dev-dabour');
  assert.equal(runIdFor(AT, ['035-autopilot-run-name-and-report'], 'Ahmed Dabour', free, 'Africa/Cairo'), '2026-12-07-035-autopilot-run-name-ahmed-dabour', 'three words of a long name; a name of two words is joined by a hyphen');
  assert.equal(runIdFor(new Date('2026-12-07T23:30:00Z'), ['035-x'], 'dev-dabour', free, 'Africa/Cairo'), '2026-12-08-035-x-dev-dabour', 'the date is the local one, not the UTC one');
  assert.equal(runIdFor(AT, ['Old_Item.v2'], 'Zoë', free, 'UTC'), '2026-12-07-old-item-v2-zoe', 'a story with no number keeps its words; capitals, dots, underscores and accents become plain');
  assert.equal(runIdFor(AT, ['032-fix'], 'أحمد', free, 'UTC'), '2026-12-07-032-fix', 'a name with no plain letter or digit adds nothing');
});

test('a long batch fits in 80 characters: the longest story loses words first, then the owner\'s name goes (AC-02)', () => {
  const ten = Array.from({ length: 10 }, (_, i) => `${String(i + 1).padStart(3, '0')}-some-rather-long-story-name`);
  const id = runIdFor(AT, ten, 'a-very-long-owner-name-indeed', free, 'UTC');
  assert.ok(id.length <= RUN_ID_MAX, `${id.length}: ${id}`);
  assert.ok(RUN_ID.test(id), id);
  assert.ok(id.startsWith('2026-12-07-001'), id);
  for (let i = 1; i <= 10; i++) assert.ok(id.includes(String(i).padStart(3, '0')), `story ${i} keeps its number: ${id}`);
  const two = runIdFor(AT, ['001-alpha-beta-gamma', '002-delta-epsilon-zeta'], 'x'.repeat(30), free, 'UTC');
  assert.equal(two, '2026-12-07-001-alpha-beta-gamma-002-delta-epsilon-zeta-xxxxxxxxxxxxxxxxxxxxxxxx', 'the owner part is at most 24 characters');
  const cut = runIdFor(AT, ['001-alpha-beta-gamma', '002-deltadeltadeltadeltadeltadelta-epsilon'], 'dev-dabour', free, 'UTC');
  assert.ok(cut.length <= RUN_ID_MAX && cut.endsWith('-dev-dabour'), cut);
});

test('an id in use gets -2, -3 …, and the suffix still fits; when every one is taken the owner is told to choose --id (AC-03)', () => {
  const used = new Set(['2026-12-07-032-fix-dev-dabour', '2026-12-07-032-fix-dev-dabour-2']);
  assert.equal(runIdFor(AT, ['032-fix'], 'dev-dabour', (x) => used.has(x), 'UTC'), '2026-12-07-032-fix-dev-dabour-3');
  const long = Array.from({ length: 10 }, (_, i) => `${String(i + 1).padStart(3, '0')}-some-rather-long-story-name`);
  const first = runIdFor(AT, long, 'dev-dabour', free, 'UTC');
  const second = runIdFor(AT, long, 'dev-dabour', (x) => x === first, 'UTC');
  assert.ok(second.endsWith('-2') && second.length <= RUN_ID_MAX && RUN_ID.test(second), second);
  assert.throws(() => runIdFor(AT, ['032-fix'], 'dev-dabour', () => true, 'UTC'), /are all taken: choose one with --id/);
});

test('start without --id names the run, its folder and its branch after the date, the stories and the owner; a second run of the same stories that day gets -2 (AC-01, AC-03)', async () => {
  const dir = await gitProject();
  await addItem(dir, 'bar');
  const today = localTime(new Date().toISOString()).slice(0, 10);
  const r = await start(dir, '--by', OWNER, '--stories', 'foo,bar');
  assert.equal(r.code, 0, r.err);
  const id = `${today}-foo-bar-dev-dabour`;
  assert.match(r.out, new RegExp(`autopilot start: run ${id} authorized by dev-dabour`));
  assert.ok(existsSync(runFile(dir, id)), 'the folder has the id');
  assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), `autopilot/${id}`, 'the branch has the id');
  assert.equal((await cli(dir, ['autopilot', 'stop', id])).code, 0);
  git(dir, 'checkout', '-q', 'main');
  const again = await start(dir, '--by', OWNER, '--stories', 'foo,bar');
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, new RegExp(`run ${id}-2 authorized by`));
});

test('start without --id skips an id whose folder is there without a record (AC-03)', async () => {
  const dir = await gitProject();
  const today = localTime(new Date().toISOString()).slice(0, 10);
  mkdirSync(join(dir, '.burhan', 'local', 'autopilot', `${today}-foo-dev-dabour`), { recursive: true });
  const r = await start(dir, '--by', OWNER, '--stories', 'foo');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`run ${today}-foo-dev-dabour-2 authorized by`));
});

test('--id still names the run, now up to 80 characters; 81 is refused (AC-04)', async () => {
  const dir = await gitProject();
  const long = `r${'x'.repeat(79)}`;
  const bad = await start(dir, '--by', OWNER, '--stories', 'foo', '--id', `${long}x`);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /--id is 3 to 80 lowercase letters, digits and hyphens/);
  const ok = await start(dir, '--by', OWNER, '--stories', 'foo', '--id', long);
  assert.equal(ok.code, 0, ok.err);
  assert.equal((JSON.parse(read(runFile(dir, long))) as { id: string }).id, long);
});

test('a run of an older id still reads, and status, resume and --under take it (AC-04)', async () => {
  const dir = await gitProject();
  const r = await start(dir, '--by', OWNER, '--stories', 'foo', '--id', '20261207-1502-416d');
  assert.equal(r.code, 0, r.err);
  assert.notEqual(parseRun(read(runFile(dir, '20261207-1502-416d'))), null);
  assert.match((await cli(dir, ['autopilot', 'status', '20261207-1502-416d'])).out, /run 20261207-1502-416d — live, on foo/);
  assert.match((await cli(dir, ['autopilot', 'resume', '20261207-1502-416d'])).out, /run 20261207-1502-416d — live, on foo/);
  const long = `${'a'.repeat(80)}`;
  assert.match((await cli(dir, ['approve', 'story', 'foo', '--under', `autopilot:${long}`])).err, /there is no run "a{80}"/, 'a long id reaches the run lookup');
  assert.match((await cli(dir, ['approve', 'story', 'foo', '--under', `autopilot:${long}a`])).err, /--under is autopilot:<run id>/, 'an id of 81 is no run id');
});
