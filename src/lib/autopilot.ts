import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Io } from '../main.js';
import { allRuns, AUTOPILOT_DIR, appendLog, ownerNameOk, readLog, readRun, RUN_FILE, RUN_ID, runDir, shipRefusal, standing, STAMP_PREFIX, STOP_FILE, type Run, unreadableRun, unreadableRuns } from '../hooks/core/autopilot-run.mjs';
import { parseId } from '../hooks/core/item-id.mjs';
import { person } from './approve.js';
import { currentBranch, realRunner, scrub, type Runner } from './autopilot-git.js';
import { BurhanError } from './errors.js';
import { readItemFindings } from './findings.js';
import { putFile, realTarget } from './fs-safe.js';
import { withLock, writeFileAtomic } from './state-write.js';
import { MAX_ITEMS, readBatch, refuseLiveClash, refuseUnreadableRuns, unreadableText, warningLines } from './autopilot-plan.js';
import { itemFolder, overallStatus, planPath, setFieldLine, readForWrite } from './item-files.js';
import { assertInside, oneLine, today } from './item-io.js';
import { readItem } from './items.js';
import { prBody } from './pr-body.js';
import { docsLocation } from './status.js';

const SHA = /^[0-9a-f]{7,40}$/;
const words = (text: string): number => text.split(/\s+/).filter((w) => w !== '').length;
const cell = (text: string): string => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();

export const need = (project: string, id: string | undefined): { run: Run; stopped: boolean } => {
  if (id === undefined || !RUN_ID.test(id)) throw new BurhanError('a run id is needed: 3 to 40 lowercase letters, digits and hyphens (burhan autopilot status lists the runs)');
  const found = readRun(project, id);
  if (found === null) {
    if (unreadableRun(project, id)) throw new BurhanError(unreadableText(id));
    throw new BurhanError(`there is no run "${id}" in this project (burhan autopilot status lists the runs)`);
  }
  return found;
};

/** The run's record changed by `change` and written back. The record is read and written under the run's lock file, so two commands of the kit
 *  take turns; the write is a temp file renamed over the record, so an interrupted write leaves the old record. A hand edit ignores the lock. */
function update(project: string, id: string, change: (run: Run) => void): Run {
  const dir = runDir(project, id);
  const path = join(dir, RUN_FILE);
  assertInside(project, path);
  return withLock(join(dir, `${RUN_FILE}.lock`), 'the run record', () => {
    const run = structuredClone(need(project, id).run);
    change(run);
    writeFileAtomic(path, `${JSON.stringify(run, null, 2)}\n`);
    return run;
  });
}

/** A whole number flag within its range, or its default when the flag is absent. */
function limit(value: string | undefined, flag: string, min: number, max: number, dflt: number): number {
  if (value === undefined) return dflt;
  const n = /^\d{1,3}$/.test(value.trim()) ? Number(value) : NaN;
  if (!(n >= min && n <= max)) throw new BurhanError(`${flag} is a whole number from ${min} to ${max}`);
  return n;
}

/** What the report and `status` say about CI: the kit never reads a pull request's checks, never waits for them and never parks a story on them. */
export const CI_NOT_MEASURED = 'CI was not measured: the kit does not read checks; the owner looks at the pull request.';

/** The owner's name for a shell line: plain when it is one word of safe characters, else in double quotes (a name `ownerNameOk` passes, like the name of a record, has no `"`, `$` or backtick). */
export const nameArg = (by: string): string => (/^[A-Za-z0-9._-]+$/.test(by) ? by : `"${by}"`);

const counts = (run: Run): string => {
  const done = run.stories.filter((s) => s.state === 'done').length;
  const parked = run.stories.filter((s) => s.state === 'parked').length;
  return `${done} done, ${parked} parked, ${run.stories.length - done - parked} waiting`;
};

/** `burhan autopilot start --by <owner name> --stories <id,id,…> [--hours N] [--max-items N] [--max-failures N] [--id <run id>]`: the owner's advance authorization for one run. It checks everything before it writes
 *  anything, writes the record under `.burhan/local/autopilot/<run id>/`, creates the branch `autopilot/<run id>` from the current branch and checks it out, and prints the record and what the kit cannot refuse. */
