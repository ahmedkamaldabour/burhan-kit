import { join, relative } from 'node:path';
import type { Io } from '../main.js';
import { checkText, crossCheck, hasContractMarker, storyIsApproved } from '../hooks/core/item-contract.mjs';
import { executableHash, qcVerdict } from '../hooks/core/item-model.mjs';
import { BurhanError } from './errors.js';
import { putFile, realTarget } from './fs-safe.js';
import { gateOf, gateOpen, gateSentence, readItemFindings } from './findings.js';
import { openMaterial, tickMatching } from './gate-tick.js';
import { problemsSentence, stepProblems } from './item-check.js';
import { placeholderReport } from './placeholders.js';
import { fenced, itemFolder, overallStatus, planPath, planRoute, readOr, routeNeeds, RUNGS, setFieldLine, units, withRung, readForWrite } from './item-files.js';
import { assertInside, oneLine, today } from './item-io.js';
import { latestQcFile } from './items.js';
import { readProjectConfig } from './config.js';
import { docsLocation } from './status.js';
import { retireIntakeFor } from './state-set.js';
import { approvalLine, logBefore, underRun, type Under } from './autopilot-under.js';
import { squashed } from '../hooks/core/autopilot-run.mjs';

// A name that starts like a model or a tool is not a person (a known limit: it cannot list every spelling, and it refuses a person called "Claude Monet").
const AGENT_NAME = /^(claude|codex|haiku|sonnet|opus|fable|gpt|chatgpt|gemini|copilot|grok|anthropic|openai|llama|deepseek|cursor|agent|ai|assistant|bot|burhan|model|me|human)(?!\p{L})/iu;
// A model or tool name that is not also a common given name, as any word of the name ("Ahmed Claude") is not a person either (the words that name a model or a tool only).
const MODEL_WORD = /(^|[^\p{L}])(claude|codex|haiku|sonnet|gpt|chatgpt|copilot|anthropic|openai|deepseek)(?!\p{L})/iu;

// What an autopilot run writes where a name stood (`pre-authorized by <owner> in run <id>`): only the commands write it, under --under; no `--by` may carry its word, in any spelling or place.
const stampWord = (text: string): boolean => squashed(text).includes('preauthorized');

/** The approval (or, with `verb`, the decision) is a person's: a name, not an agent's, a placeholder, or a separator. */
export function person(by: string | undefined, verb = 'approves'): string {
  if (by === undefined || by.trim() === '') throw new BurhanError(`--by is needed: the name of the person who ${verb}`);
  const name = oneLine(by, '--by');
  if (stampWord(name)) throw new BurhanError(`--by must be the name of the person who ${verb}: "pre-authorized …" is the stamp of an autopilot run, which the commands write under --under autopilot:<run id> and nobody types as a name`);
  if (!/\p{L}/u.test(name) || /[<>·]/.test(name) || AGENT_NAME.test(name) || MODEL_WORD.test(name)) throw new BurhanError(`--by must be the name of the person who ${verb} (not an agent, a placeholder or a separator): "${name}"`);
  return name;
}

/** Who gives an approval or a decision: a person named with `--by`, or the owner's advance authorization named with `--under autopilot:<run id>`. `name` is what the row carries where a name stood. */
export interface Actor { name: string; under: Under | null }
export function actor(target: string, item: string, o: { by?: string; under?: string; docs?: string }, verb = 'approves'): Actor {
  if (o.under === undefined) return { name: person(o.by, verb), under: null };
  const under = underRun(target, item, o);
  return { name: under.stamp, under };
}

/** The text with `line` added after the first real (not fenced) line that starts with `after`; null when there is none. */
function insertAfter(text: string, after: RegExp, line: string): string | null {
  const lines = text.split('\n');
  const inFence = fenced(lines);
  const at = lines.findIndex((l, i) => !inFence[i] && after.test(l));
  if (at === -1) return null;
  lines.splice(at + 1, 0, lines[at]!.endsWith('\r') ? `${line}\r` : line);
  return lines.join('\n');
}

