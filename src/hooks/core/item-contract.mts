/** The written contract for the files of a work item: text in, named faults out. Pure — no file access — so the CLI (`burhan item check`,
 *  and the commands that write these files) and the hooks ask the same question and get the same answer. It imports only its sibling
 *  `item-model.mts`: hook files are copied into projects (src/hooks/core/lib.mts). */
import { deviations, fenced, fieldLines, fieldValue, routeNeeds, rowCells, traceProblem, units as planUnits, untracedDeviations } from './item-model.mjs';
// The field reader lives in item-model.mts, so overallStatus there reads a field the way every reader here does (036 review #6).
export { fieldLines, fieldValue };

/** Written into a file by `burhan item new`; a file without it is legacy: checked as advice, never failed (AC-08). */
export const CONTRACT_VERSION = 1;

export type Kind = 'story' | 'plan' | 'build-spec' | 'review' | 'qc' | 'verification' | 'findings';
/** `when`: the step a fault waits for (item-audit.mts); a fault of the contract has none, and refuses every step. */
export interface Fault { code: string; message: string; when?: 'always' | 'finish' | 'qc' }

const ROUTE = /^(feature|bug|investigation|change|refactor|release) \/ (spike|bounded|architectural|patch)$/;
const PLAN_STATUS = ['Draft', 'Approved', 'In progress', 'Completed', 'Paused', 'Superseded'];
const BUILT_PLAN = ['Approved', 'In progress', 'Completed'];
const SUB_UNIT_STATUS = /· (⬜ Draft|🟡 Approved|🔵 In progress|🟢 Implemented|✅ Reviewed)\s*$/;
const CONTEXTS = ['fresh subagent', 'other agent', 'human', 'same session'];
/** Any line break or control character, including U+0085, U+2028 and U+2029, which a line-based reader may take for a line end. */
const CONTROL = /[\u0000-\u001f\u007f\u0085\u2028\u2029]/;

/** "<agent> · <model> · <context>": split, not matched, so a long line costs time in proportion to its length. */
export function performedOk(by: string): boolean {
  if (CONTROL.test(by)) return false;
  const parts = by.split(' · ');
  return parts.length === 3 && parts.every((p) => p.trim() !== '' && !/[<>·]/.test(p)) && CONTEXTS.includes(parts[2]!);
}

