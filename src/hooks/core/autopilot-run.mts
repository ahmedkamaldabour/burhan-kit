/** The autopilot run record: one JSON file per run under `.burhan/local/autopilot/<run id>/`, written only by `burhan autopilot` commands (phases/autopilot.md).
 *  Pure parsing and standing, plus the few file readers the CLI and the hooks share. Hook files are copied into projects: only node: imports and sibling files here. */
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const AUTOPILOT_DIR = '.burhan/local/autopilot';
export const RUN_FILE = 'run.json';
export const STOP_FILE = 'STOP';
/** A run id is also the end of a branch name and a folder name: 3 to 80 lowercase letters, digits and hyphens (an id of an older run, at most 40, still reads). */
export const RUN_ID = /^[a-z0-9][a-z0-9-]{2,79}$/;
/** The owner's name in a record: plain text, as it reaches the agent's context at every session start. The name of a person, not of a tool or a sentence: one to four words, each of letters, digits and . _ ' -. */
export const OWNER_NAME = /^(?=.*\p{L})[\p{L}\p{N}._'-]{1,30}(?: [\p{L}\p{N}._'-]{1,30}){0,3}$/u;
/** A story id is a folder name of the docs location. */
const STORY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
/** What stands where an owner's name stood in a row written under an authorization. `person()` refuses a name that starts with it. */
export const STAMP_PREFIX = 'pre-authorized by ';

/** Cyrillic and Greek letters that look like Latin ones (a common, short list): a name that spells the stamp word with them still reads like it, so they are folded. */
const LOOKALIKES: Record<string, string> = {
  '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u0458': 'j', '\u04bb': 'h', '\u0501': 'd', '\u0455': 's',
  '\u03b1': 'a', '\u03b5': 'e', '\u03bf': 'o', '\u03c1': 'p', '\u03b9': 'i', '\u03c5': 'u', '\u03c4': 't', '\u03bd': 'v', '\u03ba': 'k', '\u03c7': 'x',
};
/** A text with its case, its accents and its Unicode width taken away, the lookalikes of LOOKALIKES folded to Latin letters, the British spelling `authorised` read as `authorized`, and every character that is not a letter taken away: the stamp word is found in it however it is spelled. */
export const squashed = (text: string): string => Array.from(text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(), (c) => LOOKALIKES[c] ?? c).join('').replace(/[^\p{L}]/gu, '').replace(/authorised/g, 'authorized');
/** A name a record may keep: `OWNER_NAME`, and no stamp word anywhere in it. */
export const ownerNameOk = (name: string): boolean => OWNER_NAME.test(name) && !squashed(name).includes('preauthorized');

export type StoryState = 'pending' | 'done' | 'parked';
export interface RunStory { id: string; state: StoryState; reason: string; commit: string; at: string }
export interface Run {
  version: 1;
  id: string;
  /** The owner's name, as given to `autopilot start --by`. */
  by: string;
  started: string;
  deadline: string;
  branch: string;
  base: { branch: string; sha: string };
  limits: { items: number; failures: number; hours: number };
  /** Parks in a row: a parked story adds one, a done story sets it back to zero. */
  failures: number;
  /** When `autopilot stop` ended the run, written in the record too: the stop stays when the STOP file is deleted. Absent until then. */
  stoppedAt?: string;
  stories: RunStory[];
  /** When the branch was pushed by `autopilot push` ('' until then) and the pull request URL ('' until `autopilot pr` opened one). */
  pushed: string;
  pr: string;
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isInt = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min;
/** A commit id in a record: 7 to 40 hex characters, so a value can never be read by git as an option. */
const HEX_SHA = /^[0-9a-f]{7,40}$/;
const isTime = (v: unknown): v is string => isStr(v) && !Number.isNaN(Date.parse(v));
const rec = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The run a file's text holds, or null when it is not exactly a run record (a record that is not read is a run that does not exist). */
export function parseRun(text: string): Run | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  const r = rec(raw);
  if (r === null || r.version !== 1 || !isStr(r.id) || !RUN_ID.test(r.id) || !isStr(r.by) || !ownerNameOk(r.by.trim())) return null;
  const base = rec(r.base);
  const limits = rec(r.limits);
  if (!isTime(r.started) || !isTime(r.deadline) || r.branch !== `autopilot/${r.id}` || base === null || !isStr(base.branch) || !isStr(base.sha) || !HEX_SHA.test(base.sha) || limits === null) return null;
  if (!isInt(limits.items, 1) || !isInt(limits.failures, 1) || !isInt(limits.hours, 1) || !isInt(r.failures, 0) || !isStr(r.pushed) || !isStr(r.pr) || !Array.isArray(r.stories) || r.stories.length === 0) return null;
  if (r.stoppedAt !== undefined && (!isStr(r.stoppedAt) || (r.stoppedAt !== '' && !isTime(r.stoppedAt)))) return null;
  const stories: RunStory[] = [];
  for (const s of r.stories) {
    const o = rec(s);
    if (o === null || !isStr(o.id) || !STORY_ID.test(o.id) || !isStr(o.reason) || !isStr(o.commit) || !isStr(o.at) || (o.state !== 'pending' && o.state !== 'done' && o.state !== 'parked') || (o.state === 'done' && !HEX_SHA.test(o.commit))) return null;
    if (stories.some((x) => x.id === o.id)) return null;
    stories.push({ id: o.id, state: o.state, reason: o.reason, commit: o.commit, at: o.at });
  }
  return { version: 1, id: r.id, by: r.by.trim(), started: r.started, deadline: r.deadline, branch: r.branch, base: { branch: base.branch, sha: base.sha }, limits: { items: limits.items, failures: limits.failures, hours: limits.hours }, failures: r.failures, stories, pushed: r.pushed, pr: r.pr, ...(isStr(r.stoppedAt) && r.stoppedAt !== '' ? { stoppedAt: r.stoppedAt } : {}) };
}

