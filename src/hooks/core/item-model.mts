import { createHash } from 'node:crypto';
/** What a plan says, read the one way: its status, its sub-units and their ladder, its route. Pure — no file access, no imports — so the CLI commands
 *  (src/lib/item-*.ts) and the hooks read a plan the same way. Hook files are copied into projects, which is why this is not in src/lib. */

export const RUNGS = [['⬜', 'Draft'], ['🟡', 'Approved'], ['🔵', 'In progress'], ['🟢', 'Implemented'], ['✅', 'Reviewed']] as const;
const RUNG_TAIL = /· (⬜ Draft|🟡 Approved|🔵 In progress|🟢 Implemented|✅ Reviewed)\s*$/;

export interface Unit { n: number; line: number; rung: number }

/** Per line: is it inside a fenced code block (a fence line itself counts as inside)? A block opens with three or more backticks or tildes and
 *  closes with the same kind of fence at least as long, so a 4-backtick block may hold a 3-backtick one. As in CommonMark, a fence line has at most three
 *  spaces before its marker: a line indented four spaces or a tab never opens or closes a block (036 QC r4 #54). */
export function fenced(lines: string[]): boolean[] {
  const out = lines.map(() => false);
  for (const b of fenceBlocks(lines)) for (let i = b.open; i <= (b.close === -1 ? lines.length - 1 : b.close); i++) out[i] = true;
  return out;
}

/** The fenced code blocks of a text as fenced() reads them (0-based lines): the opening line and the closing one, -1 when the block is never closed (it runs to the end). */
export function fenceBlocks(lines: string[]): Array<{ open: number; close: number }> {
  const out: Array<{ open: number; close: number }> = [];
  let kind = '';
  let size = 0;
  lines.forEach((raw, i) => {
    const l = raw.replace(/\r$/, '');
    if (kind === '') {
      const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(l);
      if (m === null || (m[1]![0] === '`' && m[2]!.includes('`'))) return;
      kind = m[1]![0]!;
      size = m[1]!.length;
      out.push({ open: i, close: -1 });
      return;
    }
    const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(l);
    if (close !== null && close[1]![0] === kind && close[1]!.length >= size) { kind = ''; size = 0; out[out.length - 1]!.close = i; }
  });
  return out;
}

/** Where the field `**<label>:**` starts on a line, or -1: a field line starts `- **<label>:**`, and a decision-card line (`- **A:** … · **<label>:** …`) holds it after " · ".
 *  A label in prose, in a table or in a code fence is not the field. */
function fieldAt(line: string, label: string): number {
  if (line.startsWith(`- **${label}:**`)) return 2;
  const at = line.startsWith('- **') ? line.indexOf(` · **${label}:**`) : -1;
  return at === -1 ? -1 : at + 3;
}
/** Every line (0-based) that holds the field `**<label>:**` (fieldAt), outside a code fence. */
export function fieldLines(text: string, label: string): number[] {
  const lines = text.split('\n');
  const inFence = fenced(lines);
  const out: number[] = [];
  lines.forEach((l, i) => { if (!inFence[i] && fieldAt(l, label) !== -1) out.push(i); });
  return out;
}
/** The value of the first field `**<label>:**` (fieldLines): the rest of the line, or with `cut` only up to " · " (a decision-card line holds several fields); bold marks are kept,
 *  the caller strips them. null when there is none. Status lines are read only this way (036 AC-10). */
export function fieldValue(text: string, label: string, cut = false): string | null {
  const at = fieldLines(text, label)[0];
  if (at === undefined) return null;
  const line = text.split('\n')[at]!.replace(/\r$/, '');
  const rest = line.slice(fieldAt(line, label) + `**${label}:**`.length);
  return (cut ? rest.split(' · ')[0]! : rest).trim();
}
/** The plan's Overall status, or null: the field read as every field is (fieldValue), on its own line or after " · " on a decision-card line, never in prose or a code fence. */
export function overallStatus(plan: string): string | null {
  const v = fieldValue(plan, 'Overall status', true);
  return v === null ? null : v.replace(/\*/g, '').trim();
}

/** The routes the routing matrix allows (WORKFLOW §3): a spike is only a bug's or an investigation's; the patch lane is only a change's, a bug's or a refactor's. */
const SCOPES: Record<string, string[]> = {
  feature: ['bounded', 'architectural'], bug: ['spike', 'bounded', 'architectural', 'patch'], investigation: ['spike', 'bounded', 'architectural'],
  change: ['bounded', 'architectural', 'patch'], refactor: ['bounded', 'architectural', 'patch'], release: ['bounded', 'architectural'],
};
export const routeAllowed = (route: string): boolean => { const [type = '', scope = ''] = route.split(' / '); return Object.prototype.hasOwnProperty.call(SCOPES, type) && SCOPES[type]!.includes(scope); };

