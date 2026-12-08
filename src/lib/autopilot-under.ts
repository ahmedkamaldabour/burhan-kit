import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { appendLog, readRun, RUN_ID, runDir, standing, stampOf, type LogName, type Run } from '../hooks/core/autopilot-run.mjs';
import { currentBranch, realRunner } from './autopilot-git.js';
import { BurhanError } from './errors.js';
import { realTarget } from './fs-safe.js';
import { itemFolder, overallStatus, planPath, readOr } from './item-files.js';
import { assertInside } from './item-io.js';
import { docsLocation } from './status.js';

/** An approval or a decision made under an authorization the owner recorded in advance (`burhan autopilot start`): the run, and the words that stand where an owner's name would stand. */
export interface Under { run: Run; stamp: string; project: string }

/** `--under autopilot:<run id>` for the story, plan, QC, deviation and finding commands. Every refusal here writes nothing: there is no such run, it is not live (stopped by the kill switch, past its deadline,
 *  a limit reached, or finished), the item is not the story the run is on, or git is not on the run's own branch. `--by` beside it is refused: an owner's name and an authorization are two ways to approve, never both. */
export function underRun(target: string, item: string, o: { by?: string; under?: string; docs?: string }): Under {
  if (o.by !== undefined) throw new BurhanError('--by and --under together: an owner\'s name and an authorization are two ways to approve; give one');
  const m = /^autopilot:(\S+)$/.exec((o.under ?? '').trim());
  if (m === null || !RUN_ID.test(m[1]!)) throw new BurhanError('--under is autopilot:<run id>, the run the owner started (burhan autopilot status lists the runs)');
  const project = realTarget(target);
  const found = readRun(project, m[1]!);
  if (found === null) throw new BurhanError(`--under: there is no run "${m[1]}" in this project`);
  const { run, stopped } = found;
  const st = standing(run, new Date(), stopped);
  if (!st.live) throw new BurhanError(`--under: run ${run.id} is not live: ${st.why}`);
  const story = run.stories.find((s) => s.id === item);
  if (story === undefined) throw new BurhanError(`--under: ${item} is not in run ${run.id}`);
  if (story.state === 'parked') throw new BurhanError(`--under: ${item} is parked (Paused) in run ${run.id}`);
  if (story.state === 'done') throw new BurhanError(`--under: ${item} is already done in run ${run.id}`);
  // The owner may pause or supersede a plan by hand (item set): the run still lists the story, but the plan is not to be approved under it.
  const { dir } = itemFolder(docsLocation(target, o.docs).abs, item, 'approve');
  const plan = readOr(planPath(dir, item));
  const planStatus = plan === null ? null : overallStatus(plan);
  if (planStatus === 'Paused' || planStatus === 'Superseded') throw new BurhanError(`--under: the plan of ${item} is ${planStatus}: --under is refused; the owner paused or superseded it, and the run does not authorize it`);
  const branch = currentBranch(realRunner, project);
  if (branch !== run.branch) throw new BurhanError(`--under: git is on ${branch ?? 'no branch'}, not ${run.branch}: a run works on its own branch only`);
  if (st.current !== item) throw new BurhanError(`--under: run ${run.id} is on ${st.current}: one story at a time, in the listed order`);
  return { run, stamp: stampOf(run), project };
}

/** A line of a run's log (`approvals` or `decided`), written before the row it records. */
export interface LogLine { name: LogName; line: Record<string, unknown> }
/** The approvals line of a row: the item, the gate, and the owner the run was started by (the record `autopilot status` and the final report list). */
export const approvalLine = (under: Under, item: string, gate: string): LogLine => ({ name: 'approvals', line: { item, gate, by: under.run.by } });
/** The choice line of a deviation the agent resolved: the same record `autopilot decided` writes, so the final report lists it. */
export const choiceLine = (entry: { item: string; question: string; options: string[]; chosen: string; why: string }): LogLine => ({ name: 'decided', line: { ac: '—', ...entry } });

/** Writes the run-log lines of a row BEFORE the row is written, so a row that stands always has its line (AC-14). When a line cannot be written, the lines already written are voided and this throws: nothing was written and the command refuses. The returned function voids them all, for when the row write then fails; a line that is voided is not listed (readLog skips it). */
export function logBefore(under: Under, lines: LogLine[]): () => void {
  const written: Array<{ name: LogName; id: string; item: unknown; gate: unknown }> = [];
  const voidAll = (): void => {
    for (const w of written) {
      // If this line cannot be written either, the earlier line stays and the log claims a row that was not written: the command has already failed, and nothing else can mark it.
      try { appendLog(under.project, under.run.id, w.name, { id: randomUUID(), at: new Date().toISOString(), voidOf: w.id, item: w.item, gate: w.gate }); } catch { /* see above */ }
    }
  };
  for (const l of lines) {
    const id = randomUUID();
    try {
      assertInside(under.project, join(runDir(under.project, under.run.id), `${l.name}.jsonl`));
      appendLog(under.project, under.run.id, l.name, { id, at: new Date().toISOString(), ...l.line });
    } catch (e) {
      voidAll();
      throw new BurhanError(`the run's list of ${l.name === 'approvals' ? 'approvals' : 'choices'} cannot be written (${(e as Error).message}): nothing was written; burhan autopilot status reads that list`);
    }
    written.push({ name: l.name, id, item: l.line.item, gate: l.line.gate });
  }
  return voidAll;
}

/** What an authorization never decides about a finding: `accepted` is the owner's alone, and a Critical is fixed or the story is parked. */
export function underRefusal(f: { id: number; severity: string }, decision: string): void {
  if (decision === 'accepted') throw new BurhanError(`finding #${f.id}: accepted is the owner's alone; under an autopilot run a finding is fixed, or left to a discovery (a Critical that cannot be fixed parks the story)`);
  if (decision === 'discovery' && f.severity === 'Critical') throw new BurhanError(`finding #${f.id} is Critical: under an autopilot run it is fixed, or the story is parked (burhan autopilot park); the agent does not leave a Critical to a discovery`);
}