/** `burhan approve story|plan|qc <slug> --by <name>`: writes the approval in the exact form the checks read, and ticks the matching gate. */
export function approve(target: string, what: string | undefined, slug: string | undefined, o: { by?: string; under?: string; docs?: string }, io: Io): number {
  if (what !== 'story' && what !== 'plan' && what !== 'qc') throw new BurhanError('approve needs story, plan or qc: approve <story|plan|qc> <slug> --by <name>');
  const project = realTarget(target);
  const { slug: s, dir } = itemFolder(docsLocation(target, o.docs).abs, slug, 'approve');
  const act = actor(target, s, o);
  const by = act.name;
  const date = today();
  const planFile = planPath(dir, s);
  const plan = readForWrite(planFile);

  if (what === 'story') {
    const path = join(dir, `${s}-story.md`);
    const story = readForWrite(path);
    if (story === null) throw new BurhanError(`item "${s}" has no story`);
    if (storyIsApproved(story)) { io.stdout('approve: the story is already approved\n'); return 0; }
    const left = placeholderReport(project, story, 'story');
    if (left !== null) throw new BurhanError(`the story has ${left}: fill it in (burhan item check ${s})`);
    const updated = setFieldLine(story, 'Status', `Approved — ${by} · ${date}`);
    if (updated === null) throw new BurhanError('the story has no **Status:** line that is read: run burhan item check');
    assertInside(project, path);
    // The run's line first: a row that stands always has its line, and a row that cannot be written leaves none (logBefore).
    const undo = act.under === null ? null : logBefore(act.under, [approvalLine(act.under, s, 'approve story')]);
    try { putFile(path, updated); } catch (e) { undo?.(); throw e; }
    if (plan !== null) { assertInside(project, planFile); putFile(planFile, tickMatching(plan, /^Story approved/i)); }
    io.stdout(`approve: story approved by ${by}\n`);
    const moved = retireIntakeFor(project, s);
    if (moved !== null) io.stdout(`  ${moved}\n`);
    return 0;
  }

  if (what === 'plan') {
    if (plan === null) throw new BurhanError(`item "${s}" has no implementation plan`);
    const current = overallStatus(plan);
    if (current === null) throw new BurhanError('the plan has no **Overall status:** line: run burhan item check');
    if (current !== 'Draft') { io.stdout(`approve: the plan is already ${current}\n`); return 0; }
    const story = readOr(join(dir, `${s}-story.md`));
    // A route that is not exact needs everything (routeNeeds), so a broken Route line cannot skip the story.
    if (routeNeeds(planRoute(plan)).story && (story === null || !storyIsApproved(story))) throw new BurhanError('the story is not approved yet: burhan approve story first');
    const open = openMaterial(story ?? '');
    if (open.length > 0) throw new BurhanError(`a material question has no answer: ${open.join(', ')}`);
    // The plan is approved together with its build spec: a plan made with the contract needs the spec, and both must pass the checks.
    // Required for a plan made with the contract, and for any plan when the project has switched the contract on (a plan without the marker is no way round it).
    if (hasContractMarker(plan) || readProjectConfig(project).values.WF_ITEM_CONTRACT === 'on') {
      const spec = readOr(join(dir, `${s}-build-spec.md`));
      if (spec === null) throw new BurhanError(`the build spec ${s}-build-spec.md is missing: a plan is approved together with it (burhan item check ${s})`);
      const left = [placeholderReport(project, plan, 'plan'), placeholderReport(project, spec, 'build-spec')].filter((x): x is string => x !== null);
      if (left.length > 0) throw new BurhanError(`the plan and its build spec still have placeholders: ${left.join('; ')} (burhan item check ${s})`);
      const faults = [...checkText('plan', plan), ...checkText('build-spec', spec), ...crossCheck({ story, plan, spec })];
      if (faults.length > 0) throw new BurhanError(`the plan and its build spec break the checks: ${faults.map((f) => f.code).join(', ')} (burhan item check ${s})`);
    }
    // The rest of the folder, read as every step reads it: a story or a checklist that does not agree with what was done is not approved over.
    const problems = stepProblems(target, s, 'build', o.docs);
    if (problems.length > 0) throw new BurhanError(`cannot approve the plan: ${problemsSentence(s, problems)}`);
    const lines = plan.split('\n');
    for (const u of units(plan)) if (u.rung === 0) lines[u.line] = withRung(lines[u.line]!, 1);
    const approvedText = tickMatching(setFieldLine(lines.join('\n'), 'Overall status', 'Approved') ?? plan, /^Plan approved/i);
    // The fingerprint of what the executor follows, so the turn-end audit can tell a later edit of those parts from a status change.
    const updated = insertAfter(approvedText, /^- \*\*Overall status:\*\*/, `- **Executable parts:** ${executableHash(approvedText)}`) ?? approvedText;
    // Under an authorization the plan says so: its Status carries no name, so the proof that travels with the item is this line.
    const stamped = act.under === null ? updated : insertAfter(updated, /^- \*\*Overall status:\*\*/, `- **Approved under:** ${by} · ${date}`) ?? updated;
    assertInside(project, planFile);
    const undo = act.under === null ? null : logBefore(act.under, [approvalLine(act.under, s, 'approve plan')]);
    try { putFile(planFile, stamped); } catch (e) { undo?.(); throw e; }
    io.stdout(`approve: plan approved by ${by}; its Draft sub-units are now ${RUNGS[1][1]}\n`);
    return 0;
  }

  const qcFile = latestQcFile(dir, s);
  const qc = readForWrite(qcFile);
  if (qc === null) throw new BurhanError('there is no QC report to accept');
  const faults = checkText('qc', qc);
  if (faults.length > 0) throw new BurhanError(`the QC report has a fault: ${faults[0]!.code}`);
  if (qcVerdict(qc) !== 'PASS') throw new BurhanError('the QC verdict is not PASS: a failed QC is not accepted');
  // Every finding of the item has the owner's decision first: those of every QC report (the rounds too), and those of the reviews, a section a re-review replaced included.
  // Then the whole folder as item check reads it: a ticked box without its record, a pointer that does not hold, a proof that is no longer the code's.
  if (plan !== null) {
    const read = readItemFindings(dir, s);
    const gates = [gateOf(read, 'qc'), gateOf(read, 'review', units(plan).filter((u) => u.rung === 4).map((u) => u.n))].filter((g) => gateOpen(g) > 0);
    if (gates.length > 0) throw new BurhanError(`cannot accept the QC: ${gates.map((g) => gateSentence(s, g)).join('; ')}`);
    const problems = stepProblems(target, s, 'all', o.docs, ['finding-undecided', 'finding-part-missing', 'review-section-missing']);
    if (problems.length > 0) throw new BurhanError(`cannot accept the QC: ${problemsSentence(s, problems)}`);
  }
  const accepted = `${by} · ${date}`;
  const updated = setFieldLine(qc, 'Accepted by', accepted) ?? insertAfter(qc, /\*\*Verdict:\*\*/, `- **Accepted by:** ${accepted}`);
  if (updated === null) throw new BurhanError('the QC report has no **Verdict:** line that is read: run burhan item check');
  assertInside(project, qcFile);
  const undo = act.under === null ? null : logBefore(act.under, [approvalLine(act.under, s, 'approve qc')]);
  try { putFile(qcFile, updated); } catch (e) { undo?.(); throw e; }
  if (plan !== null) { assertInside(project, planFile); putFile(planFile, tickMatching(plan, /^QC/i)); }
  io.stdout(`approve: ${relative(target, qcFile).split('\\').join('/')} accepted by ${by}\n`);
  return 0;
}