/** Every "### Sub-unit N" heading with the rung its status is on (-1 when the status is not on the ladder); headings in a code fence are not read. */
export function units(plan: string): Unit[] {
  const out: Unit[] = [];
  const lines = plan.split('\n');
  const inFence = fenced(lines);
  lines.forEach((l, line) => {
    const m = /^### Sub-unit (\d+)\b/.exec(l);
    if (!m || inFence[line]) return;
    const tail = RUNG_TAIL.exec(l.replace(/\r$/, ''));
    out.push({ n: Number(m[1]), line, rung: tail ? RUNGS.findIndex(([, word]) => tail[1]!.endsWith(word)) : -1 });
  });
  return out;
}

/** The plan's sub-unit count, read from its decision-card line `- **Sub-units:** N — <names>` (036 Deviations rows 67-68): `lines` every such line (0-based, fieldLines),
 *  `n` the leading number of the first one's value, or null when it does not start with one; `placeholder` when that value is still the template's `<N — names>`. */
export function subunitCount(plan: string): { lines: number[]; n: number | null; placeholder: boolean } {
  const value = fieldValue(plan, 'Sub-units') ?? '';
  const m = /^(\d+)\b/.exec(value);
  return { lines: fieldLines(plan, 'Sub-units'), n: m ? Number(m[1]) : null, placeholder: value === '<N — names>' };
}

/** The sub-unit numbers a review heading names: `Sub-unit 3`, a group `Sub-units 1–3` or `Sub-units 5, 7` (the form of kit/templates/review.md). */
export function reviewHeadingUnits(line: string): number[] {
  const m = /^#{2,4}[ \t].*?Sub-units?[ \t]+(\d[\d,\s–-]{0,200})/.exec(line);
  if (!m) return [];
  const out: number[] = [];
  for (const tok of m[1]!.split(',')) {
    const t = tok.trim().replace(/[\s–-]+$/, '');
    const r = /^(\d+)\s*[–-]\s*(\d+)$/.exec(t);
    if (r) { const a = Number(r[1]); const b = Number(r[2]); for (let n = a; n <= b && n - a < 1000; n++) out.push(n); }
    else if (/^\d+$/.test(t)) out.push(Number(t));
  }
  return out;
}

/** The heading line with its status replaced by the rung's; a trailing CR is kept. */
export const withRung = (heading: string, rung: number): string =>
  heading.replace(RUNG_TAIL, `· ${RUNGS[rung]![0]} ${RUNGS[rung]![1]}`) + (heading.endsWith('\r') ? '\r' : '');

/** The route ("<type> / <scope>") a text states exactly, or ''. */
export function planRoute(text: string): string {
  const m = /^- \*\*Route:\*\*[ \t]*(feature|bug|investigation|change|refactor|release) \/ (spike|bounded|architectural|patch)/m.exec(text);
  return m ? `${m[1]} / ${m[2]}` : '';
}

/** The text with the value of the first real (not fenced) `- **Label:** value` line replaced; null when there is none. The value is taken as it is:
 *  no replacement pattern is expanded, and a CR at the end of the line is kept. */
export function setFieldLine(text: string, label: string, value: string): string | null {
  const lines = text.split('\n');
  const inFence = fenced(lines);
  const head = `- **${label}:**`;
  const at = lines.findIndex((l, i) => !inFence[i] && l.startsWith(head));
  if (at === -1) return null;
  lines[at] = `${head} ${value}${lines[at]!.endsWith('\r') ? '\r' : ''}`;
  return lines.join('\n');
}

/** What a route needs of the plan's gate checklist (WORKFLOW §3): a story, QC, a knowledge review. A route that is not exact needs everything:
 *  never "nothing" by guess. */
export function routeNeeds(route: string): { story: boolean; qc: boolean; knowledge: boolean } {
  if (!/^(feature|bug|investigation|change|refactor|release) \/ (spike|bounded|architectural|patch)$/.test(route)) return { story: true, qc: true, knowledge: true };
  const [type = '', scope = ''] = route.split(' / ');
  const story = ['feature', 'bug', 'change'].includes(type) && scope !== 'spike' && scope !== 'patch';
  const qc = type === 'feature' ? scope !== 'spike' : (type === 'bug' || type === 'change') ? scope === 'architectural' : false;
  const knowledge = type === 'feature' ? scope !== 'spike' : (type === 'bug' || type === 'change') ? scope !== 'spike' : type === 'refactor' ? scope === 'architectural' : false;
  return { story, qc, knowledge };
}

