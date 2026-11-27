import type { Io } from '../main.js';
import { storyIsApproved } from '../hooks/core/item-contract.mjs';
import { shipRefusal, standing, type Run } from '../hooks/core/autopilot-run.mjs';
import { currentBranch, realRunner, type Runner } from './autopilot-git.js';
import { NOT_OPEN } from './autopilot-plan.js';
import { need } from './autopilot.js';
import { realTarget } from './fs-safe.js';
import { itemFolder, overallStatus, qcAccepted, qcVerdict, units } from './item-files.js';
import { latestQcFile, read, readItem } from './items.js';
import { readItemStage } from './stage-read.js';
import { docsLocation } from './status.js';

/** What git says about the run's branch. Every command here only reads: `--no-optional-locks` keeps `status` from refreshing the index, and none talks to a remote (the remote copy is the remote-tracking ref this clone last saw). */
interface GitFacts { branch: string | null; head: string; changed: number; after: number; since: string; remote: 'none' | 'known'; unpushed: number }

function readGit(project: string, r: Run, run: Runner): GitFacts | null {
  const head = run('git', ['rev-parse', 'HEAD'], project);
  if (head.missing || head.status !== 0) return null;
  const sha = head.stdout.trim();
  const status = run('git', ['--no-optional-locks', 'status', '--porcelain'], project);
  const changed = status.status === 0 ? status.stdout.split('\n').filter((l) => l.trim() !== '').length : 0;
  const lastDone = [...r.stories].reverse().find((s) => s.state === 'done');
  const lastFull = lastDone === undefined ? '' : run('git', ['rev-parse', '--verify', '-q', `${lastDone.commit}^{commit}`], project).stdout.trim();
  const known = /^[0-9a-f]{40,64}$/.test(lastFull);
  const since = known ? lastFull : r.base.sha;
  const counted = run('git', ['rev-list', '--count', '--end-of-options', `${since}..${sha}`], project);
  const remote = run('git', ['rev-parse', '--verify', '-q', `refs/remotes/origin/${r.branch}`], project);
  const remoteSha = remote.status === 0 ? remote.stdout.trim() : '';
  const ahead = remoteSha === '' || remoteSha === sha ? null : run('git', ['rev-list', '--count', '--end-of-options', `${remoteSha}..${sha}`], project);
  return {
    branch: currentBranch(run, project), head: sha, changed, since: known ? `the last done story's commit ${lastFull.slice(0, 7)}` : `the base ${r.base.sha.slice(0, 7)}`,
    after: counted.status === 0 ? Number(counted.stdout.trim()) || 0 : 0,
    remote: remoteSha === '' ? 'none' : 'known', unpushed: ahead !== null && ahead.status === 0 ? Number(ahead.stdout.trim()) || 0 : 0,
  };
}

/** Record text on one line: control characters and line breaks become one space and the text is cut at 200 characters, so a hand-edited record cannot forge a line of this output. */
const plain = (text: string): string => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, 200);

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Where one story stands, read from its own files: the line to print, whether it reads as QC PASS (finished, waiting to be committed and marked done) and the step `burhan guide` gives for it. */
function whereIs(target: string, project: string, docs: string | undefined, run: Run, story: string): { line: string; ready: boolean; next: string } {
  try {
    const { dir } = itemFolder(docsLocation(target, docs).abs, story, 'autopilot resume');
    const s = readItemStage(target, story, docs, 'autopilot resume');
    const item = readItem(dir, story, project);
    const all = s.plan === null ? [] : units(s.plan);
    const qc = read(latestQcFile(dir, story));
    const verdict = qcVerdict(qc);
    const gates = s.findings === null ? [] : [s.findings.review, s.findings.qc];
    // As `finding list` counts: a finding without a decision or a malformed row; a scope with no table yet is not a finding.
    const open = gates.reduce((n, g) => n + g.undecided.length + g.problems.length, 0);
    const noTable = gates.reduce((n, g) => n + g.missing.length, 0);
    const parts = [
      s.story === null ? 'no story file' : storyIsApproved(s.story) ? 'story approved' : 'story not approved',
      s.plan === null ? 'no plan' : `plan ${overallStatus(s.plan) ?? 'without a status'}`,
      `sub-units ${all.filter((u) => u.rung === 4).length} of ${all.length} reviewed`,
      `QC ${verdict === null ? 'none yet' : verdict === 'FAIL' ? 'FAIL' : qcAccepted(qc) ? 'PASS, accepted' : 'PASS, not accepted yet'}`,
      `${plural(open, 'finding')} without a decision`,
      `stage "${s.st.stage}"`,
      ...(noTable > 0 ? ['no findings table yet'] : []),
    ];
    const under = s.st.next.includes('--by <owner name>') ? ` (under this run the agent writes --under autopilot:${run.id} where this says --by <owner name>)` : '';
    return { line: `${story} stands at: ${parts.join(' · ')}`, ready: item.state === 'QC PASS' || item.state === 'Done (no QC)', next: `${s.st.next}${under}` };
  } catch (e) {
    return { line: `${story}: its files cannot be read (${(e as Error).message})`, ready: false, next: `burhan item check ${story}` };
  }
}