export type Standing = { live: true; current: string } | { live: false; why: string };

/** Is the run live now? The first reason that stops it is the one said. `current` is the first story still pending: one story at a time, in the listed order. */
export function standing(run: Run, now: Date, stopped: boolean): Standing {
  if (stopped) return { live: false, why: 'stopped: the kill-switch file STOP exists' };
  if (run.stoppedAt !== undefined) return { live: false, why: `stopped: the stop is recorded in the run record (${run.stoppedAt}); a stopped run stays stopped: start a new run to go on` };
  const pending = run.stories.filter((s) => s.state === 'pending');
  if (pending.length === 0) return { live: false, why: 'finished: every story is done or parked' };
  if (now.getTime() >= Date.parse(run.deadline)) return { live: false, why: `the deadline passed (${run.deadline})` };
  const finished = run.stories.length - pending.length;
  if (finished >= run.limits.items) return { live: false, why: `the item limit is reached (${run.limits.items})` };
  if (run.failures >= run.limits.failures) return { live: false, why: `${run.failures} failures in a row (the limit is ${run.limits.failures})` };
  return { live: true, current: pending[0]!.id };
}

/** Why a run may not ship its work (push the branch, open the pull request) now, or null. The end of a run (finished, a limit reached) is when the work ships, so only the kill switch and the deadline refuse. */
export function shipRefusal(run: Run, now: Date, stopped: boolean): string | null {
  if (stopped) return 'stopped: the kill-switch file STOP exists';
  if (run.stoppedAt !== undefined) return `stopped: the stop is recorded in the run record (${run.stoppedAt}); a stopped run stays stopped: start a new run to go on`;
  if (now.getTime() >= Date.parse(run.deadline)) return `the deadline passed (${run.deadline})`;
  return null;
}

/** The words that stand in a row where an owner's name would stand: `pre-authorized by <owner> in run <id>`. */
export const stampOf = (run: Pick<Run, 'by' | 'id'>): string => `${STAMP_PREFIX}${run.by} in run ${run.id}`;

export const runDir = (project: string, id: string): string => join(project, AUTOPILOT_DIR, id);

/** The run with that id and whether its kill-switch file exists; null when there is no such readable run. */
export function readRun(project: string, id: string): { run: Run; stopped: boolean } | null {
  if (!RUN_ID.test(id)) return null;
  try {
    const dir = runDir(project, id);
    const run = parseRun(readFileSync(join(dir, RUN_FILE), 'utf8'));
    return run === null || run.id !== id ? null : { run, stopped: existsSync(join(dir, STOP_FILE)) };
  } catch { return null; }
}

/** A run whose record file is there and does not read as a run. Its stories are not known, so it authorizes nothing; only `autopilot stop` acts on it. */
export function unreadableRun(project: string, id: string): boolean {
  return RUN_ID.test(id) && existsSync(join(runDir(project, id), RUN_FILE)) && readRun(project, id) === null;
}

/** The ids of the run folders whose record is there and does not read, in order. */
export function unreadableRuns(project: string): string[] {
  let names: string[] = [];
  try { names = readdirSync(join(project, AUTOPILOT_DIR)); } catch { return []; }
  return names.sort().filter((n) => unreadableRun(project, n));
}

/** Every readable run of the project, by id. */
export function allRuns(project: string): Array<{ run: Run; stopped: boolean }> {
  let names: string[] = [];
  try { names = readdirSync(join(project, AUTOPILOT_DIR)); } catch { return []; }
  const out: Array<{ run: Run; stopped: boolean }> = [];
  for (const n of names.sort()) { const r = readRun(project, n); if (r !== null) out.push(r); }
  return out;
}

/** The runs that are live now. */
export const liveRuns = (project: string, now: Date = new Date()): Run[] => allRuns(project).filter((r) => standing(r.run, now, r.stopped).live).map((r) => r.run);

/** How long after its deadline a run still counts for the fence: a turn that ends a run (the last story, a limit, the deadline, `autopilot stop`) and then ships by hand is still read. The hook event gives no turn start, so this is the rule. */
export const FENCE_GRACE_MS = 24 * 60 * 60 * 1000;
/** The runs the fence reads at a turn end: every readable record whose deadline is not more than FENCE_GRACE_MS past, whatever its standing. */
export const fenceRuns = (project: string, now: Date = new Date()): Run[] => allRuns(project).map((r) => r.run).filter((run) => now.getTime() < Date.parse(run.deadline) + FENCE_GRACE_MS);

export type LogName = 'approvals' | 'decided';
/** The lines of a run's log (JSON, one object per line), without the lines a later line voided (`voidOf`: the id of the line that did not stand). A line that is not an object is skipped. */
export function readLog(project: string, id: string, name: LogName): Array<Record<string, unknown>> {
  try {
    const lines = readFileSync(join(runDir(project, id), `${name}.jsonl`), 'utf8').split('\n').filter((l) => l.trim() !== '').flatMap((l) => { try { const o = rec(JSON.parse(l)); return o === null ? [] : [o]; } catch { return []; } });
    const voided = new Set(lines.flatMap((o) => (typeof o.voidOf === 'string' ? [o.voidOf] : [])));
    return lines.filter((o) => typeof o.voidOf !== 'string' && !(typeof o.id === 'string' && voided.has(o.id)));
  } catch { return []; }
}
/** Adds one line to a run's log. The caller has checked that the run folder is inside the project. */
export function appendLog(project: string, id: string, name: LogName, entry: Record<string, unknown>): void {
  appendFileSync(join(runDir(project, id), `${name}.jsonl`), `${JSON.stringify(entry)}\n`);
}
