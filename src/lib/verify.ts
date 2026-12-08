import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, writeSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Io } from '../main.js';
import { evidenceMatches, type Tester } from '../hooks/core/evidence-cmd.mjs';
import { readProjectConfig } from './config.js';
import { BurhanError } from './errors.js';
import { codeState, type CodeState } from './fingerprint.js';
import { realTarget } from './fs-safe.js';
import { itemFolder, overallStatus, planPath, planRoute, readOr, resolveId } from './item-files.js';
import { assertInside, isSlug } from './item-io.js';
import { storyIsApproved } from '../hooks/core/item-contract.mjs';
import { routeAllowed } from '../hooks/core/item-model.mjs';
import { docsLocation } from './status.js';
import { launchFor, runLaunch } from './verify-run.js';

/** One line of `<slug>-verify.jsonl`. Only `burhan verify` writes it; a failed run is recorded too and no line is ever deleted. */
export interface VerifyRecord {
  schema: 1; ts: string; cmd: string; argv: string[]; exit: number | null; status: 'ok' | 'failed' | 'not-started';
  /** the code state before the run (`fp1:…`), or null with `why` */
  fingerprint: string | null; files: number; why?: string; platform: string; node: string;
}

export const verifyFile = (dir: string, slug: string): string => join(dir, `${slug}-verify.jsonl`);