/** "Approved — <name> · YYYY-MM-DD" with a real date and a name that has a letter. */
function approvedOk(status: string): boolean {
  if (!status.startsWith('Approved — ')) return false;
  const at = status.lastIndexOf(' · ');
  if (at === -1) return false;
  const name = status.slice('Approved — '.length, at);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(status.slice(at + 3));
  return m !== null && name !== '' && !/[<·]/.test(name) && /\p{L}/u.test(name) && realDate(m[1]!, m[2]!, m[3]!);
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The value of `**Label:**` up to the next " · " (the way a decision-card line holds several fields), or null. */
function field(text: string, label: string): string | null {
  const m = new RegExp(`\\*\\*${escape(label)}:\\*\\*[ \\t]*([^·\\n]*)`).exec(text);
  return m ? m[1]!.replace(/\*/g, '').trim() : null;
}
/** The whole rest of the line, for a value that itself holds " · ". */
function fieldLine(text: string, label: string): string | null {
  const m = new RegExp(`\\*\\*${escape(label)}:\\*\\*[ \\t]*([^\\n]*)`).exec(text);
  return m ? m[1]!.replace(/\*/g, '').replace(/\r$/, '').trim() : null;
}

const statusOf = (text: string, label: string, cut = false): string | null => { const v = fieldValue(text, label, cut); return v === null ? null : v.replace(/\*/g, '').trim(); };

const realDate = (y: string, m: string, d: string): boolean => {
  const date = new Date(Date.UTC(+y, +m - 1, +d));
  return date.getUTCMonth() === +m - 1 && date.getUTCDate() === +d;
};

/** A `## ` section by its title (`## 5. Security re-read` and `## Security re-read` both match): its heading's index in the text's lines and its body, or null when absent. */
function sectionAt(text: string, title: string): { start: number; body: string } | null {
  const lines = text.split('\n');
  const head = new RegExp(`^##[ \\t]+(?:\\d+\\.[ \\t]+)?${escape(title)}[ \\t]*$`, 'i');
  const start = lines.findIndex((l) => head.test(l.replace(/\r$/, '')));
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return { start, body: rest.slice(0, end === -1 ? undefined : end).join('\n') };
}
/** The body of a `## ` section by its title, or null when absent. */
const section = (text: string, title: string): string | null => sectionAt(text, title)?.body ?? null;

// Where a fault is (036 QC #28): every fault names the line it is about; a missing part names the line where it belongs, or says it has no line.
/** Maps a line index of the text a check reads (fenced lines left out) to the file's line number (1-based). */
type At = (i: number) => number;
const atLine = (n: number, message: string): string => `line ${n}: ${message}`;
const belongs = (n: number, message: string): string => `line ${n} (the heading it belongs under): ${message}`;
export const NO_LINE = 'no line (it is not in the file)';
const noLine = (message: string): string => `${NO_LINE}: ${message}`;
/** The index of the first line of `text` that matches `re`, from `from`; -1 when none. */
function lineOf(text: string, re: RegExp, from = 0): number {
  const lines = text.split('\n');
  for (let i = from; i < lines.length; i++) if (re.test(lines[i]!.replace(/\r$/, ''))) return i;
  return -1;
}
/** The line of the field `**<label>:**` as field() and fieldLine() find it (the first one, anywhere on a line); -1 when none. */
const fieldIndex = (text: string, label: string): number => lineOf(text, new RegExp(`\\*\\*${escape(label)}:\\*\\*`));
/** A message at the field's line, or with no line when the text has no such field. */
const atField = (text: string, at: At, index: number, message: string): string => (index === -1 ? noLine(message) : atLine(at(index), message));

/** What kind of item file a project-relative path is, by its name. */
export function kindOf(file: string): Kind | null {
  const f = file.replace(/\\/g, '/');
  const inReviews = /(^|\/)reviews\/[^/]+$/.test(f);
  if (inReviews) {
    if (/-qc(-r\d+)?\.md$/.test(f)) return 'qc';
    if (/-verification\.md$/.test(f)) return 'verification';
    if (/-review\.md$/.test(f)) return 'review';
    return null;
  }
  if (/-implementation-plan\.md$/.test(f)) return 'plan';
  if (/-build-spec\.md$/.test(f)) return 'build-spec';
  if (/-story\.md$/.test(f)) return 'story';
  if (/-findings\.md$/.test(f)) return 'findings';
  return null;
}

/** Is the story's Status exactly "Approved — <name> · YYYY-MM-DD"? */
export function storyIsApproved(text: string): boolean {
  const status = statusOf(text, 'Status');
  return status !== null && approvedOk(status);
}

/** One row of the story's open-questions table. `material` is the Material cell without bold, in lower case ("yes", "no", or what was written); `answer` the Answer cell;
 *  `cells` the row's cell count and `header` the width of the table's first row, its header whatever its first cell (the row's own count for a row read the older way); `table` is false for a row read the older way, with no
 *  "## Open questions" heading (its columns are not known, so only `openMaterial` reads it); `stray` marks a row that starts "| Q-" outside that table. `line` is 0-based. */
export interface Question { id: string; line: number; cells: number; header: number; material: string; answer: string; table: boolean; stray: boolean }

/** The rows of the story's open-questions table: the table under the "## Open questions" heading, outside code fences, whatever its ids are, and every row that starts
 *  "| Q-" anywhere else (`stray`, read the older way); a story with no such heading (an older one) has only its "| Q-" rows. Each row is read, never skipped: the caller judges it. */
export function storyQuestions(story: string): Question[] {
  const lines = story.split('\n').map((l) => l.replace(/\r$/, ''));
  const inFence = fenced(lines);
  const start = lines.findIndex((l, i) => !inFence[i] && /^##[ \t]+(?:\d+\.[ \t]+)?Open questions\b/i.test(l));
  const out: Question[] = [];
  const older = (from: number, to: number, stray: boolean): void => {
    for (let i = from; i < to; i++) { const c = !inFence[i] && /^\|[ \t]*Q-/.test(lines[i]!) ? rowCells(lines[i]!) : null; if (c) out.push({ id: c[0] ?? '', line: i, cells: c.length, header: c.length, material: (c[2] ?? '').replace(/\*/g, '').trim().toLowerCase(), answer: (c[4] ?? '').trim(), table: false, stray }); }
  };
  if (start === -1) { older(0, lines.length, false); return out; }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (!inFence[i] && /^## /.test(lines[i]!)) { end = i; break; }
  older(0, start, true);
  let header: string[] | null = null;
  for (let i = start + 1; i < end; i++) {
    const c = inFence[i] ? null : rowCells(lines[i]!);
    if (c === null || c.every((x) => /^:?-+:?$/.test(x) || x === '')) continue;
    if (header === null) { header = c; continue; } // the table's first row is its header, whatever its first cell (`ID`, `#`): its width and columns are what every row is read against
    const m = Math.max(0, header.findIndex((h) => /^material/i.test(h)));
    const a = Math.max(0, header.findIndex((h) => /^answer/i.test(h)));
    out.push({ id: c[0] ?? '', line: i, cells: c.length, header: header.length, material: (c[m] ?? '').replace(/\*/g, '').trim().toLowerCase(), answer: (c[a] ?? '').trim(), table: true, stray: false });
  }
  older(end, lines.length, true);
  return out;
}

/** The ids of the story's material questions that have no answer. A Material cell of `yes` counts in any case and in bold (`**Yes**`). */
export const openMaterial = (story: string): string[] => storyQuestions(story).filter((q) => q.material === 'yes' && q.answer === '').map((q) => q.id);

/** The marker is a line of its own: "- **Contract:** 1". A mention in prose, or the line inside a code block, is not the marker. */
export function hasContractMarker(text: string): boolean {
  const lines = text.split('\n');
  const inFence = fenced(lines);
  return lines.some((l, i) => !inFence[i] && /^- \*\*Contract:\*\*[ \t]*1(?![\w.-])/.test(l.replace(/\r$/, '')));
}

function routeFault(text: string, at: At): { faults: Fault[]; scope: string | null; route: string } {
  const route = field(text, 'Route');
  const m = route === null ? null : ROUTE.exec(route);
  if (m) return { faults: [], scope: m[2]!, route: `${m[1]} / ${m[2]}` };
  return { faults: [{ code: 'route-invalid', message: atField(text, at, fieldIndex(text, 'Route'), '**Route:** is missing or not exactly "<type> / <scope>" (for example "feature / architectural")') }], scope: null, route: '' };
}

/** A sub-unit's reason to be separate (phases/stage-plan.md · Sub-units): A1, A2 or A3, or a comma list of them ("A1, A3"). */
const WHY_SEPARATE = /^A[123](?:[ \t]*,[ \t]*A[123])*$/;
/** A whole template placeholder in the reason is left to `approve`, which refuses every placeholder; any other value must pass WHY_SEPARATE. */
const PLACEHOLDER = /^<[^<>]*>$/;
/** The most sub-units an item has without the written reason line (keep in step with "More than 6 because" below and in the kit text). */
const SUB_UNIT_CAP = 6;

/** The sub-unit rule over the text of "Sub-unit breakdown": every "### Sub-unit N" has a "- **Why separate:** A1|A2|A3" line, and more than SUB_UNIT_CAP of them
 *  need a "- **More than 6 because:** <reason>" line. It judges the form, never whether an A-claim is true. One pass over the lines, like the Covers pass. */
function subUnitRuleFaults(breakdown: string, head: number, at: At): Fault[] {
  const out: Fault[] = [];
  let count = 0;
  let reason = false;
  let current: string | null = null;
  let currentAt = -1;
  let why: string | null = null;
  let whyAt = -1;
  const flush = (): void => {
    if (current === null) return;
    const n = /^### Sub-unit\s+(\d+)/.exec(current)?.[1];
    const label = n === undefined ? current.replace(/ · .*$/, '') : `Sub-unit ${n}`;
    if (why === null) out.push({ code: 'plan-subunit-why', message: belongs(at(currentAt), `${label} has no "- **Why separate:** A1, A2 or A3" line`) });
    else if (!PLACEHOLDER.test(why) && !WHY_SEPARATE.test(why)) out.push({ code: 'plan-subunit-why', message: atLine(at(whyAt), `${label}: "Why separate: ${why}" is not A1, A2 or A3 (a list such as "A1, A3" is fine)`) });
  };
  breakdown.split('\n').forEach((raw, k) => {
    const l = raw.replace(/\r$/, '');
    const i = head + 1 + k;
    if (/^### Sub-unit\b/.test(l)) { flush(); current = l; currentAt = i; why = null; count++; }
    else if (/^###? /.test(l)) { flush(); current = null; }
    else if (/^- \*\*More than 6 because:\*\*[ \t]*\S/.test(l)) reason = true;
    else if (current !== null) { const m = /^- \*\*Why separate:\*\*[ \t]*(.*?)[ \t]*$/.exec(l); if (m) { why = m[1]!; whyAt = i; } }
  });
  flush();
  if (count > SUB_UNIT_CAP && !reason) out.push({ code: 'plan-subunit-cap', message: belongs(at(head), `${count} sub-units: more than ${SUB_UNIT_CAP} need a "- **More than 6 because:** <reason>" line in the sub-unit breakdown`) });
  return out;
}

function checkPlan(text: string, at: At): Fault[] {
  const out: Fault[] = [];
  const route = routeFault(text, at);
  out.push(...route.faults);

  const overall = statusOf(text, 'Overall status', true);
  if (overall === null) {
    const status = field(text, 'Status');
    out.push({ code: 'plan-overall-status-missing', message: status !== null
      ? atLine(at(fieldIndex(text, 'Status')), 'found `**Status:**`, expected `**Overall status:**` — the hooks and `burhan status` read only the second label')
      : noLine('`**Overall status:**` is missing (Draft, Approved, In progress, Completed, Paused or Superseded)') });
  } else if (!PLAN_STATUS.includes(overall)) {
    out.push({ code: 'plan-overall-status-invalid', message: atLine(at(fieldLines(text, 'Overall status')[0]!), `\`**Overall status:** ${overall}\` is not one of ${PLAN_STATUS.join(', ')}`) });
  }

  const storyRoute = route.route !== '' && routeNeeds(route.route).story;
  const needed = ['Gate checklist', 'Sub-unit breakdown', 'Executor rules', 'Deviations', ...(storyRoute ? ['AC coverage'] : []), ...(route.scope === 'architectural' ? ['Security re-read', 'Verification steps', 'Limitations', 'Knowledge review'] : [])];
  for (const title of needed) {
    if (section(text, title) === null) out.push({ code: 'plan-section-missing', message: noLine(`section missing: "## ${title}"${route.scope === 'architectural' ? ' (an architectural plan needs it)' : ''}`) });
  }

  const found = sectionAt(text, 'Sub-unit breakdown');
  if (found !== null) {
    const { start, body: breakdown } = found;
    const headings = breakdown.split('\n').map((l, k) => ({ l: l.replace(/\r$/, ''), i: start + 1 + k })).filter((h) => /^### Sub-unit\b/.test(h.l));
    if (headings.length === 0) out.push({ code: 'plan-no-subunits', message: belongs(at(start), 'the sub-unit breakdown has no "### Sub-unit N — name · <status>" heading') });
    for (const h of headings) {
      if (!SUB_UNIT_STATUS.test(h.l)) out.push({ code: 'plan-subunit-status', message: atLine(at(h.i), `a sub-unit heading has no status from the ladder (⬜ Draft, 🟡 Approved, 🔵 In progress, 🟢 Implemented, ✅ Reviewed): "${h.l}"`) });
    }
    if (storyRoute) {
      // each sub-unit says which ACs it covers: a "**Covers:**" line before the next heading (one pass over the lines)
      let current: string | null = null;
      let currentAt = -1;
      let has = false;
      const flush = (): void => { if (current !== null && !has) out.push({ code: 'plan-subunit-covers', message: belongs(at(currentAt), `${current.replace(/ · .*$/, '')} has no "- **Covers:** AC-…" line`) }); };
      breakdown.split('\n').forEach((raw, k) => {
        const l = raw.replace(/\r$/, '');
        if (/^### Sub-unit\b/.test(l)) { flush(); current = l; currentAt = start + 1 + k; has = false; }
        else if (/^###? /.test(l)) { flush(); current = null; }
        else if (current !== null && /^- \*\*Covers:\*\*[ \t]*\S/.test(l)) has = true;
      });
      flush();
    }
    out.push(...subUnitRuleFaults(breakdown, start, at));
  }

  const seen = new Set<number>();
  for (const d of deviations(text)) {
    const n = at(d.line);
    if (seen.has(d.n)) out.push({ code: 'deviation-duplicate', message: atLine(n, `Deviations row number ${d.n} is used twice: the rows are numbered once, in order`) });
    seen.add(d.n);
    if (!['open', 'approved', 'rejected', 'applied'].includes(d.status)) out.push({ code: 'deviation-status', message: atLine(n, `Deviations row ${d.n}: status "${d.status}" is not open, approved, rejected or applied`) });
    else if (d.unit < 0 || d.what === '' || d.where === '' || d.output === '' || (d.status !== 'open' && d.decision === '')) out.push({ code: 'deviation-incomplete', message: atLine(n, `Deviations row ${d.n} has an empty field (sub-unit, what, where, output${d.status === 'open' ? '' : ', decision'})`) });
    if (d.status === 'open') out.push({ code: 'deviation-open', message: atLine(n, `Deviations row ${d.n} (sub-unit ${d.unit}) is open: STOP and ask the owner — ${d.what}`) });
  }

  // The trace of an approved row is asked for when the work is over: every sub-unit Reviewed (and there is one), or the plan Completed. Before that it would nag between the approval and the carrying out.
  const built = planUnits(text);
  if (overall === 'Completed' || (built.length > 0 && built.every((u) => u.rung === 4))) {
    for (const d of untracedDeviations(text)) out.push({ code: 'deviation-untraced', message: atLine(at(d.line), traceProblem(d, '<slug>')) });
  }

  const gateAt = sectionAt(text, 'Gate checklist');
  if (gateAt !== null) {
    const gates = gateAt.body;
    if (!/^[ \t]*- \[[ xX]\]/m.test(gates)) out.push({ code: 'plan-gate-checklist-empty', message: belongs(at(gateAt.start), 'the gate checklist has no "- [ ]" or "- [x]" line') });
    else if (overall !== null && BUILT_PLAN.includes(overall) && /^[ \t]*- \[ \][ \t]+Plan approved/im.test(gates)) {
      out.push({ code: 'plan-gate-unticked', message: atLine(at(lineOf(text, /^[ \t]*- \[ \][ \t]+Plan approved/i, gateAt.start + 1)), `the plan is ${overall} but the gate "Plan approved" is not ticked`) });
    }
  }
  return out;
}

function checkStory(text: string, at: At): Fault[] {
  const out: Fault[] = [];
  out.push(...routeFault(text, at).faults);
  const status = statusOf(text, 'Status');
  const statusAt = (message: string): string => atLine(at(fieldLines(text, 'Status')[0]!), message);
  if (status === null) out.push({ code: 'story-status-missing', message: noLine('`**Status:**` is missing (Draft, or Approved — <name> · YYYY-MM-DD)') });
  else if (status.startsWith('Approved')) {
    if (!approvedOk(status)) out.push({ code: 'story-approval-form', message: statusAt(`an approved story says who and when in the exact form "Approved — <name> · YYYY-MM-DD", not "${status}"`) });
  } else if (status !== 'Draft') out.push({ code: 'story-status-invalid', message: statusAt(`\`**Status:** ${status}\` is not Draft or Approved`) });
  if (!/^\|[ \t]*AC-\d+[ \t]*\|/m.test(text)) out.push({ code: 'story-no-acceptance-criteria', message: noLine('no acceptance criterion row (a table row starting "| AC-01 |")') });
  return out;
}

function checkPerformed(text: string, at: At): Fault[] {
  // Only a line that is the field: `- **Performed by:** …`, or the review header `- **Date:** … · **Performed by:** …`; a finding that quotes the label is not one.
  const lines = text.split('\n').map((l, i) => ({ l, i })).filter(({ l }) => l.startsWith('- **Performed by:**') || (l.startsWith('- **Date:**') && l.includes(' · **Performed by:**')));
  if (lines.length === 0) return [{ code: 'performed-by-missing', message: noLine('`**Performed by:**` is missing (<agent> · <model> · fresh subagent / other agent / human / same session)') }];
  const out: Fault[] = [];
  for (const { l: line, i } of lines) {
    const by = line.replace(/^.*\*\*Performed by:\*\*[ \t]*/, '').replace(/[*\r]/g, '').trim();
    if (!performedOk(by)) out.push({ code: 'performed-by-form', message: atLine(at(i), `Performed by is not "<agent> · <model> · fresh subagent / other agent / human / same session": "${by}"`) });
  }
  return out;
}

function checkQc(text: string, at: At): Fault[] {
  const out = checkPerformed(text, at);
  const verdict = fieldLine(text, 'Verdict') ?? '';
  // the unfilled template value "PASS | FAIL — N issues" is no verdict, and neither is "PASSWORD"
  if (verdict.includes(' | ') || !/^(PASS|FAIL)(?![A-Za-z0-9_])/.test(verdict)) out.push({ code: 'qc-verdict-missing', message: atField(text, at, fieldIndex(text, 'Verdict'), '`**Verdict:**` is missing, still the template value, or does not start with PASS or FAIL') });
  return out;
}

function checkFindings(text: string, at: At): Fault[] {
  const out = routeFault(text, at).faults;
  const status = statusOf(text, 'Status', true);
  if (status === null || !['In progress', 'Concluded'].some((s) => status.startsWith(s))) out.push({ code: 'findings-status-invalid', message: atField(text, at, fieldLines(text, 'Status')[0] ?? -1, '`**Status:**` is missing or not In progress / Concluded') });
  return out;
}

// ---- the build spec: the code per sub-unit ---------------------------------------------------------------------------------------
const SPEC_PARTS: Array<{ name: string; titles: RegExp }> = [
  { name: 'Files', titles: /^### Files\b/i }, { name: 'Test', titles: /^### Test\b/i }, { name: 'RED', titles: /^### RED\b/i },
  { name: 'Implementation (or Edit)', titles: /^### (Implementation|Edit)\b/i }, { name: 'GREEN', titles: /^### GREEN\b/i },
  { name: 'Lint', titles: /^### Lint\b/i }, { name: 'Interfaces', titles: /^### Interfaces\b/i },
];

interface SpecUnit { n: number; line: number; parts: Array<{ title: string; line: number; body: string[] }> }
/** The sub-unit sections of a spec ("## Sub-unit N") and their "###" parts; headings inside a code block are not read. */
function specUnits(text: string): SpecUnit[] {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  const inFence = fenced(lines);
  const out: SpecUnit[] = [];
  for (let i = 0; i < lines.length; i++) {
    const h = !inFence[i] ? /^## Sub-unit (\d+)\b/.exec(lines[i]!) : null;
    if (!h) continue;
    const unit: SpecUnit = { n: Number(h[1]), line: i + 1, parts: [] };
    for (let j = i + 1; j < lines.length && !(!inFence[j] && /^## /.test(lines[j]!)); j++) {
      if (!inFence[j] && /^### /.test(lines[j]!)) unit.parts.push({ title: lines[j]!, line: j + 1, body: [] });
      else unit.parts[unit.parts.length - 1]?.body.push(lines[j]!);
    }
    out.push(unit);
  }
  return out;
}

function checkSpec(text: string): Fault[] {
  const out: Fault[] = [];
  if (section(unfenced(text), 'Not verified') === null) out.push({ code: 'spec-section-missing', message: noLine('section missing: "## Not verified" (what the planner could not check; "None." when everything was read)') });
  const all = specUnits(text);
  if (all.length === 0) { out.push({ code: 'spec-no-subunits', message: noLine('the spec has no "## Sub-unit N — name" section') }); return out; }
  for (const u of all) {
    const found = SPEC_PARTS.map((p) => ({ p, part: u.parts.find((x) => p.titles.test(x.title)) }));
    const missing = found.filter((f) => f.part === undefined).map((f) => f.p.name);
    for (const name of missing) out.push({ code: 'spec-part-missing', message: belongs(u.line, `Sub-unit ${u.n} has no "### ${name}" part`) });
    for (const f of found) {
      if (f.part === undefined) continue;
      const body = f.part.body.join('\n');
      if ((f.p.name === 'Test' || f.p.name.startsWith('Implementation')) && !/^[ \t]*(```|~~~)/m.test(body)) out.push({ code: 'spec-code-missing', message: atLine(f.part.line, `Sub-unit ${u.n}: "${f.p.name}" has no code block (the complete code goes in a fenced block)`) });
      const lacks: string[] = [];
      if (['RED', 'GREEN', 'Lint'].includes(f.p.name) && !/\*\*Command:\*\*/.test(body)) lacks.push('**Command:**');
      if (['RED', 'GREEN'].includes(f.p.name) && !/\*\*Expected output:\*\*/.test(body)) lacks.push('**Expected output:**');
      if (lacks.length > 0) out.push({ code: 'spec-part-incomplete', message: atLine(f.part.line, `Sub-unit ${u.n}: "${f.p.name}" lacks ${lacks.join(' and ')}`) });
    }
  }
  return out;
}

// ---- checks that read more than one file ----------------------------------------------------------------------------------------
/** The table rows of a body, each with its index among the body's lines. */
const rows = (body: string): Array<{ cells: string[]; k: number }> => body.split('\n').map((l, k) => ({ l, k })).filter(({ l }) => /^\|/.test(l.trim())).map(({ l, k }) => ({ cells: l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()), k }));

/** The AC numbers a cell names: `AC-01`, `AC-1`, `**AC-01**`, several in a row, or a range (`AC-01 to AC-04`, `AC-01–AC-04`). */
function acNumbers(cell: string): number[] {
  const text = cell.replace(/\*/g, '');
  const out: number[] = [];
  const spans: Array<[number, number]> = [];
  for (const m of text.matchAll(/AC-(\d+)\s*(?:to|–|—|\.\.|-)\s*(?:AC-)?(\d+)/gi)) {
    const from = Number(m[1]); const to = Number(m[2]);
    for (let n = from; n <= to && n - from < 1000; n++) out.push(n);
    spans.push([m.index!, m.index! + m[0].length]);
  }
  for (const m of text.matchAll(/AC-(\d+)/gi)) if (!spans.some(([s, e]) => m.index! >= s && m.index! < e)) out.push(Number(m[1]));
  return out;
}

/** The AC ids of a story's acceptance-criteria table, as written, with their numbers. */
function storyAcs(story: string): Array<{ label: string; n: number; line: number }> {
  const lines = story.split('\n');
  const inFence = fenced(lines);
  const out: Array<{ label: string; n: number; line: number }> = [];
  lines.forEach((l, i) => { const m = !inFence[i] ? /^\|[ \t]*\**(AC-(\d+))\**[ \t]*\|/.exec(l) : null; if (m) out.push({ label: m[1]!, n: Number(m[2]), line: i + 1 }); });
  return out;
}

const COVERAGE_SHAPE = 'columns: AC | Sub-unit | Test (file → test name); several ACs or a range may share a row';

/** Story against the plan's coverage table, and the plan's sub-units against the spec's: faults none of the single-file checks can see. */
export function crossCheck(files: { story: string | null; plan: string; spec: string | null }): Fault[] {
  const out: Fault[] = [];
  const { text: planText, at } = unfence(files.plan);
  const planned = planUnits(files.plan);
  const unitNumbers = planned.map((u) => u.n);
  const coverage = sectionAt(planText, 'AC coverage');
  if (files.story !== null && coverage !== null) {
    const table = rows(coverage.body).map((r) => ({ ...r, acs: acNumbers(r.cells[0] ?? '') })).filter((r) => r.acs.length > 0);
    const covered = new Set(table.flatMap((r) => r.acs));
    for (const ac of storyAcs(files.story)) if (!covered.has(ac.n)) out.push({ code: 'cover-ac-missing', message: belongs(at(coverage.start), `${ac.label} of the story (story line ${ac.line}) is not in the plan's "AC coverage" table (${COVERAGE_SHAPE})`) });
    for (const r of table) {
      const label = `AC-${String(r.acs[0]).padStart(2, '0')}`;
      const n = at(coverage.start + 1 + r.k);
      if (r.cells.slice(2).join('').trim() === '') out.push({ code: 'cover-no-test', message: atLine(n, `${label} is in the coverage table with no test (file → test name)`) });
      const named = (r.cells[1] ?? '').match(/\d+/g)?.map(Number) ?? [];
      if (named.length === 0 || named.some((x) => !unitNumbers.includes(x))) out.push({ code: 'cover-unit-unknown', message: atLine(n, `${label} is covered by "${r.cells[1] ?? ''}", which is not a sub-unit of the plan (${COVERAGE_SHAPE})`) });
    }
  }
  if (files.spec !== null) {
    const inSpec = specUnits(files.spec);
    const specNumbers = inSpec.map((u) => u.n);
    for (const u of planned) if (!specNumbers.includes(u.n)) out.push({ code: 'cross-unit-no-spec', message: atLine(u.line + 1, `Sub-unit ${u.n} of the plan has no section in the build spec`) });
    for (const u of inSpec) if (!unitNumbers.includes(u.n)) out.push({ code: 'cross-spec-no-unit', message: `build spec line ${u.line}: Sub-unit ${u.n} of the build spec is not a sub-unit of the plan` });
  }
  return out;
}

/** The text without fenced code blocks (a heading or a label shown as an example in a fence is not part of the file's shape), and the map from its line indexes to the file's line numbers. */
function unfence(original: string): { text: string; at: At } {
  const lines = original.split('\n');
  const flags = fenced(lines);
  const kept = lines.map((_, i) => i).filter((i) => !flags[i]);
  return { text: kept.map((i) => lines[i]!).join('\n'), at: (i) => (kept[i] ?? lines.length - 1) + 1 };
}
const unfenced = (text: string): string => unfence(text).text;

/** Every fault the contract finds in one file's text, in a stable order; none means the file follows it. Each message starts with the line it is about (036 QC #28). */
export function checkText(kind: Kind, original: string): Fault[] {
  const { text, at } = unfence(original);
  switch (kind) {
    case 'build-spec': return checkSpec(original);
    case 'plan': return checkPlan(text, at);
    case 'story': return checkStory(text, at);
    case 'review': case 'verification': return checkPerformed(text, at);
    case 'qc': return checkQc(text, at);
    case 'findings': return checkFindings(text, at);
  }
}