export function autopilotStart(target: string, o: { by?: string; stories?: string; id?: string; hours?: string; maxItems?: string; maxFailures?: string; docs?: string }, io: Io, run: Runner = realRunner): number {
  // The owner runs it in their own terminal (WORKFLOW §4 D); an agent's shell has no terminal on stdin and stdout. Refused before anything is read or written.
  if (io.interactive !== true) {
    const by = o.by !== undefined && ownerNameOk(o.by.trim()) ? nameArg(o.by.trim()) : '<owner name>';
    const stories = o.stories !== undefined && /^[A-Za-z0-9._-]+(,[A-Za-z0-9._-]+)*$/.test(o.stories.trim()) ? o.stories.trim() : '<id,id,…>';
    throw new BurhanError(`autopilot start needs a person at a terminal: stdin and stdout are not both a terminal here, so the command may come from an agent's shell, and nothing was recorded. The owner runs it in their own terminal: burhan autopilot start --by ${by} --stories ${stories}`);
  }
  const project = realTarget(target);
  const by = person(o.by, 'authorizes the run');
  if (!ownerNameOk(by)) throw new BurhanError('--by is one to four words of letters, digits and . _ \' -, with no pre-authorized in it: the run record keeps it, and every approval of the run carries it');
  refuseUnreadableRuns(project);
  const batch = readBatch(target, project, o.stories, o.docs, 'autopilot start');
  const ids = batch.map((b) => b.id);
  const hours = limit(o.hours, '--hours', 1, 48, 12);
  const items = limit(o.maxItems, '--max-items', 1, Math.min(MAX_ITEMS, ids.length), ids.length);
  const failures = limit(o.maxFailures, '--max-failures', 1, 5, 2);
  const started = new Date();
  const stamp = started.toISOString().replace(/[-:T]/g, '').slice(0, 12);
  if (o.id !== undefined && !RUN_ID.test(o.id)) throw new BurhanError('--id is 3 to 40 lowercase letters, digits and hyphens, starting with a letter or a digit');
  const id = o.id ?? `${stamp.slice(0, 8)}-${stamp.slice(8, 12)}-${randomBytes(2).toString('hex')}`;
  const dir = runDir(project, id);
  if (existsSync(dir)) throw new BurhanError(`run ${id} already exists: choose another --id`);
  refuseLiveClash(project, ids, started);
  const inside = run('git', ['rev-parse', '--is-inside-work-tree'], project);
  if (inside.missing) throw new BurhanError('git is not installed: a run works on its own branch');
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') throw new BurhanError('the project is not a git repository: a run works on its own branch autopilot/<run id>');
  const base = currentBranch(run, project);
  if (base === null) throw new BurhanError('git is on a detached head: switch to the branch the run starts from');
  if (base.startsWith('autopilot/')) throw new BurhanError(`git is on ${base}, the branch of a run: switch to the branch this run starts from`);
  const head = run('git', ['rev-parse', 'HEAD'], project);
  if (head.status !== 0 || !/^[0-9a-f]{40,64}$/.test(head.stdout.trim())) throw new BurhanError('the repository has no commit yet: commit once, so the run has a base');
  const branch = `autopilot/${id}`;
  if (run('git', ['check-ref-format', '--branch', branch], project).status !== 0) throw new BurhanError(`${branch} is not a branch name git accepts`);
  if (run('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], project).status === 0) throw new BurhanError(`the branch ${branch} already exists`);
  const record: Run = {
    version: 1, id, by, started: started.toISOString(), deadline: new Date(started.getTime() + hours * 3600000).toISOString(), branch,
    base: { branch: base, sha: head.stdout.trim() }, limits: { items, failures, hours }, failures: 0,
    stories: ids.map((x) => ({ id: x, state: 'pending' as const, reason: '', commit: '', at: '' })), pushed: '', pr: '',
  };
  assertInside(project, join(dir, RUN_FILE));
  mkdirSync(dir, { recursive: true });
  writeFileAtomic(join(dir, RUN_FILE), `${JSON.stringify(record, null, 2)}\n`);
  const made = run('git', ['checkout', '-b', branch], project);
  if (made.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new BurhanError(`git could not create the branch ${branch}: ${scrub(made.stderr.trim())}; nothing was recorded`);
  }
  for (const l of warningLines(batch)) io.stdout(`${l}\n`);
  io.stdout(`autopilot start: run ${id} authorized by ${by}\n`);
  io.stdout(`  record: ${AUTOPILOT_DIR}/${id}/${RUN_FILE} (private to this machine, git-ignored)\n`);
  io.stdout(`  branch: ${branch}, created from ${base} at ${record.base.sha.slice(0, 12)} and checked out\n`);
  io.stdout(`  stories, one at a time in this order:\n${ids.map((x, i) => `    ${i + 1}. ${x}`).join('\n')}\n`);
  io.stdout(`  limits: ${items} item${items === 1 ? '' : 's'} · ${failures} failure${failures === 1 ? '' : 's'} in a row · ${hours} hour${hours === 1 ? '' : 's'} (deadline ${record.deadline}) · tokens are not measured\n`);
  io.stdout(`  from now the agent approves only with --under autopilot:${id}; \`burhan autopilot stop ${id}\` stops the run at once, and so does creating ${AUTOPILOT_DIR}/${id}/${STOP_FILE}\n`);
  io.stdout('the commands this run uses (allow them in the agent\'s permission settings if you want it unattended):\n');
  io.stdout(`  git add <the files of one story>, then git commit, on ${branch} only\n`);
  io.stdout(`  burhan autopilot push ${id}   (pushes ${branch}, never forced)\n`);
  io.stdout(`  burhan autopilot pr ${id}     (opens one draft pull request with gh)\n`);
  io.stdout('what the kit cannot refuse: it refuses only its own commands. A plain `git push origin main`, `git merge`, `git tag`, `gh pr merge` or `npm publish` typed by the agent is not a burhan command: a turn-end report names it, nothing stops it. Your own wall is the agent\'s permission rules, or a git pre-push hook that refuses every branch but this one.\n');
  io.stdout('the kit cannot check that the agent applies only the recommended decision: it refuses accepted and a Critical left to a discovery, and the rest is the owner\'s review of the run report.\n');
  return 0;
}

/** `burhan autopilot status [<run id>]`: without an id, one line per run; with one, the run in full: standing, limits, stories, the approvals made under the authorization and the choices the agent made. Read-only. */
export function autopilotStatus(target: string, id: string | undefined, io: Io): number {
  const project = realTarget(target);
  const now = new Date();
  if (id === undefined) {
    const runs = allRuns(project);
    const broken = unreadableRuns(project);
    if (runs.length === 0 && broken.length === 0) { io.stdout('autopilot status: no run in this project\n'); return 0; }
    for (const { run, stopped } of runs) {
      const s = standing(run, now, stopped);
      io.stdout(`${run.id} — ${s.live ? `live, on ${s.current}` : s.why} — authorized by ${run.by} — ${counts(run)}\n`);
    }
    for (const n of broken) io.stdout(`${n} — unreadable run record: nothing is authorized by it (burhan autopilot stop ${n} writes the stop mark)\n`);
    return 0;
  }
  if (unreadableRun(project, id)) {
    io.stdout(`autopilot status: ${unreadableText(id)}\n`);
    return 0;
  }
  const { run, stopped } = need(project, id);
  const s = standing(run, now, stopped);
  io.stdout(`autopilot status: run ${run.id} — ${s.live ? `live, on ${s.current}` : s.why}\n`);
  io.stdout(`  authorized by ${run.by} · started ${run.started} · deadline ${run.deadline}\n`);
  io.stdout(`  branch ${run.branch} (base ${run.base.branch} at ${run.base.sha.slice(0, 12)}) · pushed ${run.pushed === '' ? 'no' : run.pushed} · pull request ${run.pr === '' ? 'not opened' : run.pr}\n`);
  io.stdout(`  limits: ${run.limits.items} items · ${run.limits.failures} failures in a row (now ${run.failures}) · ${run.limits.hours} hours · tokens are not measured\n`);
  io.stdout(`  stories: ${counts(run)}\n`);
  run.stories.forEach((x, i) => io.stdout(`    ${i + 1}. ${x.id} — ${x.state === 'done' ? `done (${x.commit})` : x.state === 'parked' ? `parked: ${x.reason}` : s.live && s.current === x.id ? 'current' : 'waiting'}\n`));
  io.stdout(`  ${CI_NOT_MEASURED}\n`);
  const approvals = readLog(project, run.id, 'approvals');
  io.stdout(`  approvals made under the authorization (${approvals.length}); your own approvals carry your name in the item files and are not in this list:\n`);
  for (const a of approvals) io.stdout(`    ${String(a.at)} · ${String(a.item)} · ${String(a.gate)}\n`);
  const decided = readLog(project, run.id, 'decided');
  io.stdout(`  decided by the agent, autopilot-decided (${decided.length}):\n`);
  for (const d of decided) io.stdout(`    ${String(d.item)} · ${String(d.ac)} — ${String(d.question)} → ${String(d.chosen)}\n`);
  return 0;
}

/** `burhan autopilot stop <run id> [--reason <text>]`: the kill switch. It creates the file STOP in the run's folder; from then on `--under` is refused. Anyone may run it. */
export function autopilotStop(target: string, id: string | undefined, o: { reason?: string }, io: Io): number {
  const project = realTarget(target);
  // a record that does not read is ended by the stop mark alone: it is the one command that acts on it
  const broken = id !== undefined && unreadableRun(project, id);
  if (!broken) need(project, id);
  const file = join(runDir(project, id!), STOP_FILE);
  const recorded = !broken && readRun(project, id!)?.run.stoppedAt !== undefined;
  if (broken ? existsSync(file) : recorded) { io.stdout(`autopilot stop: run ${id} is already stopped\n`); return 0; }
  if (!existsSync(file)) {
    const why = o.reason === undefined ? '' : ` — ${oneLine(o.reason, '--reason')}`;
    assertInside(project, file);
    putFile(file, `stopped ${new Date().toISOString()}${why}\n`);
  }
  if (broken) {
    io.stdout(`autopilot stop: run ${id} is stopped; the unreadable run record (${RUN_FILE} does not read as a run) authorizes nothing. Its final report cannot be written until the record is repaired or its folder is removed by hand\n`);
    return 0;
  }
  update(project, id!, (r) => { if (r.stoppedAt === undefined) r.stoppedAt = new Date().toISOString(); });
  io.stdout(`autopilot stop: run ${id} is stopped; --under is refused from now on, and the stop is recorded in the run record too: it stays if the STOP file is deleted. To go on, the owner starts a new run. Write the final report: burhan autopilot report ${id}\n`);
  return 0;
}

/** The live run and the story it is on: what `done`, `park` and `decided` need. */
function liveOn(project: string, id: string | undefined, slug: string | undefined, command: string, docs: string | undefined, target: string): { run: Run; story: string; dir: string } {
  const { run, stopped } = need(project, id);
  const st = standing(run, new Date(), stopped);
  if (!st.live) throw new BurhanError(`run ${run.id} is not live: ${st.why}`);
  const { slug: story, dir } = itemFolder(docsLocation(target, docs).abs, slug, command);
  if (!run.stories.some((x) => x.id === story)) throw new BurhanError(`story ${story} is not in run ${run.id}`);
  if (st.current !== story) throw new BurhanError(`run ${run.id} is on ${st.current}: one story at a time, in the listed order`);
  return { run, story, dir };
}

const nextLine = (run: Run): string => {
  const st = standing(run, new Date(), false);
  return st.live ? `next story: ${st.current}` : `the run ends here (${st.why}): write the final report with burhan autopilot report ${run.id}, then push and open the pull request`;
};

/** `burhan autopilot done <run id> <story> --commit <sha>`: the story is finished. It needs the item QC PASS (or Done (no QC) on its route): the same state the index shows, so nothing under the authorization skips a gate. */
export function autopilotDone(target: string, id: string | undefined, slug: string | undefined, o: { commit?: string; docs?: string }, io: Io, runner: Runner = realRunner): number {
  const project = realTarget(target);
  const { run, story, dir } = liveOn(project, id, slug, 'autopilot done', o.docs, target);
  const commit = (o.commit ?? '').trim();
  if (!SHA.test(commit)) throw new BurhanError('--commit is the commit that holds the story: 7 to 40 hex characters');
  const state = readItem(dir, story, project).state;
  if (state !== 'QC PASS' && state !== 'Done (no QC)') throw new BurhanError(`story ${story} is "${state}": it is done only when it is QC PASS (the QC accepted) or Done (no QC)`);
  const after = update(project, run.id, (r) => {
    const s = r.stories.find((x) => x.id === story)!;
    if (s.state !== 'pending' || standing(r, new Date(), false).live === false || r.stories.find((x) => x.state === 'pending')!.id !== story) throw new BurhanError(`run ${run.id} changed while this command ran: story ${story} is no longer the one it is on; nothing was written`);
    // the commit must exist and be on the run's branch; checked with the runner, no shell, before anything is written
    if (runner('git', ['cat-file', '-e', `${commit}^{commit}`], project).status !== 0) throw new BurhanError(`commit ${commit} is not in this repository`);
    // the commit must be one the run made: not the base the run started from, and a descendant of it (a commit from before the run is no descendant)
    const full = runner('git', ['rev-parse', '--verify', '-q', `${commit}^{commit}`], project).stdout.trim();
    if (full === run.base.sha) throw new BurhanError(`commit ${commit} is the run's base commit: a story is done by a commit the run made on its branch`);
    if (runner('git', ['merge-base', '--is-ancestor', run.base.sha, full], project).status !== 0) throw new BurhanError(`commit ${commit} does not come after the run's base ${run.base.sha.slice(0, 12)}: a story is done by a commit the run made`);
    if (runner('git', ['merge-base', '--is-ancestor', commit, run.branch], project).status !== 0) throw new BurhanError(`commit ${commit} is not on ${run.branch}`);
    s.state = 'done'; s.commit = commit; s.at = new Date().toISOString(); s.reason = '';
    r.failures = 0;
  });
  io.stdout(`autopilot done: ${story} is done in run ${run.id} (${commit}); ${counts(after)}\n  ${nextLine(after)}\n`);
  return 0;
}

/** The plan Paused when it was Draft, Approved or In progress (what `state close --outcome Paused` reads); a story with no plan, or a plan that is over, is left as it is. Returns what happened, for the output. */
function pausePlan(project: string, dir: string, story: string): string {
  const file = planPath(dir, story);
  const plan = readForWrite(file);
  if (plan === null) return 'it has no plan: nothing to pause';
  const was = overallStatus(plan);
  if (was !== 'Draft' && was !== 'Approved' && was !== 'In progress') return `its plan is ${was ?? 'without a status'}: left as it is`;
  const paused = setFieldLine(plan, 'Overall status', 'Paused');
  if (paused === null) return 'its plan has no Overall status line that is read: left as it is';
  assertInside(project, file);
  putFile(file, paused);
  return `its plan was ${was} and is now Paused`;
}

/** Does the text of a "Depends on" field name the story: its full id, its three-digit number or its plain slug, as a whole word? */
function names(text: string, story: string): boolean {
  const p = parseId(story);
  return [story, ...(p.number === null ? [] : [p.number]), p.slug].some((n) => new RegExp(`(^|[^A-Za-z0-9._-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9._-])`).test(text));
}

/** `burhan autopilot park <run id> <story> --reason <text>`: a problem stops this story and only this story. Its plan is set to Paused, the run goes on with the next story, a story that depends on it is parked too, and the run counts one failure in a row. */
export function autopilotPark(target: string, id: string | undefined, slug: string | undefined, o: { reason?: string; docs?: string }, io: Io): number {
  const project = realTarget(target);
  const { run, story, dir } = liveOn(project, id, slug, 'autopilot park', o.docs, target);
  const reason = oneLine(o.reason, '--reason');
  if (words(reason) < 3) throw new BurhanError('--reason needs the reason the story is parked, in a sentence (at least 3 words)');
  const docs = docsLocation(target, o.docs).abs;
  // Read every plan this command may write before the first write: a plan that is not valid UTF-8 refuses here, with every file as it was.
  readForWrite(planPath(dir, story));
  {
    const queue = [story];
    const seen = new Set<string>([story]);
    for (let i = 0; i < queue.length; i++) {
      for (const x of run.stories) {
        if (x.state !== 'pending' || seen.has(x.id)) continue;
        let depends = '—';
        try { depends = readItem(join(docs, x.id), x.id, project).dependsOn; } catch { /* no readable story: it depends on nothing */ }
        if (!names(depends, queue[i]!)) continue;
        readForWrite(planPath(join(docs, x.id), x.id));
        seen.add(x.id); queue.push(x.id);
      }
    }
  }
  const notes = [`${story}: ${pausePlan(project, dir, story)}`];
  const also: string[] = [];
  const now = new Date().toISOString();
  const after = update(project, run.id, (r) => {
    const s = r.stories.find((x) => x.id === story)!;
    if (s.state !== 'pending' || r.stories.find((x) => x.state === 'pending')!.id !== story) throw new BurhanError(`run ${run.id} changed while this command ran: story ${story} is no longer the one it is on; nothing was written`);
    s.state = 'parked'; s.reason = reason; s.at = now;
    r.failures += 1;
    const queue = [story];
    for (let i = 0; i < queue.length; i++) {
      for (const x of r.stories) {
        if (x.state !== 'pending') continue;
        let depends = '—';
        try { depends = readItem(join(docs, x.id), x.id, project).dependsOn; } catch { /* no readable story: it depends on nothing */ }
        if (!names(depends, queue[i]!)) continue;
        x.state = 'parked'; x.reason = `depends on ${queue[i]}, which is parked`; x.at = now;
        queue.push(x.id); also.push(x.id);
      }
    }
  });
  for (const x of also) notes.push(`${x}: ${pausePlan(project, join(docs, x), x)}`);
  io.stdout(`autopilot park: ${story} is parked in run ${run.id}: ${reason}\n`);
  for (const n of notes) io.stdout(`  ${n}\n`);
  if (also.length > 0) io.stdout(`  parked with it, because they depend on it: ${also.join(', ')}\n`);
  io.stdout(`  commit what is on the branch as "parked: ${story}", then: burhan state close ${story} --outcome Paused --commit <that commit> --folder <its folder>\n`);
  io.stdout(`  ${counts(after)}; ${after.failures} failure${after.failures === 1 ? '' : 's'} in a row; ${nextLine(after)}\n`);
  return 0;
}

/** `burhan autopilot decided <run id> --story <story> --question <q> --options "a | b" --chosen <one of them> --why <the recommendation> [--ac <AC ids>]`: a real choice the agent could not settle and made with its recommendation, recorded as autopilot-decided. */
export function autopilotDecided(target: string, id: string | undefined, o: { story?: string; question?: string; options?: string; chosen?: string; why?: string; ac?: string; docs?: string }, io: Io): number {
  const project = realTarget(target);
  const { run, stopped } = need(project, id);
  const st = standing(run, new Date(), stopped);
  if (!st.live) throw new BurhanError(`run ${run.id} is not live: ${st.why}`);
  const { slug: story } = itemFolder(docsLocation(target, o.docs).abs, o.story, 'autopilot decided');
  if (!run.stories.some((x) => x.id === story)) throw new BurhanError(`story ${story} is not in run ${run.id}`);
  const question = oneLine(o.question, '--question');
  const options = oneLine(o.options, '--options').split(' | ').map((x) => x.trim()).filter((x) => x !== '');
  const chosen = oneLine(o.chosen, '--chosen');
  const why = oneLine(o.why, '--why');
  const ac = o.ac === undefined ? '—' : oneLine(o.ac, '--ac');
  if (question === '') throw new BurhanError('--question is needed: the question the agent could not settle');
  if (options.length < 2) throw new BurhanError('--options are the options, at least two, separated by " | "');
  if (!options.includes(chosen)) throw new BurhanError('--chosen is one of the options, written exactly as in --options');
  if (words(why) < 3) throw new BurhanError('--why is the recommendation, in a sentence (at least 3 words)');
  assertInside(project, join(runDir(project, run.id), 'decided.jsonl'));
  appendLog(project, run.id, 'decided', { at: new Date().toISOString(), item: story, ac: ac === '' ? '—' : ac, question, options, chosen, why });
  io.stdout(`autopilot decided: recorded for ${story} (${ac === '' ? '—' : ac}): "${chosen}". This is the agent's recommendation applied, not the owner's decision: the final report lists it.\n`);
  return 0;
}

/** The final report of a run as text, and the line the owner reads first. */
function reportOf(project: string, docs: string, run: Run, stopped: boolean): { text: string; first: string } {
  const now = new Date();
  const st = standing(run, now, stopped);
  const approvals = readLog(project, run.id, 'approvals');
  const decided = readLog(project, run.id, 'decided');
  const waiting: string[] = [];
  for (const s of run.stories) {
    let found: ReturnType<typeof readItemFindings>;
    try { found = readItemFindings(join(docs, s.id), s.id); } catch { continue; }
    for (const f of found.findings) {
      if (f.decision === '') waiting.push(`${s.id} · #${f.id} ${f.severity} · ${f.where} · ${cell(f.text)} · no decision yet`);
      else if (f.decision === 'discovery' && f.by.startsWith(STAMP_PREFIX)) waiting.push(`${s.id} · #${f.id} ${f.severity} · ${f.where} · ${cell(f.text)} · left to a discovery by the run (${cell(f.pointer)})`);
    }
  }
  const parked = run.stories.filter((s) => s.state === 'parked').length;
  const first = parked === 0 && decided.length === 0 && waiting.length === 0
    ? 'Read first: nothing is parked, nothing was decided for you and no finding waits; read the pull request.'
    : `Read first: ${parked} parked ${parked === 1 ? 'story' : 'stories'}, ${decided.length} ${decided.length === 1 ? 'choice' : 'choices'} made for you, ${waiting.length} ${waiting.length === 1 ? 'finding' : 'findings'} waiting for you.`;
  const lines = [
    `# Autopilot run ${run.id} — final report`, '', `> ${first}`, '',
    `- **Authorized by:** ${run.by} · started ${run.started} · deadline ${run.deadline}`,
    `- **Branch:** ${run.branch} (base ${run.base.branch} at ${run.base.sha.slice(0, 12)})`,
    `- **How it ended:** ${st.live ? `not ended yet: ${st.current} is next` : st.why}`,
    `- **Pushed:** ${run.pushed === '' ? 'no' : run.pushed} · **Pull request:** ${run.pr === '' ? 'not opened' : run.pr}`,
    `- **Limits:** ${run.limits.items} items · ${run.limits.failures} failures in a row (now ${run.failures}) · ${run.limits.hours} hours · tokens are not measured`, '',
    '## Stories', '', '| Story | State | Reason | Commit |', '|---|---|---|---|',
    ...run.stories.map((s) => `| ${cell(s.id)} | ${s.state === 'pending' ? 'not reached' : s.state} | ${cell(s.reason)} | ${cell(s.commit)} |`), '',
    '## Decided by the agent (autopilot-decided)', '',
    ...(decided.length === 0 ? ['None.'] : decided.map((d, i) => `${i + 1}. ${String(d.item)} · ${String(d.ac)} — ${cell(String(d.question))} Options: ${(Array.isArray(d.options) ? d.options : []).map(String).join(' | ')}. Chose: ${cell(String(d.chosen))}. Why: ${cell(String(d.why))}`)), '',
    '## Findings waiting for you', '', ...(waiting.length === 0 ? ['None.'] : waiting.map((w) => `- ${w}`)), '',
    '## Approvals made under the authorization', '', ...(approvals.length === 0 ? ['None.'] : approvals.map((a) => `- ${String(a.at)} · ${String(a.item)} · ${String(a.gate)}`)), '',
    '## Not measured', '',
    `- ${CI_NOT_MEASURED}`,
    '- Tokens spent: the kit does not count them.',
    '- Any platform other than the one the agent ran on, and any manual check nobody ran.', '',
  ];
  return { text: lines.join('\n'), first };
}

/** `burhan autopilot report <run id>`: writes the final report of the run to `report.md` in its folder (again, when the run changed) and prints the line to read first. It works whatever the standing of the run. */
export function autopilotReport(target: string, id: string | undefined, o: { docs?: string }, io: Io): number {
  const project = realTarget(target);
  const { run, stopped } = need(project, id);
  const { text, first } = reportOf(project, docsLocation(target, o.docs).abs, run, stopped);
  const file = join(runDir(project, run.id), 'report.md');
  assertInside(project, file);
  putFile(file, text);
  io.stdout(`autopilot report: written to ${AUTOPILOT_DIR}/${run.id}/report.md on ${today()}\n  ${first}\n`);
  return 0;
}

/** The run, once the work may ship: the kill switch and the deadline refuse; the end of the run (finished, a limit) does not. The branch must be the run's own. */
function shippable(project: string, id: string | undefined, run: Runner): { run: Run } {
  const found = need(project, id);
  const why = shipRefusal(found.run, new Date(), found.stopped);
  if (why !== null) throw new BurhanError(`run ${found.run.id} may not ship: ${why}`);
  const branch = currentBranch(run, project);
  if (branch !== found.run.branch) throw new BurhanError(`git is on ${branch ?? 'no branch'}, not ${found.run.branch}: a run ships its own branch only`);
  return { run: found.run };
}

/** What must be true before the work ships (owner decision of 2026-11-24, review finding 17): at least one story of the run is done (QC PASS), the branch has a commit after its base and, for the push, the working tree holds no uncommitted change (a run ships commits only). The pull request needs the first two: it ships nothing from the tree. Every check reads git through the runner and refuses before anything is pushed or opened. */
function somethingToShip(project: string, r: Run, run: Runner, tree: boolean): void {
  if (!r.stories.some((x) => x.state === 'done')) throw new BurhanError(`no story of run ${r.id} is done (QC PASS): there is nothing to ship`);
  const head = run('git', ['rev-parse', 'HEAD'], project);
  if (head.status !== 0) throw new BurhanError(`git could not read ${r.branch}: ${scrub((head.stderr || head.stdout).trim())}`);
  if (head.stdout.trim() === r.base.sha) throw new BurhanError(`${r.branch} has no commit after its base ${r.base.sha.slice(0, 12)}: there is nothing new to push`);
  if (!tree) return;
  const status = run('git', ['status', '--porcelain'], project);
  if (status.status !== 0) throw new BurhanError(`git could not read the working tree: ${scrub((status.stderr || status.stdout).trim())}`);
  const changed = status.stdout.split('\n').filter((l) => l.trim() !== '').map((l) => l.slice(3));
  if (changed.length > 0) throw new BurhanError(`the working tree has ${changed.length} uncommitted change${changed.length === 1 ? '' : 's'} (${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ', …' : ''}): commit the story's files, or put the others aside, before pushing`);
}

/** `burhan autopilot push <run id>`: pushes the run's own branch to origin and nothing else, never forced: the one push a run makes through the kit. A push of any other ref is not a burhan command (a turn-end report names it). */
export function autopilotPush(target: string, id: string | undefined, io: Io, run: Runner = realRunner): number {
  const project = realTarget(target);
  const { run: r } = shippable(project, id, run);
  somethingToShip(project, r, run, true);
  // the refspec names the branch in full, so no tag of the same name is ambiguous, and --no-follow-tags keeps push.followTags from sending tags.
  // parseRun already refuses a record whose branch is not autopilot/<run id>, so the branch is a plain name.
  const pushed = run('git', ['push', '--no-follow-tags', '--set-upstream', 'origin', `refs/heads/${r.branch}:refs/heads/${r.branch}`], project);
  if (pushed.missing) throw new BurhanError('git is not installed');
  if (pushed.status !== 0) throw new BurhanError(`git push of ${r.branch} failed: ${scrub((pushed.stderr || pushed.stdout).trim())}; nothing was recorded`);
  update(project, r.id, (x) => { x.pushed = new Date().toISOString(); });
  io.stdout(`autopilot push: ${r.branch} is pushed to origin (never forced); next: burhan autopilot pr ${r.id}\n`);
  return 0;
}

/** The description of the pull request: the run's report, then each finished story as `burhan pr-body` builds it, its headings put two levels down. */
function pullRequestBody(project: string, docs: string | undefined, run: Run, report: string): string {
  const parts = [report.trimEnd(), ''];
  for (const s of run.stories.filter((x) => x.state === 'done')) {
    let text = '';
    const sink: Io = { stdout: (t) => { text += t; }, stderr: () => undefined, cwd: project };
    try { prBody({ target: project, item: s.id, docs }, sink); } catch (e) { text = `(no description: ${(e as Error).message})\n`; }
    parts.push(`## Story ${s.id}`, '', text.trimEnd().replace(/^(#{1,4}) /gm, '$1## '), '');
  }
  return parts.join('\n');
}

/** One POSIX shell word for the copy-paste line: plain text as it is, anything else in single quotes (a quote inside is written '\''). parseRun checks only that base.branch and base.sha are text, so a hand edit can put any character there. */
const shellWord = (v: string): string => (/^[A-Za-z0-9_./:=@%+-]+$/.test(v) ? v : `'${v.replace(/'/g, "'\\''")}'`);

/** `burhan autopilot pr <run id>`: opens ONE draft pull request for the run with gh: its body is the final report and each finished story's `burhan pr-body`. It needs the branch pushed. Without gh it says the pull request was not opened and leaves the exact command; it never merges. */
export function autopilotPr(target: string, id: string | undefined, o: { docs?: string }, io: Io, run: Runner = realRunner): number {
  const project = realTarget(target);
  const { run: r } = shippable(project, id, run);
  if (r.pushed === '') throw new BurhanError(`the branch is not pushed: burhan autopilot push ${r.id} first`);
  somethingToShip(project, r, run, false);
  if (r.pr !== '') { io.stdout(`autopilot pr: the pull request is already open: ${r.pr}\n`); return 0; }
  const docs = docsLocation(target, o.docs).abs;
  const report = reportOf(project, docs, r, false).text;
  const dir = runDir(project, r.id);
  assertInside(project, join(dir, 'report.md'));
  putFile(join(dir, 'report.md'), report);
  const file = join(dir, 'pr-body.md');
  assertInside(project, file);
  putFile(file, pullRequestBody(project, o.docs, r, report));
  const done = r.stories.filter((x) => x.state === 'done').length;
  const parked = r.stories.filter((x) => x.state === 'parked').length;
  const title = `autopilot ${r.id}: ${done} of ${r.stories.length} stories done${parked > 0 ? `, ${parked} parked` : ''}`;
  const args = ['pr', 'create', '--draft', '--base', r.base.branch, '--head', r.branch, '--title', title, '--body-file', file];
  const made = run('gh', args, project);
  if (made.missing) {
    io.stdout(`autopilot pr: gh is not installed, so the pull request was NOT opened. The branch is pushed; open the draft yourself:\n  gh pr create --draft --base ${shellWord(r.base.branch)} --head ${shellWord(r.branch)} --title ${shellWord(title)} --body-file ${shellWord(file)}\n`);
    return 0;
  }
  if (made.status !== 0) throw new BurhanError(`gh pr create failed: ${scrub((made.stderr || made.stdout).trim())}; the pull request was NOT opened (the body is in ${file})`);
  const url = made.stdout.split('\n').map((l) => l.trim()).filter((l) => /^https?:\/\/\S+$/.test(l)).pop() ?? '';
  update(project, r.id, (x) => { x.pr = url === '' ? 'opened (gh printed no link)' : url; });
  io.stdout(`autopilot pr: the draft pull request is open${url === '' ? '' : `: ${url}`}. It is never merged by the run: you decide.\n`);
  return 0;
}