/** The code state a record is compared with: every listed file except the docs location (the records live there), the state file and `.burhan/local/`. */
export function currentCodeState(target: string, docs?: string): CodeState {
  const values = readProjectConfig(realTarget(target)).values;
  const inside = (rel: string): string | null => {
    const r = rel.split('\\').join('/').replace(/^\.\//, '').replace(/\/+$/, '');
    return r === '' || r === '.' || r === '..' || r.startsWith('../') ? null : r;
  };
  const exclude = [docsLocation(target, docs).rel, values.WF_STATE_FILE || '.burhan/local/PROGRESS.md', '.burhan/local'].map(inside).filter((r): r is string => r !== null);
  return codeState(realTarget(target), exclude);
}

const isRecord = (r: unknown): r is VerifyRecord => {
  const x = r as Partial<VerifyRecord> | null;
  return x !== null && typeof x === 'object' && x.schema === 1 && typeof x.ts === 'string' && typeof x.cmd === 'string' && (x.exit === null || typeof x.exit === 'number')
    && (x.status === 'ok' || x.status === 'failed' || x.status === 'not-started') && (x.status !== 'ok' || x.exit === 0) && (x.fingerprint === null || typeof x.fingerprint === 'string');
};

/** The item's records, oldest first; a line that is not a record (torn, hand-written in another shape) is skipped. */
export function readVerifyRecords(dir: string, slug: string): VerifyRecord[] {
  const file = verifyFile(dir, slug);
  let text = '';
  try {
    if (!lstatSync(file).isFile()) return [];
    text = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out: VerifyRecord[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    try { const r: unknown = JSON.parse(line); if (isRecord(r)) out.push(r); } catch { /* not a record */ }
  }
  return out;
}

export type VerifyJudgement =
  | { kind: 'proven'; rec: VerifyRecord }
  | { kind: 'failed'; rec: VerifyRecord }
  | { kind: 'stated'; rec: VerifyRecord; why: string }
  | { kind: 'none'; note: string };

/** Which record decides: among the runs of a proof command (every run when `proof` is null), the latest one taken on the current code state. It proves when it
 *  passed and stops the finish when it failed. With no code state now, the latest run that had none either decides too: a pass is only stated, a failure stops
 *  the finish. `note` says why none counts; `pattern` names the key `proof` was read from, for the note. */
export function judgeVerify(recs: VerifyRecord[], current: CodeState, proof: Tester | null, pattern = 'WF_EVIDENCE_REGEX'): VerifyJudgement {
  if (recs.length === 0) return { kind: 'none', note: '' };
  const proofs = recs.filter((r) => proof === null || evidenceMatches(proof, r.cmd));
  if (proofs.length === 0) return { kind: 'none', note: ` (no burhan verify record runs a proof command: ${recs.length} record(s), none matches ${pattern})` };
  const latest = proofs[proofs.length - 1]!;
  if (current.value === null) {
    if (latest.fingerprint !== null) return { kind: 'none', note: ` (the code state cannot be taken now: ${current.why ?? 'no file list'})` };
    return latest.status === 'ok' ? { kind: 'stated', rec: latest, why: current.why ?? 'no file list' } : { kind: 'failed', rec: latest };
  }
  const same = proofs.filter((r) => r.fingerprint === current.value);
  if (same.length === 0) {
    const run = `the latest burhan verify run, ${latest.cmd} at ${latest.ts}`;
    return { kind: 'none', note: latest.fingerprint === null ? ` (${run}, has no code state and the project has one now, so it cannot be compared: run burhan verify again)` : ` (${run}, was on another code state: the code changed since)` };
  }
  const last = same[same.length - 1]!;
  return last.status === 'ok' ? { kind: 'proven', rec: last } : { kind: 'failed', rec: last };
}

/** True when the item's record file would really be inside the project, links followed: the check `burhan verify` makes before it writes. An item folder that is a link
 *  leading outside the project is not read, so a record planted there never counts. */
export function recordsInside(project: string, dir: string, slug: string): boolean {
  try { assertInside(project, verifyFile(dir, slug)); return true; } catch { return false; }
}

/** An item's records and the code state they are compared with (taken only when there is a record to compare). The one reading `item finish`, `guide` and `evidence` share. */
export interface ItemRecords { records: VerifyRecord[]; current: CodeState }
export function itemRecords(target: string, dir: string, slug: string, docs?: string): ItemRecords {
  const records = recordsInside(target, dir, slug) ? readVerifyRecords(dir, slug) : [];
  return { records, current: records.length > 0 ? currentCodeState(target, docs) : { value: null, files: 0 } };
}

/** The item's folder under the docs location, or null when the slug or the docs location is not usable: the commands that only report never fail on it. */
export function itemDirQuiet(target: string, slug: string, docs?: string): string | null {
  if (!isSlug(slug)) return null;
  try { return join(docsLocation(target, docs).abs, slug); } catch { return null; }
}

/** The full id of the item an argument names, for the commands that only report (`evidence --item`): the argument itself when no folder matches or the docs location
 *  is not usable (the ledger may name an item whose folder is gone); an argument that names more than one item is refused with the candidates. */
export function itemIdForReport(target: string, arg: string, docs?: string): string {
  if (!isSlug(arg)) return arg;
  let abs: string;
  try { abs = docsLocation(target, docs).abs; } catch { return arg; }
  return resolveId(abs, arg) ?? arg;
}

/** The item's records for the commands that only report: null when the slug or the docs location is not usable. One call reads the records and takes the code state once. */
export function itemRecordsQuiet(target: string, slug: string, docs?: string): ItemRecords | null {
  const dir = itemDirQuiet(target, slug, docs);
  return dir === null ? null : itemRecords(target, dir, slug, docs);
}

/** True unless the edit provably came no later than the record: a time that cannot be read counts as later, the safe side (a stated record then does not count). */
export const editAfter = (editAt: string, recordAt: string): boolean => !(Date.parse(editAt) <= Date.parse(recordAt));

/** The stage an item is at when `burhan verify` must refuse it because nothing is built yet, or null (verify goes on). Only a route that has a plan is judged, and only on what its files say
 *  exactly: a story with no plan yet (`story draft`, `story approved, no plan`), a plan that is Draft, a plan that is Approved. A plan In progress (the first
 *  `burhan item set <slug> unit N in-progress` moves an Approved plan there), Completed, Paused or Superseded, a route with no plan (a patch, a read-only route), a route that
 *  cannot be read exactly and a plan status that is not a known word are left alone: a refusal needs positive evidence. */
export function beforeBuild(dir: string, slug: string): string | null {
  const story = readOr(join(dir, `${slug}-story.md`));
  const plan = readOr(planPath(dir, slug));
  const route = planRoute(story ?? '') || planRoute(plan ?? '');
  if (route === '' || !routeAllowed(route)) return null;
  const [type = '', scope = ''] = route.split(' / ');
  if (scope === 'patch' || type === 'investigation' || (type === 'bug' && scope === 'spike')) return null;
  if (plan === null) return story === null ? null : storyIsApproved(story) ? 'story approved, no plan' : 'story draft';
  const status = overallStatus(plan);
  return status === 'Draft' ? 'plan draft' : status === 'Approved' ? 'plan approved, nothing started' : null;
}

/** Refuses a record file that would really land outside the project (links followed) or that is not a plain file. `verify` checks it before the command runs and again just before it appends. */
function checkRecordFile(project: string, file: string): void {
  assertInside(project, file);
  let kind: 'none' | 'file' | 'other' = 'none';
  try { kind = lstatSync(file).isFile() ? 'file' : 'other'; } catch { /* not there yet */ }
  if (kind === 'other') throw new BurhanError(`refusing to write ${file}: it is not a plain file`);
}

/** Appends through one fd opened with O_NOFOLLOW (0 where the platform has none): a link swapped in after the last check is refused by the open, and nothing is written.
 *  A link already in the path (inside the project) is resolved first, as before; only the final name is opened without following. */
export function appendNoFollow(project: string, file: string, text: string): void {
  let real = file;
  try { real = realpathSync(file); } catch { /* not there yet: the open creates it */ }
  assertInside(project, real);
  let fd: number;
  try { fd = openSync(real, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o666); }
  catch (e) { throw new BurhanError(`refusing to write ${file}: ${(e as NodeJS.ErrnoException).code === 'ELOOP' ? 'it became a link while the command ran' : (e as Error).message}; nothing was recorded`); }
  try { writeSync(fd, text); } finally { closeSync(fd); }
}

/** How many of the last output lines `verify` prints after a pass; a failure or a command that could not start prints the whole output. All of it is in the log. */
export const VERIFY_TAIL = { pass: 20 } as const;
/** A line of a pass's tail longer than this is cut (the log keeps it whole). */
const LINE_MAX = 500;
/** The tail is read from the last bytes of the log only. */
const TAIL_BYTES = 1 << 20;

/** The log of an item's last `verify` run, relative to the project: under `.burhan/local/`, which git ignores and the code state leaves out. */
export const verifyLog = (slug: string): string => `.burhan/local/verify/${slug}.log`;

/** Opens the log for writing (made empty), or returns why it could not: the command then prints to the terminal as before. A log path that leads
 *  outside the project (a link) is refused before the command runs. */
function openLog(project: string, rel: string): { fd: number } | { why: string } {
  const file = join(project, rel);
  assertInside(project, file); // before the folder is made: a linked .burhan/local must not get a folder outside the project
  try { mkdirSync(join(file, '..'), { recursive: true }); } catch (e) { return { why: (e as NodeJS.ErrnoException).code ?? (e as Error).message }; }
  let real = file;
  try { real = realpathSync(file); } catch { /* not there yet: the open creates it */ }
  assertInside(project, real);
  try { return { fd: openSync(real, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0), 0o600) }; }
  catch (e) { return { why: (e as NodeJS.ErrnoException).code ?? (e as Error).message }; }
}

/** The number of lines of the log and its last `n` lines, each cut at LINE_MAX characters; with `n` Infinity, every line of the log, none cut. */
export function logTail(path: string, n: number): { total: number; tail: string[] } {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    let total = 0;
    let last = 0x0a;
    const chunk = Buffer.alloc(1 << 16);
    for (let at = 0; at < size;) { const got = readSync(fd, chunk, 0, chunk.length, at); if (got === 0) break; for (let i = 0; i < got; i++) if (chunk[i] === 0x0a) total++; last = chunk[got - 1]!; at += got; }
    if (size > 0 && last !== 0x0a) total++;
    const whole = n === Infinity;
    const from = whole ? 0 : Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - from);
    readSync(fd, buf, 0, buf.length, from);
    const lines = buf.toString('utf8').replace(/\n$/, '').split('\n').map((l) => l.replace(/\r$/, ''));
    const tail = size === 0 ? [] : whole ? lines : lines.slice(-n).map((l) => { const chars = Array.from(l); return chars.length > LINE_MAX ? `${chars.slice(0, LINE_MAX).join('')}… (${chars.length - LINE_MAX} more characters in the log)` : l; });
    return { total, tail };
  } finally { closeSync(fd); }
}

