/** One strict check of an item's whole folder: what its files say is read as the commands read it, and anything they cannot place, a pointer that does not hold,
 *  or a record that is missing is a problem with its file, its line and what puts it right. The step commands (src/lib/item-check.ts) and the turn-end hook ask
 *  this one question. It reads only the item's folder and, for a discovery decision, whether the named discovery file exists. It imports only its core siblings:
 *  hook files are copied into projects (src/hooks/core/lib.mts). */
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkText, fieldLines, hasContractMarker, openMaterial, performedOk, storyIsApproved, storyQuestions } from './item-contract.mjs';
import { DIFF_LABELS, findingLike, partFix, qcRounds, readItemFindings, type Finding, type ItemFindings } from './findings-read.mjs';
import { deviations, fenceBlocks, fenced, gateOfBox, openDeviations, overallStatus, planRoute, qcAccepted, qcVerdict, requiredGates, routeNeeds, rowCells, subunitCount, units } from './item-model.mjs';

/** Which step a problem refuses: `always` every step; `finish` waits for `item finish` (a finding of a review without a decision, a review section without its findings part
 *  or its record); `qc` waits for `approve qc` (the same for a QC report). `item check` names every one. */
export type When = 'always' | 'finish' | 'qc';
/** `file` is relative to the item's folder; `line` is 1-based, 0 when the problem is the file as a whole; `advice` when the file carries no `**Contract:** 1` line (an older file: named, never refused). */
export interface AuditProblem { file: string; line: number; code: string; message: string; when: When; advice: boolean }
/** `discoveryDir`: the discovery folder, absolute; null when it is not known (a discovery pointer is then read for its form only). */
export interface AuditOptions { discoveryDir: string | null }

const plain = (path: string): string | null => { try { return lstatSync(path).isFile() ? readFileSync(path, 'utf8') : null; } catch { return null; } };
const isFile = (path: string): boolean => { try { return lstatSync(path).isFile(); } catch { return false; } };
const clean = (line: string): string => line.replace(/\r$/, '');

const DEVIATIONS_HEAD = /^##[ \t]+(?:\d+\.[ \t]+)?Deviations[ \t]*$/i;
/** The story's Open questions heading, as storyQuestions (item-contract.mts) finds it. */
const QUESTIONS_HEAD = /^##[ \t]+(?:\d+\.[ \t]+)?Open questions\b/i;
const GATES_HEAD = /^##[ \t]+(?:\d+\.[ \t]+)?Gate checklist[ \t]*$/i;
/** A Gate checklist heading of any level: one that is not `## ` is named, never silently left unread. */
const GATES_ANY = /^#{1,6}[ \t]+(?:\d+\.[ \t]+)?Gate checklist[ \t]*$/i;

/** A line that reads as a sub-unit heading: a Markdown heading (up to three spaces, then `#`s) or a bold-only line, whose text without `#`, `*`, `_` and spaces starts with
 *  "sub-unit" and a number, any case (`Sub-Unit 3`, ` ### Sub-unit 3`, `### **Sub-unit 3**`, `**Sub-unit 3 — x**`, 036 QC r3 #47, review #50). Only SUBUNIT_EXACT is the form the kit writes and reads (item-model.mts units). */