/** The plan's Gate checklist, one table (the only place that says which gates a route has). Each line starts with the words
 *  `gate tick` and `item finish` match on (`key`); `<slug>` is filled by the caller. `null` for a route that is not exact: the caller keeps the full list. */
const GATE_TABLE: Array<{ text: string; key: RegExp; when: (t: string, s: string, n: { story: boolean; qc: boolean; knowledge: boolean }) => boolean }> = [
  { text: 'Route stated (type / scope / reason) and the gates it requires known (WORKFLOW §3)', key: /^Route stated/i, when: () => true },
  { text: 'Story approved', key: /^Story approved/i, when: (_t, _s, n) => n.story },
  { text: 'No open material question (story · Open questions)', key: /^No open material question/i, when: (_t, _s, n) => n.story },
  { text: 'Plan approved', key: /^Plan approved/i, when: () => true },
  { text: 'Plan re-validated against current code before the first sub-unit — only what `burhan changed --item <slug>` lists (or "no change since <sha>")', key: /^Plan re-validated/i, when: (t) => t !== 'release' },
  { text: 'Per sub-unit: failing test first → green (the tests that relate to the part you changed, named with the reason) → fast check; never the whole suite by default; a fix outside those tests adds the tests of the area it touches', key: /^Per sub-unit: failing test first/i, when: (t) => t !== 'release' },
  { text: 'Per sub-unit: review done → a section in `reviews/<slug>-review.md` (short or full, by risk; one section for a review group)', key: /^Per sub-unit: review done/i, when: () => true },
  { text: 'Security re-read: authorization, record-level visibility, no secrets logged or returned; access-rule changes tested for BOTH allowed and denied cases', key: /^Security re-read/i, when: () => true },
  { text: 'No open deviation: every row of the Deviations table is approved, rejected or applied (an applied row says why no decision was needed)', key: /^No open deviation/i, when: () => true },
  { text: 'Every completion claim backed by shown command output', key: /^Every completion claim/i, when: () => true },
  { text: 'Discoveries handled per phases/discoveries.md', key: /^Discoveries handled/i, when: () => true },
  { text: 'Real verification performed — asked who does it → `reviews/<slug>-verification.md`', key: /^Real verification/i, when: () => true },
  { text: 'QC / convergence passed → `reviews/<slug>-qc.md`', key: /^QC/i, when: (_t, _s, n) => n.qc },
  { text: 'Knowledge review done, or "none"', key: /^Knowledge review/i, when: (_t, _s, n) => n.knowledge },
  { text: 'Close-out in the state file', key: /^Close-out/i, when: () => true },
];

export function gatesFor(route: string): string[] | null {
  const own = requiredGates(route);
  return own === null ? null : own.map((g) => g.text);
}

/** The gates a route requires, each with the words its box starts with (`key`) and its text as `item new` writes it (`<slug>` not filled); null for a route
 *  that has no generated checklist (a spike, a patch, an investigation, or a route that is not exact). */
export function requiredGates(route: string): Array<{ text: string; key: RegExp }> | null {
  if (!/^(feature|bug|change|refactor|release) \/ (bounded|architectural)$/.test(route)) return null;
  const [type = '', scope = ''] = route.split(' / ');
  const needs = routeNeeds(route);
  return GATE_TABLE.filter((g) => g.when(type, scope, needs)).map((g) => ({ text: g.text, key: g.key }));
}

/** The gate a box's text belongs to (its key and its text as `item new` writes it), or null for a box no row of the table starts. */
export function gateOfBox(text: string): { text: string; key: RegExp } | null {
  const g = GATE_TABLE.find((x) => x.key.test(text));
  return g === undefined ? null : { text: g.text, key: g.key };
}

/** One row of the plan's Deviations table (a step that did not go as the spec said). `finding` is the ninth cell, the finding the row fixes (`#<n>`, written by
 *  `deviation add --finding`), '' for none; `cells` the row's cell count; `line` its index in the plan's lines. */
export interface Deviation { n: number; unit: number; what: string; where: string; output: string; status: string; decision: string; trace: string; finding: string; cells: number; line: number }