/** `burhan verify <slug> -- <command> [args]`: runs the command in the project without a shell, shows its output (only the end after a pass) and how it ended, and appends one record to the item's
 *  `<slug>-verify.jsonl`: the command, exit code, time and the code state before the run. Exit 0 on a pass, 1 on a failure or a command that could not start, 2 on a
 *  refusal (nothing is recorded then). It runs with the user's rights: it is not a sandbox. */
export function verify(target: string, slug: string | undefined, argv: string[], io: Io, o: { docs?: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {}): number {
  const project = realTarget(target);
  const { slug: s, dir } = itemFolder(docsLocation(target, o.docs).abs, slug, 'verify');
  if (argv.length === 0 || argv[0] === '') throw new BurhanError(`verify needs a command after --: burhan verify ${s} -- <command> [args]`);
  const stage = beforeBuild(dir, s);
  if (stage !== null) {
    const next = stage.startsWith('story') ? 'write and approve the plan first' : `start the first sub-unit with burhan item set ${s} unit 1 in-progress`;
    throw new BurhanError(`item "${s}" is before build (${stage}): nothing is built yet, so a proof now proves nothing; ${next}, then run burhan verify again. Nothing was recorded`);
  }
  const platform = o.platform ?? process.platform;
  const env = o.env ?? process.env;
  const launch = launchFor(argv, { platform, env, cwd: project });
  const file = verifyFile(dir, s);
  checkRecordFile(project, file);
  const cmd = argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
  const before = currentCodeState(target, o.docs);
  const logRel = verifyLog(s);
  const log = openLog(project, logRel);
  io.stdout(`verify: ${s} — running ${cmd} (no shell)\n`);
  if ('why' in log) io.stdout(`verify: the output could not be written to ${logRel} (${log.why}), so it is shown in full\n`);
  let run;
  try { run = runLaunch(launch, project, o.env, 'fd' in log ? log.fd : undefined); }
  finally { if ('fd' in log) closeSync(log.fd); }
  if ('fd' in log) {
    const { total, tail } = logTail(join(project, logRel), run.status === 'ok' ? VERIFY_TAIL.pass : Infinity);
    const head = total === 0 ? 'verify: the command printed nothing' : total <= tail.length ? `verify: all ${total} output lines (also in ${logRel}):` : `verify: the last ${tail.length} of ${total} output lines; all of them are in ${logRel}:`;
    io.stdout(`${[head, ...tail].join('\n')}\n`);
  }
  // The command ran with the user's rights and may have replaced the record file with a link: look again just before the append.
  try { checkRecordFile(project, file); } catch (e) { throw new BurhanError(`${(e as Error).message}; the command changed it while it ran, so nothing was recorded`); }
  const after = currentCodeState(target, o.docs);
  const why = [run.why, before.why].filter((w): w is string => w !== undefined).join('; ');
  const rec: VerifyRecord = { schema: 1, ts: new Date().toISOString(), cmd, argv, exit: run.exit, status: run.status, fingerprint: before.value, files: before.files, ...(why !== '' ? { why } : {}), platform, node: process.version };
  appendNoFollow(project, file, `${JSON.stringify(rec)}\n`);
  const where = relative(target, file).split(sep).join('/');
  const ended = run.status === 'ok' ? 'passed' : run.status === 'failed' ? 'FAILED' : 'could not start';
  const state = before.value === null ? `no code state (${before.why ?? 'no file list'})` : `code state ${before.value.slice(0, 16)}… over ${before.files} files`;
  io.stdout(`verify: ${ended} — exit ${run.exit ?? 'none'}${run.why !== undefined ? ` (${run.why})` : ''} · ${state} · recorded in ${where}\n`);
  if (before.value !== null && after.value !== before.value) io.stdout('verify: the command changed files the code state covers, so item finish will not match this record: add what it writes to .gitignore, or run burhan verify again (the next record holds the state with those files)\n');
  io.stdout(run.status === 'ok' ? `next: burhan item finish ${s} once every sub-unit is Reviewed and the gates are ticked\n` : `next: fix the failure and run burhan verify ${s} -- ${cmd} again (this run stays recorded)\n`);
  return run.status === 'ok' ? 0 : 1;
}