/** The one next step of a live run. What is approved is read from the item files and what is committed or pushed from git, so nothing finished is sent back to be redone. */
function nextStep(r: Run, current: string, w: { ready: boolean; next: string }, g: GitFacts | null): string {
  if (g === null) return `git cannot be read here; ${w.next}`;
  if (g.branch !== r.branch) return `git is on ${g.branch ?? 'no branch'}, not ${r.branch}: git checkout ${r.branch}, then burhan autopilot resume ${r.id} again (a run works on its own branch only)`;
  if (w.ready) {
    if (g.changed > 0) return `${current} is QC PASS and its files are not committed: commit the story's files by name (after the fast check), then burhan autopilot done ${r.id} ${current} --commit <that commit>`;
    if (g.after > 0) return `${current} is QC PASS and committed: burhan autopilot done ${r.id} ${current} --commit ${g.head.slice(0, 12)}`;
    return `${current} is QC PASS but the branch has no commit after ${g.since}: do not redo it; ask the owner where its commit is`;
  }
  const unpushed = r.stories.some((s) => s.state === 'done') && (g.remote === 'none' || g.unpushed > 0);
  if (unpushed && g.changed === 0 && g.after === 0) return `push the finished work: burhan autopilot push ${r.id} (a push that fails leaves the story done: say so, go on, and push again after the next story)`;
  return w.next;
}

const timeLeft = (r: Run, now: Date): string => {
  const ms = Date.parse(r.deadline) - now.getTime();
  return ms <= 0 ? 'none (the deadline passed)' : `${Math.floor(ms / 3600000)} h ${Math.floor((ms % 3600000) / 60000)} min`;
};

/** The owner's name for a shell line: plain when it is one word of safe characters, else in double quotes (the name of a record has no `"`, `$` or backtick). */
const nameArg = (by: string): string => (/^[A-Za-z0-9._-]+$/.test(by) ? by : `"${by}"`);

/** `burhan autopilot resume <run id> [--docs <path>]`: after an interruption, what is done, parked and pending, where the current story stands (read from its item files and from git) and the one next step.
 *  Read-only: it writes nothing, runs only git commands that read, revives nothing (no deadline extended, no stop lifted, no story added) and starts nothing. For a run that cannot go on it prints the owner's `start` command for the stories not reached. */
export function autopilotResume(target: string, id: string | undefined, o: { docs?: string }, io: Io, run: Runner = realRunner): number {
  const project = realTarget(target);
  const { run: r, stopped } = need(project, id);
  const now = new Date();
  const st = standing(r, now, stopped);
  const finished = r.stories.filter((s) => s.state !== 'pending').length;
  io.stdout(`autopilot resume: run ${r.id} — ${st.live ? `live, on ${plain(st.current)}` : plain(st.why)}\n`);
  io.stdout(`  read-only: nothing was written${st.live ? '' : ' and nothing was revived: resume never extends a deadline, lifts a stop or adds a story'}\n`);
  io.stdout(`  authorized by ${plain(r.by)} · started ${plain(r.started)} · deadline ${plain(r.deadline)}\n`);
  io.stdout(`  limits: time left ${timeLeft(r, now)} · stories finished ${finished} of ${r.limits.items} · failures in a row ${r.failures} (the run stops at ${r.limits.failures}) · tokens are not measured\n`);
  io.stdout(`  branch ${plain(r.branch)} (base ${plain(r.base.branch)} at ${plain(r.base.sha).slice(0, 12)}) · pushed ${r.pushed === '' ? 'never' : plain(r.pushed)} · pull request ${r.pr === '' ? 'not opened' : plain(r.pr)}\n`);
  io.stdout('  stories:\n');
  r.stories.forEach((s, i) => io.stdout(`    ${i + 1}. ${plain(s.id)} — ${s.state === 'done' ? `done (${plain(s.commit)})` : s.state === 'parked' ? `parked: ${plain(s.reason)}` : st.live && st.current === s.id ? 'current' : st.live ? 'waiting' : 'not reached'}\n`));
  const g = readGit(project, r, run);
  const remote = g === null ? '' : g.remote === 'none' ? ' · this clone has not pushed it yet' : g.unpushed === 0 ? ' · the remote copy is current' : ` · ${plural(g.unpushed, 'commit')} not on the remote yet`;
  const gitLine = g === null ? '  git: cannot be read here' : `  git: on ${g.branch ?? 'no branch'} · ${plural(g.changed, 'uncommitted change')} · ${plural(g.after, 'commit')} after ${g.since} not marked done by a story${remote}`;
  if (st.live) {
    const w = whereIs(target, project, o.docs, r, st.current);
    io.stdout(`  ${w.line}\n${gitLine}\n  next: ${nextStep(r, st.current, w, g)}\n`);
    return 0;
  }
  io.stdout(`${gitLine}\n`);
  const refused = shipRefusal(r, now, stopped);
  io.stdout(refused === null
    ? `  may still be shipped: yes (a finished run or a reached limit may still push): burhan autopilot push ${r.id}, then burhan autopilot pr ${r.id}\n`
    : `  may still be shipped: no (${plain(refused)}): the push and the pull request are yours by hand\n`);
  const left: string[] = [];
  for (const s of r.stories.filter((x) => x.state === 'pending')) {
    let state = 'unreadable';
    try { state = readItem(itemFolder(docsLocation(target, o.docs).abs, s.id, 'autopilot resume').dir, s.id, project).state; } catch { /* the story's files are gone: it cannot start */ }
    if (NOT_OPEN.includes(state) || state === 'unreadable') io.stdout(`  ${s.id} is ${state}: a new run would not take it\n`);
    else left.push(s.id);
  }
  io.stdout(left.length === 0
    ? '  no story is left to run\n'
    : `  to run the stories not reached, you start a new run (the agent does not run it):\n    burhan autopilot start --by ${nameArg(r.by)} --stories ${left.join(',')}\n`);
  io.stdout(`  next: burhan autopilot report ${r.id} writes the final report\n`);
  return 0;
}