/** The cells of a table row: split on a pipe that is not escaped (`\|` is a pipe inside a cell). null when the line is not a table row. */
export function rowCells(line: string): string[] | null {
  const l = line.replace(/\r$/, '').trim();
  if (!l.startsWith('|')) return null;
  const cells: string[] = [];
  let cell = '';
  for (let i = 1; i < l.length; i++) {
    if (l[i] === '\\' && l[i + 1] === '|') { cell += '|'; i++; }
    else if (l[i] === '|') { cells.push(cell.trim()); cell = ''; }
    else cell += l[i];
  }
  if (cell.trim() !== '') cells.push(cell.trim());
  return cells;
}

/** A cell value on one table line: line ends become a space and a pipe is escaped. Its length is not limited. */
export const deviationCell = (value: string): string => value.split(/[\r\n\u0085\u2028\u2029]+/).map((part) => part.trim()).filter((part) => part !== '').join(' ').replace(/\|/g, '\\|');

/** The line range [from, to) of the plan's "## … Deviations" section, outside code fences; null when there is none. */
function deviationRange(lines: string[]): [number, number] | null {
  const inFence = fenced(lines);
  const from = lines.findIndex((l, i) => !inFence[i] && /^##[ \t]+(\d+\.[ \t]+)?Deviations[ \t]*\r?$/i.test(l));
  if (from === -1) return null;
  let to = lines.length;
  for (let i = from + 1; i < lines.length; i++) if (!inFence[i] && /^## /.test(lines[i]!)) { to = i; break; }
  return [from, to];
}

/** Every data row of the Deviations table (a row whose first cell is a number). */
export function deviations(plan: string): Deviation[] {
  const lines = plan.split('\n');
  const range = deviationRange(lines);
  if (range === null) return [];
  const out: Deviation[] = [];
  for (let i = range[0] + 1; i < range[1]; i++) {
    const c = rowCells(lines[i]!);
    // The header row (# …) and the separator row are not data; every other row is, even one whose number or status cannot be read (it then stops the work).
    if (c === null || (c[0] ?? '') === '#' || c.every((x) => /^:?-+:?$/.test(x) || x === '')) continue;
    out.push({ n: Number(/\d+/.exec(c[0] ?? '')?.[0] ?? 0), unit: /^\d+$/.test(c[1] ?? '') ? Number(c[1]) : -1, what: c[2] ?? '', where: c[3] ?? '', output: c[4] ?? '', status: (c[5] ?? '').replace(/\*/g, '').trim().toLowerCase(), decision: c[6] ?? '', trace: c[7] ?? '', finding: c[8] ?? '', cells: c.length, line: i });
  }
  return out;
}

/** A row of the table: eight cells, and the ninth (the finding it fixes) only when the row has one, so a table without the column keeps its width. */
const rowText = (n: number, unit: number, what: string, where: string, output: string, status: string, decision: string, trace = '', finding = ''): string =>
  `| ${n} | ${unit} | ${deviationCell(what)} | ${deviationCell(where)} | ${deviationCell(output)} | ${status} | ${deviationCell(decision)} | ${deviationCell(trace)} |${finding === '' ? '' : ` ${deviationCell(finding)} |`}`;

const TRACE_HEADER = 'Carried out in';
const FINDING_HEADER = 'Finding';

/** A header narrower than `width` cells gets the cells it lacks, the header row and its separator row only: a plan made before the eighth cell (7 → 8, "Carried out in"), or a row that
 *  names its finding (→ 9, "Finding"), so no cell is cut off when the table is shown. No other line changes; a line end is kept. */
function widenHeader(lines: string[], range: [number, number], width: 8 | 9 = 8): void {
  for (let i = range[0] + 1; i < range[1]; i++) {
    const cells = rowCells(lines[i]!);
    if (cells === null || (cells[0] ?? '') !== '#') continue;
    const cr = lines[i]!.endsWith('\r') ? '\r' : '';
    const head = lines[i]!.replace(/\r$/, '').trimEnd();
    if (cells.length < 7 || cells.length >= width || !head.endsWith('|')) return;
    const names = [TRACE_HEADER, FINDING_HEADER].slice(cells.length - 7, width - 7);
    lines[i] = `${head}${names.map((h) => ` ${h} |`).join('')}${cr}`;
    const next = lines[i + 1];
    const sep = next === undefined ? null : rowCells(next);
    const rest = next === undefined ? '' : next.replace(/\r$/, '').trimEnd();
    if (next !== undefined && sep !== null && sep.length === cells.length && sep.every((x) => /^:?-+:?$/.test(x)) && rest.endsWith('|')) lines[i + 1] = `${rest}${names.map((h) => `${'-'.repeat(h.length)}|`).join('')}${cr}`;
    return;
  }
}

/** The plan with a row added to the Deviations table (numbered after the last), or null when the plan has no such table. The row is open, or applied when `applied` (the decision text the caller built: who, when, why) is given;
 *  with `finding` its ninth cell names the finding it fixes (`#<n>`), and the header gets that column. */
export function withDeviationRow(plan: string, r: { unit: number; what: string; where: string; output: string; applied?: string; finding?: number }): { text: string; n: number } | null {
  const lines = plan.split('\n');
  const range = deviationRange(lines);
  if (range === null) return null;
  widenHeader(lines, range, r.finding === undefined ? 8 : 9);
  let last = -1;
  for (let i = range[0] + 1; i < range[1]; i++) if (rowCells(lines[i]!) !== null) last = i;
  if (last === -1) return null;
  const n = deviations(plan).reduce((m, d) => Math.max(m, d.n), 0) + 1;
  lines.splice(last + 1, 0, rowText(n, r.unit, r.what, r.where, r.output, r.applied === undefined ? 'open' : 'applied', r.applied ?? '', '', r.finding === undefined ? '' : `#${r.finding}`) + (lines[last]!.endsWith('\r') ? '\r' : ''));
  return { text: lines.join('\n'), n };
}

/** The plan with row `n` closed (approved or rejected) and its decision written, or null when the row is not there. */
export function withDeviationResolved(plan: string, n: number, status: 'approved' | 'rejected', decision: string): string | null {
  const row = deviations(plan).find((d) => d.n === n);
  if (row === undefined) return null;
  const lines = plan.split('\n');
  const range = deviationRange(lines);
  if (range === null) return null;
  widenHeader(lines, range);
  lines[row.line] = rowText(row.n, row.unit, row.what, row.where, row.output, status, decision, row.trace, row.finding) + (lines[row.line]!.endsWith('\r') ? '\r' : '');
  return lines.join('\n');
}

/** The plan with row `n`'s trace written as `unit:<unit>`, or null when the row is not there. Every other cell keeps its text (a seven-cell row gets the eighth cell) and the header is widened. */
export function withDeviationTrace(plan: string, n: number, unit: number): string | null {
  const row = deviations(plan).find((d) => d.n === n);
  if (row === undefined) return null;
  const lines = plan.split('\n');
  const range = deviationRange(lines);
  if (range === null) return null;
  widenHeader(lines, range);
  const cells = rowCells(lines[row.line]!) ?? [];
  const kept = Array.from({ length: 7 }, (_, i) => deviationCell(cells[i] ?? ''));
  const finding = (cells[8] ?? '') === '' ? '' : ` ${deviationCell(cells[8]!)} |`; // the finding the row fixes stays in its cell
  lines[row.line] = `| ${kept.join(' | ')} | unit:${unit} |${finding}` + (lines[row.line]!.endsWith('\r') ? '\r' : '');
  return lines.join('\n');
}

/** The sub-unit number of a trace (`unit:<N>`, the only form), or null when the text is not that form. */
export const traceUnit = (trace: string): number | null => {
  const m = /^unit:(\d+)$/.exec(trace.trim());
  return m === null ? null : Number(m[1]);
};

/** The approved rows with no readable trace: the cell is empty, or it is not `unit:<N>` with N a sub-unit of the plan. Only the form is read; whether the change was carried out is for the reviewer and the owner. */
export function untracedDeviations(plan: string): Deviation[] {
  const have = new Set(units(plan).map((u) => u.n));
  return deviations(plan).filter((d) => d.status === 'approved' && !have.has(traceUnit(d.trace) ?? -1));
}

/** One sentence for an untraced approved row: the row, what is wrong, and what to run or correct. `slug` is the item (a plain `<slug>` when the caller has none). */
export function traceProblem(d: Deviation, slug: string): string {
  const shown = d.trace.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 40);
  return d.trace === ''
    ? `Deviations row ${d.n} (sub-unit ${d.unit}) is approved and has no trace of where it was carried out: run burhan deviation done ${slug} ${d.n} --in unit:<N>`
    : `Deviations row ${d.n} (sub-unit ${d.unit}) is approved and its trace "${shown}" is not unit:<N> of a sub-unit of the plan: correct the Carried out in cell to unit:<N>, a sub-unit of the plan (a trace is not overwritten by deviation done)`;
}

/** The rows that stop the work: every row nobody has decided. Only exactly approved, rejected or applied (the agent's own row, for a problem that needs no decision) lets the work go on, so a row that cannot be read stops it too. */
export const openDeviations = (plan: string): Deviation[] => deviations(plan).filter((d) => d.status !== 'approved' && d.status !== 'rejected' && d.status !== 'applied');

/** The parts of an approved plan the executor follows: the AC coverage table, the executor rules and each sub-unit's Covers line. Status, gate ticks,
 *  results and deviation rows change while the work goes on and are not part of it. Line ends and trailing spaces do not count. */
export function executableParts(plan: string): string {
  const lines = plan.split('\n').map((l) => l.replace(/\r$/, '').trimEnd());
  const inFence = fenced(lines);
  const out: string[] = [];
  let keep = false;
  lines.forEach((l, i) => {
    if (inFence[i]) { if (keep) out.push(l); return; }
    if (/^## /.test(l)) keep = /^##[ \t]+(\d+\.[ \t]+)?(AC coverage|Executor rules)[ \t]*$/i.test(l);
    if (keep || /^- \*\*Covers:\*\*/.test(l)) out.push(l);
  });
  return out.join('\n');
}

/** A short fingerprint of the executable parts (16 hex characters). */
export const executableHash = (plan: string): string => createHash('sha256').update(executableParts(plan)).digest('hex').slice(0, 16);

/** The fingerprint written when the plan was approved, or null when the plan has none (approved before it existed). */
export const recordedHash = (plan: string): string | null => {
  const lines = plan.split('\n');
  const inFence = fenced(lines);
  for (let i = 0; i < lines.length; i++) { const m = inFence[i] ? null : /^- \*\*Executable parts:\*\*[ \t]*([0-9a-f]{16})[ \t]*\r?$/.exec(lines[i]!); if (m) return m[1]!; }
  return null;
};

/** The verdict of a QC report, wherever the `**Verdict:**` field sits on its line (kit/templates/qc.md puts it on the Date line, the commands write it on its own
 *  line); lines in a code fence are not read. null when there is none or it is not PASS or FAIL. */
export function qcVerdict(qc: string): 'PASS' | 'FAIL' | null {
  const lines = qc.split('\n');
  const inFence = fenced(lines);
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) continue;
    const m = /\*\*Verdict:\*\*[ \t]*(PASS|FAIL)(?![A-Za-z0-9_])/.exec(lines[i]!);
    if (m) return m[1] as 'PASS' | 'FAIL';
  }
  return null;
}