const subunitLike = (line: string): boolean =>
  (/^ {0,3}#/.test(line) || /^[ \t]*(?:\*\*|__)\S.*(?:\*\*|__)[ \t]*$/.test(line)) && /^(?:\d+\.)?sub-?units?\d/i.test(line.replace(/[#*_\s]/g, ''));
const SUBUNIT_EXACT = /^### Sub-unit \d+ — \S/;

/** The guidance lines the kit's templates write under the story's Open questions heading and the plan's Deviations heading (kit/templates/story.md, plan.md):
 *  with the table and blank lines, the only lines those sections hold (036 QC r3 #48; a test keeps them in step with the templates). */
const QUESTIONS_GUIDE = ['Ask them **all together, once**, numbered (Q-1, Q-2 …) — not spread across turns. A question',
  'marked **material** blocks plan approval. In your message to the owner each one is a plain sentence with lettered options and a marked recommendation (phases/stage-story.md · Owner messages); this table is the record.'];
const DEVIATIONS_GUIDE = ['Empty until a step deviates. Status is open, approved, rejected or applied. An approved row also says in `Carried out in` which sub-unit carried it out (`unit:<N>`, written by `burhan deviation done`).'];
/** The lines of a section [from, to) that are not its table, a blank line or a guidance line: each is named (a code block once, at its first line). */
function strayLines(lines: string[], inFence: boolean[], from: number, to: number, guide: string[], name: (i: number, text: string) => void): void {
  for (let i = from + 1; i < to; i++) {
    const l = clean(lines[i]!);
    if (inFence[i]) { if (!inFence[i - 1]) name(i, l.trim()); continue; }
    if (l.trim() === '' || rowCells(l) !== null || guide.includes(l)) continue;
    name(i, l.trim());
  }
}

/** The lines [from, to) of the section whose `## ` heading `head` matches (`## 10. Deviations` too) outside code fences, every such heading (0-based), or null when there is none. */
function sectionOf(lines: string[], inFence: boolean[], head: RegExp): { from: number; to: number; heads: number[] } | null {
  const heads = lines.map((l, i) => (!inFence[i] && head.test(clean(l)) ? i : -1)).filter((i) => i >= 0);
  if (heads.length === 0) return null;
  let to = lines.length;
  for (let i = heads[0]! + 1; i < lines.length; i++) if (!inFence[i] && /^## /.test(lines[i]!)) { to = i; break; }
  return { from: heads[0]!, to, heads };
}

/** `fixed` points to `unit <N>` or `deviation <n>`, `discovery` to a file name; the owner's words or the run's stamp may follow after " — ". */
const FIXED = /^(unit|deviation) (\d+)(?: — .*)?$/;
const DISCOVERY = /^([A-Za-z0-9][A-Za-z0-9._-]*\.md)(?: — .*)?$/;

/** Every problem of the item's folder, in a stable order: the story, the plan, then the review and QC files. An item none of whose story, plan or findings files carries
 *  the contract line is an older one: it has none. */
export function auditFolder(dir: string, slug: string, o: AuditOptions): AuditProblem[] {
  const rel = { story: `${slug}-story.md`, plan: `${slug}-implementation-plan.md`, findings: `${slug}-findings.md` };
  const story = plain(join(dir, rel.story));
  const plan = plain(join(dir, rel.plan));
  const findingsFile = plain(join(dir, rel.findings));
  if (![story, plan, findingsFile].some((t) => t !== null && hasContractMarker(t))) return [];
  const out: AuditProblem[] = [];
  const marked = new Map<string, boolean>();
  const advice = (file: string): boolean => {
    if (!marked.has(file)) { const t = plain(join(dir, file)); marked.set(file, t !== null && hasContractMarker(t)); }
    return !marked.get(file);
  };
  const add = (file: string, line: number, code: string, message: string, when: When = 'always'): void => { out.push({ file, line, code, message, when, advice: advice(file) }); };

  if (story !== null) storyProblems(story, rel.story, add);
  if (plan !== null) planProblems(plan, rel.plan, add);
  const read = readItemFindings(dir, slug);
  if (plan !== null) gateProblems({ dir, slug, plan, story, read }, rel.plan, add);
  findingsProblems(dir, slug, read, plan, o, add);
  const reviewRel = `reviews/${slug}-review.md`;
  for (const [file, text] of [[rel.story, story], [rel.plan, plan], [reviewRel, plain(join(dir, reviewRel))], ...qcRounds(dir, slug).map((q) => [`reviews/${q.name}`, plain(join(dir, 'reviews', q.name))])] as Array<[string, string | null]>)
    if (text !== null) codeBlockProblems(text, file, add);
  return out;
}

/** A line inside a code block that a reader of the item's files would gate outside it: a Findings, Deviations or Gate checklist heading, a sub-unit heading, a finding row, a
 *  question row, a Deviations row or header, a box, a Status field line (036 QC r5 #59). */
function gatedLine(raw: string): boolean {
  const l = clean(raw);
  const cells = rowCells(l);
  return /^ {0,3}#{1,6}[ \t]+(?:\d+\.[ \t]+)?(?:Findings|Deviations|Gate checklist)(?![\p{L}\p{N}_])/iu.test(l) || subunitLike(l) || findingLike(cells)
    || /^[ \t]*\|[ \t]*Q-\d/.test(l) || /^[ \t]*[-*+][ \t]+\[[ xX]\]/.test(l)
    || (cells !== null && cells.length >= 7 && (/^\d{1,6}$/.test(cells[0] ?? '') || ((cells[0] ?? '') === '#' && /^sub-?unit$/i.test(cells[1] ?? ''))))
    || /^[ \t]*[-*+][ \t]+\*\*(?:Overall status|Status):\*\*/i.test(l) || / · \*\*(?:Overall status|Status):\*\*/i.test(l);
}

/** The story, the plan, the review and QC files (never the build spec, which holds code): a code block never closed hides every line after it, and a closed one that holds a gated
 *  line hides that line from every reader (fenced() skips both); each is named at its opening line (036 QC r5 #59). */
function codeBlockProblems(text: string, file: string, add: Add): void {
  const lines = text.split('\n');
  for (const b of fenceBlocks(lines)) {
    if (b.close === -1) { add(file, b.open + 1, 'code-block', 'a code block opened here is never closed: every line after it is hidden from every check; close it with the same fence, or take the fence line out'); continue; }
    const hit = lines.slice(b.open + 1, b.close).findIndex(gatedLine);
    if (hit !== -1) add(file, b.open + 1, 'code-block', `a code block here would hide gated lines from every check: take them out of the block (line ${b.open + 2 + hit}: "${clean(lines[b.open + 1 + hit]!).trim().slice(0, 50)}")`);
  }
}

// ---- the Gate checklist: every box the route needs is there, and every ticked box stands on its record ----------------------------------------------------

/** What a ticked box is checked against: the item's folder, its plan and story texts, and its findings as read. */
export interface RecordContext { dir: string; slug: string; plan: string; story: string | null; read: ItemFindings }

/** The plan statuses that come after its approval: a box "Plan approved" stays true in them. */
const AFTER_APPROVAL = ['Approved', 'In progress', 'Completed', 'Paused', 'Superseded'];
/** The boxes a file decides (`gate tick` checks them before it ticks, and every step checks them again): why the record does not hold, or null when it does, and what makes the
 *  record true (the command that writes it), which item check names for a box ticked without it. */
const RECORDS: Array<[RegExp, (c: RecordContext) => string | null, (slug: string) => string]> = [
  [/^Route stated/i, (c) => (/^- \*\*Route:\*\* (feature|bug|investigation|change|refactor|release) \/ (spike|bounded|architectural|patch)(?: ·|$)/m.test(c.plan) ? null : 'the plan has no exact **Route:** "<type> / <scope>"'),
    () => 'the plan\'s **Route:** line as burhan item new writes it'],
  [/^Story approved/i, (c) => (c.story !== null && storyIsApproved(c.story) ? null : 'the story is not Approved in the form "Approved — <name> · YYYY-MM-DD"'),
    (s) => `burhan approve story ${s} --by <owner name> (the owner's)`],
  [/^No open material question/i, (c) => { const open = openMaterial(c.story ?? ''); return open.length === 0 ? null : `material questions without an answer: ${open.join(', ')}`; },
    () => 'the owner\'s answers in the story\'s Open questions table'],
  [/^Plan approved/i, (c) => { const s = overallStatus(c.plan); return s !== null && AFTER_APPROVAL.includes(s) ? null : `the plan is ${s ?? 'without a status'}, not Approved`; },
    (s) => `burhan approve plan ${s} --by <owner name> (the owner's)`],
  [/^No open deviation/i, (c) => { const o = openDeviations(c.plan); return o.length === 0 ? null : `Deviations row ${o.map((d) => d.n).join(', ')} is open: the owner decides it first (burhan deviation resolve)`; },
    (s) => `burhan deviation resolve ${s} <n> --approved|--rejected --by <owner name> (the owner's)`],
  [/^Per sub-unit: review done/i, (c) => {
    const all = units(c.plan);
    if (all.length === 0) return 'the plan has no sub-unit heading that is read (burhan item check)';
    const open = all.filter((u) => u.rung !== 4).map((u) => `Sub-unit ${u.n}`);
    if (open.length > 0) return `not every sub-unit is Reviewed: ${open.join(', ')}`;
    const none = all.filter((u) => !c.read.scopes.some((s) => s.kind === 'review' && s.units.includes(u.n))).map((u) => `Sub-unit ${u.n}`);
    return none.length === 0 ? null : `${none.join(', ')} ha${none.length > 1 ? 've' : 's'} no section in reviews/${c.slug}-review.md`;
  }, (s) => `burhan review add ${s} --kind review --unit <N> --by "<who>", then burhan item set ${s} unit <N> reviewed`],
  [/^Real verification/i, (c) => {
    const text = plain(join(c.dir, 'reviews', `${c.slug}-verification.md`));
    if (text === null) return `reviews/${c.slug}-verification.md does not exist`;
    const faults = checkText('verification', text);
    return faults.length === 0 ? null : `the verification file has a fault: ${faults[0]!.code}`;
  }, (s) => `burhan review add ${s} --kind verification --by "<who>"`],
  [/^QC/i, (c) => {
    const last = qcRounds(c.dir, c.slug).pop();
    const text = last === undefined ? null : plain(join(c.dir, 'reviews', last.name));
    if (text === null) return 'there is no QC report';
    const faults = checkText('qc', text);
    if (faults.length > 0) return `the QC report has a fault: ${faults[0]!.code}`;
    if (qcVerdict(text) !== 'PASS') return 'the QC verdict is not PASS';
    if (!qcAccepted(text)) return 'the QC report is not accepted (the owner accepts it: burhan approve qc)';
    const open = c.read.findings.some((f) => f.kind === 'qc' && f.decision === '') || c.read.scopes.some((s) => s.kind === 'qc' && s.state === 'missing');
    return open ? `the findings of the QC are not all decided (burhan finding list ${c.slug})` : null;
  }, (s) => `burhan review add ${s} --kind qc --by "<who>", burhan finding decide and burhan approve qc ${s} --by <owner name> (the owner's)`],
];

/** The record a box stands on: `machine` when a file decides it (an approval line, the sub-units and their review sections, the verification file, an accepted QC), with `why` it
 *  does not hold (null when it does); any other box stands on the evidence written after it on its line. */
export function boxRecord(text: string, c: RecordContext): { machine: boolean; why: string | null; fix: string } {
  const rec = RECORDS.find(([re]) => re.test(text));
  return rec === undefined ? { machine: false, why: null, fix: '' } : { machine: true, why: rec[1](c), fix: rec[2](c.slug) };
}

/** The gate's text as `item new` writes it (`<slug>` filled) for a box recognised as a gate, else null. */
export function gateText(text: string, slug: string): string | null {
  const g = gateOfBox(text);
  return g === null ? null : g.text.split('<slug>').join(slug);
}

/** The gate's text as `item new` writes it (`<slug>` filled) when the box is recognised as a gate and its words differ from that text, else null: such a box has no evidence that
 *  can be read, since the gate's own words may follow its " — ". */
export function boxWordsDiffer(text: string, slug: string): string | null {
  const own = gateText(text, slug);
  return own !== null && !text.startsWith(own) ? own : null;
}

/** What keeps the evidence of a ticked box (its text trimmed) from being read: `differ` its words differ from the gate's text, `after` words after the gate's text that are not
 *  " — <evidence>", `none` nothing after it; null when its evidence is read. Item check names each with `gate tick --evidence`, which writes the line as the gate's text and
 *  " — <evidence>" (src/lib/gate-tick.ts). */
export function evidenceFault(text: string, slug: string): 'differ' | 'after' | 'none' | null {
  if (boxWordsDiffer(text, slug) !== null) return 'differ';
  if (boxEvidence(text, slug) !== '') return null;
  const own = gateText(text, slug);
  return own !== null && text.length > own.length ? 'after' : 'none';
}

/** The evidence written after a box's text (` — <evidence>`, as `gate tick --evidence` and `state close` write it): what follows the gate's text as `item new` writes it; for a box
 *  that is no gate, its last " — " part. A gate's box whose words differ from that text (boxWordsDiffer, an older checklist) has only a last part "not needed: …", which no gate's
 *  own text holds. '' when there is none. */
export function boxEvidence(text: string, slug: string): string {
  const own = gateText(text, slug);
  if (own !== null && text.startsWith(own)) return /^ — (.*\S)\s*$/.exec(text.slice(own.length))?.[1] ?? '';
  const last = / — ([^—]*\S)\s*$/.exec(text)?.[1] ?? '';
  return own === null || /^not needed:\s*\S/i.test(last) ? last : '';
}

/** The words a command names a box by (`gate tick <slug> "<words>"`): its text up to the first character a shell or a reader would trip on, cut at a word when it is long. */
export function boxName(text: string): string {
  const head = text.split(/[—`"$\\→(<]/)[0]!.trim();
  if (head.length <= 40) return head === '' ? '<gate>' : head;
  const cut = head.slice(0, 40);
  return cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : 40).replace(/[ ,;:]+$/, '');
}

/** The plan's Gate checklist as every reader takes it (item check, gate tick, state close): the first `## Gate checklist` heading outside code fences, its section up to the next
 *  `## ` heading outside a fence (a fenced `## ` line ends nothing), and each box in it outside a fence, its text as written after "- [ ] " (0-based lines); null when there is none. */
export function gateChecklist(plan: string): { start: number; end: number; boxes: Array<{ line: number; ticked: boolean; text: string }> } | null {
  const lines = plan.split('\n');
  const inFence = fenced(lines);
  const gates = sectionOf(lines, inFence, GATES_HEAD);
  if (gates === null) return null;
  const boxes: Array<{ line: number; ticked: boolean; text: string }> = [];
  for (let i = gates.from + 1; i < gates.to; i++) {
    const m = inFence[i] ? null : /^[ \t]*- \[([ xX])\][ \t]+(.*)$/.exec(clean(lines[i]!));
    if (m) boxes.push({ line: i, ticked: m[1] !== ' ', text: m[2]! });
  }
  return { start: gates.from, end: gates.to, boxes };
}

/** The words of a box (its text trimmed) that the gate's own line would lose: the whole text when its words differ from the gate's text, the words after the gate's text when
 *  they are not " — <evidence>", else ''. `gate tick` keeps them after the new evidence as "; before: <words>", so writing the gate's own line never drops what the box said. */
export function oldWords(text: string, slug: string): string {
  const own = gateText(text, slug);
  if (own === null) return '';
  if (!text.startsWith(own)) return text;
  return boxEvidence(text, slug) !== '' ? '' : text.slice(own.length).trim();
}

/** Every box the route needs is in the Gate checklist, and every ticked box holds: its file record, or the evidence written after it ("not needed: …" for a box the route does not need). */
function gateProblems(c: RecordContext, file: string, add: Add): void {
  const list = gateChecklist(c.plan);
  if (list === null) return; // a missing checklist is a fault of the contract (plan-section-missing)
  const gates = { from: list.start }; // the heading's line
  const boxes = list.boxes.map((b) => ({ ...b, text: b.text.trim() }));
  const route = planRoute(c.plan);
  for (const g of requiredGates(route) ?? []) {
    if (boxes.some((b) => g.key.test(b.text))) continue;
    const text = g.text.split('<slug>').join(c.slug);
    add(file, gates.from + 1, 'gate-missing', `the route ${route} needs the gate "${text.length > 70 ? `${text.slice(0, 69)}…` : text}" and the Gate checklist has no box for it: add the line "- [ ] ${text}" (a gate is never dropped)`);
  }
  const needs = routeNeeds(route);
  const notNeeded = (t: string): boolean => (/^QC/i.test(t) && !needs.qc) || (/^Knowledge review/i.test(t) && !needs.knowledge) || (/^Story approved/i.test(t) && !needs.story);
  // A ticked line is put right by a command, never by hand (gates change only through burhan commands): its record's own command, or gate tick --evidence, which writes the gate's text and the evidence.
  for (const b of boxes.filter((x) => x.ticked)) {
    const evidence = boxEvidence(b.text, c.slug);
    const short = b.text.length > 50 ? `${b.text.slice(0, 49)}…` : b.text;
    const skip = notNeeded(b.text);
    if (skip && /^not needed:\s*\S/i.test(evidence)) continue;
    const ev = skip ? 'not needed: <why>' : '<what shows it>';
    const tick = `burhan gate tick ${c.slug} "${boxName(b.text)}" --evidence "${ev}"`;
    const line = `"- [x] ${gateText(b.text, c.slug) ?? b.text} — ${skip ? ev : '<evidence>'}"`;
    const r = boxRecord(b.text, c);
    if (r.machine) {
      if (r.why !== null) add(file, b.line + 1, 'gate-record', `the box "${short}" is ticked but ${r.why}: make its record true with ${r.fix}${skip ? `, or, as the route ${route} does not need it, ${tick} writes the line as ${line}` : ''}`);
      continue;
    }
    const fault = evidenceFault(b.text, c.slug);
    if (fault === 'differ') add(file, b.line + 1, 'gate-record', `the box "${short}" is ticked but its words differ from the gate's text: ${tick} writes the line as ${line}`);
    else if (fault === 'after') add(file, b.line + 1, 'gate-record', `the box "${short}" is ticked but what follows the gate's text is not " — <evidence>": ${tick} writes the line as ${line}`);
    else if (fault === 'none') add(file, b.line + 1, 'gate-record', `the box "${short}" is ticked with no evidence after it: ${tick} writes it after the box`);
  }
}

type Add = (file: string, line: number, code: string, message: string, when?: When) => void;

/** The story: one Status line, and each row of the open-questions table readable (its cells, a Material cell that says yes or no). */
function storyProblems(story: string, file: string, add: Add): void {
  const status = fieldLines(story, 'Status');
  for (const at of status.slice(1)) add(file, at + 1, 'story-status-twice', `a second "- **Status:**" line (the first is line ${status[0]! + 1}): the status is read from one line only; delete this one`);
  const lines = story.split('\n');
  const inFence = fenced(lines);
  const qs = sectionOf(lines, inFence, QUESTIONS_HEAD);
  if (qs !== null) strayLines(lines, inFence, qs.from, qs.to, QUESTIONS_GUIDE, (i, t) => add(file, i + 1, 'question-line', `a line in the story's Open questions section that is not part of its table ("${t.slice(0, 50)}"): a question is a row of the table (| Q-n | category | yes or no | question | answer |), where the plan's approval reads it; move any other text out of the section`));
  for (const q of storyQuestions(story)) {
    if (q.stray) { add(file, q.line + 1, 'question-stray', `the question row ${q.id} stands outside the "## Open questions" table: move it into that table, where the plan's approval reads it`); continue; }
    if (!q.table) continue; // an older story with no "## Open questions" heading: its columns are not known
    if (q.cells !== q.header) add(file, q.line + 1, 'question-row', `the question row ${q.id || '(no id)'} has ${q.cells} cells and the table has ${q.header}: one cell per column (ID | Category | Material | Question | Answer); a pipe inside a cell is written \\|`);
    else if (q.material !== 'yes' && q.material !== 'no') add(file, q.line + 1, 'question-material', `the Material cell of ${q.id || 'a question'} is "${q.material}": write yes or no, so the plan's approval knows whether the question blocks it`);
  }
}

/** The plan: one Overall status line, one Deviations section with rows of the table's width (the header's when there is one), sub-units numbered once and as many as its card line counts, a Gate checklist of boxes only under a `## ` heading. */
function planProblems(plan: string, file: string, add: Add): void {
  const lines = plan.split('\n');
  const inFence = fenced(lines);
  const overall = fieldLines(plan, 'Overall status');
  for (const at of overall.slice(1)) add(file, at + 1, 'plan-status-twice', `a second "- **Overall status:**" line (the first is line ${overall[0]! + 1}): the status is read from one line only; delete this one`);

  const seen = new Map<number, number>();
  for (const u of units(plan)) {
    const first = seen.get(u.n);
    if (first !== undefined) add(file, u.line + 1, 'subunit-twice', `a second "### Sub-unit ${u.n}" heading (the first is line ${first + 1}): each sub-unit has its own number; renumber this one or merge the two`);
    else seen.set(u.n, u.line);
  }

  // The count comes from the card line (036 Deviations rows 67-68): each number 1..N has one heading; a heading in another form is not a sub-unit, so a counted number it stands in for is named.
  const count = subunitCount(plan);
  const card = count.lines[0];
  for (const at of count.lines.slice(1)) add(file, at + 1, 'subunit-count-twice', `a second "- **Sub-units:**" line (the first is line ${card! + 1}): the count is read from one line only; delete this one`);
  if (card === undefined) {
    if (hasContractMarker(plan)) add(file, 0, 'subunit-count', 'the plan has no "- **Sub-units:** N — <names>" line: it belongs in the decision card at the top (kit/templates/plan.md), and N is the number of "### Sub-unit N — <title>" headings');
  } else if (count.n === null) {
    if (!count.placeholder) add(file, card + 1, 'subunit-count', `the "- **Sub-units:**" line does not start with the count: write it as "- **Sub-units:** N — <names>", N the number of "### Sub-unit N — <title>" headings`);
  } else if (count.n < 1 || count.n > 99) {
    // One problem, never one per number: a count such as 99999999 must not run the check out of memory (036 review #53).
    add(file, card + 1, 'subunit-count', `the card line's count ${count.n} is not a number of sub-units a plan holds (1 to 99): write the number of "### Sub-unit N — <title>" headings`);
  } else {
    for (let n = 1; n <= count.n; n++) if (!seen.has(n)) add(file, card + 1, 'subunit-missing', `the card line counts ${count.n} sub-units but Sub-unit ${n} has no heading "### Sub-unit ${n} — <title>": write that heading (a heading in another form is not read)`);
    for (const u of units(plan)) if (u.n > count.n) add(file, u.line + 1, 'subunit-above', `Sub-unit ${u.n} is numbered above the count ${count.n} of the card line (line ${card + 1}): correct the count on that line or the number of this heading`);
  }

  // A heading that reads as a sub-unit in another form (other case, other level, no dash) is not read as one by units(): it is named, never skipped (036 QC r3 #47).
  lines.forEach((l, i) => { const h = clean(l); if (!inFence[i] && subunitLike(h) && !SUBUNIT_EXACT.test(h)) add(file, i + 1, 'subunit-heading', `the heading "${h.trim().slice(0, 60)}" reads as a sub-unit but is not in the form the kit reads: write it as "### Sub-unit N — <title>"`); });

  const dev = sectionOf(lines, inFence, DEVIATIONS_HEAD);
  if (dev !== null) {
    for (const at of dev.heads.slice(1)) add(file, at + 1, 'deviations-twice', `a second Deviations heading (the first is line ${dev.heads[0]! + 1}): the commands read only the first one, so rows under this one are never read; move them into the first table and delete this heading`);
    strayLines(lines, inFence, dev.from, dev.to, DEVIATIONS_GUIDE, (i, t) => add(file, i + 1, 'deviation-line', `a line in the plan's Deviations section that is not part of its table ("${t.slice(0, 50)}"): a deviation is a row of the table (burhan deviation add writes it), where every step reads it; move any other text out of the section`));
    let width = 0;
    for (let i = dev.from + 1; i < dev.to; i++) { const c = inFence[i] ? null : rowCells(lines[i]!); if (c !== null && (c[0] ?? '') === '#') { width = c.length; break; } }
    for (const d of deviations(plan)) {
      // A row without a finding keeps eight cells under a header that has the Finding column (deviation add --finding widens the header only).
      if (width > 0 ? d.cells !== width && !(width === 9 && d.cells === 8) : d.cells < 7 || d.cells > 8) add(file, d.line + 1, 'deviation-row', `Deviations row ${d.n || '?'} has ${d.cells} cells and the table has ${width || 'no header with'} columns (# | Sub-unit | What | Where | Output | Status | Decision | Carried out in, and Finding when a row fixes one): a pipe inside a cell is written \\|`);
      else if (d.finding !== '' && !/^#[1-9]\d{0,5}$/.test(d.finding)) add(file, d.line + 1, 'deviation-finding', `Deviations row ${d.n}: the Finding cell "${d.finding.slice(0, 30)}" is not "#<n>": deviation add --finding <n> writes it`);
    }
  }

  lines.forEach((l, i) => { if (!inFence[i] && GATES_ANY.test(clean(l)) && !GATES_HEAD.test(clean(l))) add(file, i + 1, 'gate-heading', `the heading "${clean(l).trim().slice(0, 60)}" is not read as the plan's Gate checklist: write it as "## Gate checklist"`); });
  const gates = sectionOf(lines, inFence, GATES_HEAD);
  if (gates !== null) {
    let inBox = false;
    for (let i = gates.from + 1; i < gates.to; i++) {
      const l = clean(lines[i]!);
      // A code block is named once, at its first line, as strayLines does (036 QC r4 #55); a box's continuation line holding a fence marker is named too.
      if (inFence[i]) { if (!inFence[i - 1]) add(file, i + 1, 'gate-line', `a code block in the Gate checklist ("${l.trim().slice(0, 50)}"): a gate is written "- [ ] <gate>"; move the block out of the checklist`); continue; }
      if (l.trim() === '') { inBox = false; continue; }
      if (/^[ \t]*- \[[ xX]\][ \t]+\S/.test(l)) { inBox = true; continue; }
      if (inBox && /^[ \t]+\S/.test(l) && !/^[ \t]*(?:`{3}|~{3})/.test(l)) continue; // the next line of a long box, indented under it
      add(file, i + 1, 'gate-line', `a line in the Gate checklist that is not a box ("${l.trim().slice(0, 50)}"): a gate is written "- [ ] <gate>" (an indented line under a box continues it); move any other text out of the checklist`);
    }
  }
}

/** The review and QC files: every row readable and numbered once, every decision's pointer holding, every section with its findings part and its record, every finding decided. */
function findingsProblems(dir: string, slug: string, read: ItemFindings, plan: string | null, o: AuditOptions, add: Add): void {
  for (const p of read.problems) add(p.file, p.line, 'finding-row', p.message);
  const reviewed = plan === null ? [] : units(plan).filter((u) => u.rung === 4).map((u) => u.n);
  const reviewScopes = read.scopes.filter((s) => s.kind === 'review');
  for (const n of reviewed) if (!reviewScopes.some((s) => s.units.includes(n))) add(`${slug}-implementation-plan.md`, (units(plan!).find((u) => u.n === n)?.line ?? -1) + 1, 'review-section-missing', `Sub-unit ${n} is Reviewed but reviews/${slug}-review.md has no section for it: burhan review add ${slug} --kind review --unit ${n} --by "<agent · model · context>" writes it`);
  for (const s of read.scopes) {
    const when: When = s.kind === 'review' ? 'finish' : 'qc';
    if (s.state === 'missing') add(s.file, s.heading + 1, 'finding-part-missing', `${s.where} has neither a findings table nor "No findings.": ${partFix(slug, s)}`, when);
    for (const lack of sectionRecord(dir, s.file, s.heading, s.end)) add(s.file, s.heading + 1, 'section-record', `${s.where} ${lack}`, when);
  }
  const devs = plan === null ? [] : deviations(plan);
  const planUnits = plan === null ? [] : units(plan).map((u) => u.n);
  // A row that fixes a finding names it (deviation add --finding): the finding exists, is decided, and a fixed decision on it points to that row; accepted and discovery stay the owner's choice.
  for (const d of devs) {
    const m = /^#([1-9]\d{0,5})$/.exec(d.finding);
    if (m === null || d.status === 'rejected') continue; // a rejected row fixes nothing: its link neither blocks nor counts
    const f = read.findings.find((x) => x.id === Number(m[1]));
    const row = `Deviations row ${d.n} fixes finding #${m[1]}`;
    if (f === undefined) add(`${slug}-implementation-plan.md`, d.line + 1, 'deviation-finding', `${row}, and the item has no such finding that is read (burhan finding list ${slug})`);
    else if (f.decision === '') add(`${slug}-implementation-plan.md`, d.line + 1, 'deviation-finding', `${row} (${f.file}:${f.line}), which has no decision: the owner decides it, and the decision that fits is fixed deviation:${d.n} (burhan finding list ${slug} puts the question)`, 'finish');
    else if (f.decision === 'fixed' && FIXED.exec(f.pointer)?.slice(1, 3).join(' ') !== `deviation ${d.n}`) add(`${slug}-implementation-plan.md`, d.line + 1, 'deviation-finding', `${row} (${f.file}:${f.line}), but that finding is decided ${f.decision} (${f.pointer.slice(0, 40)}), not fixed by deviation ${d.n}: the owner's decision and the row disagree; ${d.status === 'open' ? `the row is open, so the owner's rejection clears it: burhan deviation resolve ${slug} ${d.n} --rejected --by <owner's name>` : 'ask the owner which one stands'}`, 'finish');
  }
  for (const f of read.findings) {
    if (f.decision === '') { add(f.file, f.line, 'finding-undecided', `finding #${f.id} (${f.severity}, ${f.where}) has no decision: the owner decides it (burhan finding list ${slug} puts the question)`, f.kind === 'review' ? 'finish' : 'qc'); continue; }
    const why = pointerProblem(f, devs, planUnits, plan !== null, o);
    if (why !== null) add(f.file, f.line, 'finding-pointer', `finding #${f.id} is decided ${f.decision} but ${why}`);
  }
}

/** Why a decision's pointer does not hold, or null when it does: a sub-unit of the plan, an approved or applied Deviations row, a discovery file that exists. */
function pointerProblem(f: Finding, devs: ReturnType<typeof deviations>, planUnits: number[], hasPlan: boolean, o: AuditOptions): string | null {
  if (f.decision === 'fixed') {
    const m = FIXED.exec(f.pointer);
    if (m === null) return `its pointer "${f.pointer.slice(0, 60)}" is not "unit <N>" or "deviation <n>": the row was not written by burhan finding decide; put the decision right with the owner's words`;
    if (!hasPlan) return 'the item has no implementation plan to point into';
    const n = Number(m[2]);
    if (m[1] === 'unit') return planUnits.includes(n) ? null : `the plan has no Sub-unit ${n}`;
    const row = devs.find((d) => d.n === n);
    if (row === undefined) return `the plan's Deviations table has no row ${n}`;
    return row.status === 'approved' || row.status === 'applied' ? null : `Deviations row ${n} is ${row.status || 'without a status'}, not approved or applied`;
  }
  if (f.decision === 'discovery') {
    const m = DISCOVERY.exec(f.pointer);
    if (m === null) return `its pointer "${f.pointer.slice(0, 60)}" is not the name of a discovery file`;
    if (o.discoveryDir !== null && !isFile(join(o.discoveryDir, m[1]!))) return `the discovery file ${m[1]} does not exist in the discovery folder: write it, or let the owner decide the finding again`;
  }
  return null;
}

/** A line that says which changes were read, with a label of the allow-list's own (DIFF_LABELS). */
const saysDiff = (l: string): boolean => DIFF_LABELS.some((label) => {
  for (let k = l.indexOf(`${label}:`); k !== -1; k = l.indexOf(`${label}:`, k + 1)) if (k === 0 || !/\p{L}/u.test(l[k - 1]!)) return true;
  return false;
});

/** What a review section (heading line `heading`, ending before `end`) or a QC report (`heading` −1) lacks of its record: a Performed by line in the exact form, the changes it
 *  read (DIFF_LABELS: `Diff:` or `Diff read:`) and the checks it ran (`Checks run:`). */
function sectionRecord(dir: string, file: string, heading: number, end: number): string[] {
  const text = plain(join(dir, file));
  if (text === null) return [];
  const lines = text.split('\n');
  const inFence = fenced(lines);
  const own = lines.slice(heading + 1, end).map(clean).filter((_, i) => !inFence[heading + 1 + i]);
  const out: string[] = [];
  const by = own.find((l) => l.startsWith('- **Performed by:**') || (l.startsWith('- **Date:**') && l.includes(' · **Performed by:**')));
  if (by === undefined) out.push('has no "- **Performed by:**" line of its own: who reviewed it (<agent> · <model> · fresh subagent / other agent / human / same session)');
  else if (!performedOk(by.replace(/^.*\*\*Performed by:\*\*[ \t]*/, '').replace(/\*/g, '').trim())) out.push('has a Performed by that is not "<agent> · <model> · fresh subagent / other agent / human / same session"');
  if (!own.some(saysDiff)) out.push('does not say which changes it read: add a "- **Diff:** <commit range or working tree, and the files>" line');
  if (!own.some((l) => /(^|[^\p{L}])Checks run:/u.test(l))) out.push('does not say which checks it ran: add a "**Checks run:** <each command and its result>" line');
  return out;
}
