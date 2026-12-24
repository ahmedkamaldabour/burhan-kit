import { join } from 'node:path';
import type { Io } from '../main.js';
import { boxRecord, gateChecklist, gateText, oldWords } from '../hooks/core/item-audit.mjs';
import { readItemFindings } from '../hooks/core/findings-read.mjs';
import { BurhanError } from './errors.js';
import { putFile, realTarget } from './fs-safe.js';
import { problemsSentence, stepProblems } from './item-check.js';
import { fenced, itemFolder, planPath, planRoute, readOr, routeNeeds, readForWrite } from './item-files.js';
import { assertInside, oneLine } from './item-io.js';
import { docsLocation } from './status.js';

// The open material questions are read by the hooks' core (item-contract.mts), so every reader takes the same rows.
export { openMaterial } from '../hooks/core/item-contract.mjs';

/** The plan text with the first gate box matching `pattern` ticked (no check: the caller has just made the evidence true). */
export function tickMatching(plan: string, pattern: RegExp): string {
  const lines = plan.split('\n');
  const inFence = fenced(lines);
  const at = lines.findIndex((l, i) => !inFence[i] && /^[ \t]*- \[ \][ \t]+/.test(l) && pattern.test(l.replace(/^[ \t]*- \[ \][ \t]+/, '')));
  if (at !== -1) lines[at] = lines[at]!.replace('- [ ]', '- [x]');
  return lines.join('\n');
}

/** What `tickCloseOut` found in a plan: the plan with the box ticked, a box that was already ticked, or why there is no single box to tick. */
export type CloseOutTick = { kind: 'ticked'; plan: string } | { kind: 'already' } | { kind: 'absent'; why: string };

/** For `burhan state close`: ticks the checklist's Close-out box once the closed line is in the state file. The box is looked for only in the
 *  "## Gate checklist" section as item check reads it (item-audit.mts · gateChecklist), outside code fences, by the word the checklist starts it with (the prefix `item finish` skips); none or more than
 *  one is reported, never guessed. The text goes on the line as ` — <evidence>`, as `gate tick --evidence` does; nothing else in the plan changes. */
export function tickCloseOut(plan: string, evidence: string): CloseOutTick {
  const lines = plan.split('\n');
  const list = gateChecklist(plan);
  if (list === null) return { kind: 'absent', why: 'the plan has no "## Gate checklist" section' };
  const found = list.boxes.filter((b) => /^Close-out/i.test(b.text)).map((b) => b.line);
  if (found.length === 0) return { kind: 'absent', why: 'the checklist has no Close-out box' };
  if (found.length > 1) return { kind: 'absent', why: 'the checklist has more than one Close-out box' };
  const at = found[0]!;
  const line = lines[at]!;
  if (!/^[ \t]*- \[ \]/.test(line)) return { kind: 'already' };
  const eol = line.endsWith('\r') ? '\r' : '';
  lines[at] = `${line.replace(/\r$/, '').replace('- [ ]', '- [x]')} — ${evidence}${eol}`;
  return { kind: 'ticked', plan: lines.join('\n') };
}

/** `burhan gate tick <slug> <gate> [--evidence <text>]`: ticks a box of the plan's gate checklist. A gate with a machine check (item-audit.mts · boxRecord, the one every step
 *  checks again) is ticked only when its record holds; any other gate needs --evidence, which is written on the line. A box is never unticked here, and nothing is ticked while
 *  the item's files hold a problem that refuses every step. One repair: a ticked box whose line item check names with this command (no evidence, words after the gate's text
 *  that are not " — <evidence>", words that differ from the gate's text; or, on a route that does not need the gate, a record that does not hold) is written again whole as
 *  "- [x] <gate's text> — <evidence>", its indentation kept, with the box's own words that line would lose after it as "; before: <words>"; neither its own problem nor
 *  another ticked box's that this command repairs refuses it, any other problem still does. A box whose record is a file is never repaired by --evidence (its record is made
 *  true by its own command), except "not needed: <why>" where the route does not need it. A first tick with evidence writes the same line, a box whose words differ from the
 *  gate's text included, so item check reads it and a second run answers "already ticked". The Gate checklist is read as item check reads it (item-audit.mts · gateChecklist). */