/** Is the QC accepted in the exact form "<name> · YYYY-MM-DD" (the name has a letter and no `<` or `·`; the date is a real one)? Any other value, the template's
 *  placeholder and a dash included, is not an acceptance. */
export function qcAccepted(qc: string): boolean {
  const lines = qc.split('\n');
  const inFence = fenced(lines);
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) continue;
    const m = /^- \*\*Accepted by:\*\*[ \t]*([^\r\n]*)/.exec(lines[i]!);
    if (m) return acceptedForm(m[1]!);
  }
  return false;
}

/** "<name> · YYYY-MM-DD": split at the last " · " (no pattern that can backtrack over a long line); the name has a letter and no `<` or `·`; the date is a real one. */
export function acceptedForm(value: string): boolean {
  const v = value.trim();
  const at = v.lastIndexOf(' · ');
  if (at < 1) return false;
  const name = v.slice(0, at);
  const date = v.slice(at + 3);
  if (/[<·]/.test(name) || !/\p{L}/u.test(name) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))));
  return d.getUTCFullYear() === Number(date.slice(0, 4)) && d.getUTCMonth() === Number(date.slice(5, 7)) - 1 && d.getUTCDate() === Number(date.slice(8, 10));
}

/** The reason file of an item the owner closed as already satisfied (`<slug>-already-satisfied.md`, made by `burhan item close`): a line `- **Closed by:** <name> · YYYY-MM-DD` in the exact form of an acceptance and a
 *  line `- **Reason:** <words>`. null when the file is missing or either line is not as written: such a file closes nothing. */
export function satisfiedClose(text: string | null): { by: string; reason: string } | null {
  if (text === null) return null;
  const line = (label: string): string => new RegExp(`^- \\*\\*${label}:\\*\\*(.*)$`, 'm').exec(text)?.[1]?.trim() ?? '';
  const by = line('Closed by');
  const reason = line('Reason');
  return acceptedForm(by) && reason !== '' ? { by, reason } : null;
}