export function gateTick(target: string, slug: string | undefined, gate: string | undefined, io: Io, o: { evidence?: string; docs?: string } = {}): number {
  const project = realTarget(target);
  const { slug: s, dir } = itemFolder(docsLocation(target, o.docs).abs, slug, 'gate tick');
  const path = planPath(dir, s);
  const plan = readForWrite(path);
  if (plan === null) throw new BurhanError(`item "${s}" has no implementation plan`);
  if (gate === undefined || gate === '') throw new BurhanError('gate tick needs a gate: its number or a fragment of its text');
  const evidence = oneLine(o.evidence, '--evidence');
  const lines = plan.split('\n');
  // The same reader item check uses (item-audit.mts · gateChecklist): a fenced "## " line ends nothing.
  const list = gateChecklist(plan);
  const boxes = list?.boxes ?? [];
  let pick: typeof boxes;
  if (/^\d+$/.test(gate)) pick = boxes.slice(Number(gate) - 1, Number(gate)).filter(Boolean);
  else pick = boxes.filter((b) => b.text.toLowerCase().includes(gate.toLowerCase()));
  const one = pick.length === 1 ? pick[0]! : null;
  const context = { dir, slug: s, plan, story: readOr(join(dir, `${s}-story.md`)), read: readItemFindings(dir, s) };
  const needs = routeNeeds(planRoute(plan));
  const notNeeded = (t: string): boolean => (/^QC/i.test(t) && !needs.qc) || (/^Knowledge review/i.test(t) && !needs.knowledge) || (/^Story approved/i.test(t) && !needs.story);

  // A plan Approved with its "Plan approved" box open (plan-gate-unticked) is what a tick puts right, and an open deviation is the "No open deviation" box's own check
  // (it names the row): neither refuses a tick here.
  const all = stepProblems(target, s, 'build', o.docs, ['plan-gate-unticked', 'deviation-open']);
  // The repair: a ticked box whose own line item check names (gate-record), given --evidence. Its own problem is the one this command puts right, and so is the gate-record
  // problem of any other ticked box this command repairs (one that stands on its evidence, or one the route does not need): they are repaired one run at a time, so none refuses another.
  const named = (b: { line: number }): string => `${s}-implementation-plan.md gate-record: line ${b.line + 1}: `;
  const repairable = (b: { ticked: boolean; text: string }): boolean => b.ticked && (notNeeded(b.text) || !boxRecord(b.text, context).machine);
  const repair = one !== null && one.ticked && evidence !== '' && all.some((p) => p.startsWith(named(one)))
    && (notNeeded(one.text) ? /^not needed:\s*\S/i.test(evidence) : !boxRecord(one.text, context).machine);
  const mended = repair ? boxes.filter(repairable).map(named) : [];
  const problems = all.filter((p) => !mended.some((m) => p.startsWith(m)));
  if (problems.length > 0) throw new BurhanError(`cannot tick a gate of ${s}: ${problemsSentence(s, problems)}`);

  if (list === null) throw new BurhanError('the plan has no "## Gate checklist" section: run burhan item check');
  if (pick.length === 0) throw new BurhanError(`no gate matches "${gate}"`);
  if (pick.length > 1) throw new BurhanError(`more than one gate matches "${gate}": ${pick.map((b) => `"${b.text.slice(0, 40)}"`).join(', ')}`);
  const box = pick[0]!;
  if (box.ticked && !repair) { io.stdout(`gate tick: already ticked: ${box.text.slice(0, 60)}\n`); return 0; }

  const record = boxRecord(box.text, context);
  if (notNeeded(box.text)) {
    if (!/^not needed:\s*\S/i.test(evidence)) throw new BurhanError(`this route does not need "${box.text.slice(0, 40)}": tick it with --evidence "not needed: <why>"`);
  } else if (record.machine) {
    if (record.why !== null) throw new BurhanError(`cannot tick "${box.text.slice(0, 40)}": ${record.why}`);
  } else {
    if (evidence === '') throw new BurhanError(`nothing can check "${box.text.slice(0, 40)}": say what shows it with --evidence "<text>"`);
  }
  const eol = lines[box.line]!.endsWith('\r') ? '\r' : '';
  const indent = /^[ \t]*/.exec(lines[box.line]!)![0];
  // With evidence the line is the gate's text and " — <evidence>": on a repair, and on a box that stands on its evidence whose words differ from the gate's text (item check would
  // name it), the words the gate's line would lose are kept after the evidence as "; before: <words>" (item-audit.mts · oldWords). A box that is no gate, or an older box the
  // route does not need or a file decides, keeps its own words.
  const text = box.text.trim();
  const ownText = gateText(text, s);
  const canonical = ownText !== null && (repair || text.startsWith(ownText) || (!record.machine && !notNeeded(box.text)));
  const head = canonical ? ownText : text;
  // A first tick also keeps the words an unticked box already had after the gate's text (" — see D-3"): they are no evidence yet, so they are not lost either.
  const before = !canonical || evidence === '' ? '' : box.ticked || ownText === null || !text.startsWith(ownText) ? oldWords(text, s) : text.slice(ownText.length).replace(/^\s*—\s*/, '').trim();
  const written = `- [x] ${head} — ${evidence}${before === '' ? '' : `; before: ${before}`}`;
  lines[box.line] = evidence === '' ? lines[box.line]!.replace(/\r$/, '').replace('- [ ]', '- [x]') + eol : `${indent}${written}${eol}`;
  assertInside(project, path);
  putFile(path, lines.join('\n'));
  io.stdout(repair || before !== '' ? `gate tick: wrote the line as "${written}"${repair ? ' (item check named it)' : ''}\n` : `gate tick: ticked "${box.text.trim()}"${record.machine ? '' : ' (evidence given)'}\n`);
  return 0;
}
