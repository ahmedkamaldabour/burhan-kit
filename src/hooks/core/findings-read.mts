/** The findings of an item's review and QC files, read one strict way for the CLI commands (src/lib/findings.ts, finding.ts) and the turn-end hook
 *  (item-audit.mts). A findings part is read with an allow-list: the table (the exact header, its separator, finding rows), `No findings.`, blank lines and notes under a known label (plain text and list lines); any other line, a code block included, is a problem with its file and line. It imports only its
 *  core siblings: hook files are copied into projects (src/hooks/core/lib.mts). */
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { acceptedForm, fenced, reviewHeadingUnits, rowCells } from './item-model.mjs';

export type Severity = 'Critical' | 'Important' | 'Minor';
export type Decision = 'fixed' | 'discovery' | 'accepted';
export type Kind = 'review' | 'qc';
export const SEVERITIES: Severity[] = ['Critical', 'Important', 'Minor'];
export const NONE_LINE = 'No findings.';
/** The findings table: one shape for a review section and for a QC report (kit/templates/review.md, qc.md). */
export const TABLE_HEAD = ['| # | Severity | Finding (file:line) | Decision | Pointer or reason | Decided by |', '|---|----------|---------------------|----------|-------------------|------------|'];

export interface Finding { id: number; severity: Severity; text: string; decision: Decision | ''; pointer: string; by: string; kind: Kind; file: string; line: number; where: string; spec: string }
export interface Problem { file: string; line: number; message: string }
/** One review section (`## Sub-unit N …`) or one QC report. `heading` is the section's heading line (−1 for a QC report: the whole file), `end` the line after its last line (0-based indexes). */
/** `outside`: in a review file, the line (1-based) of the first findings row or Findings heading outside every Sub-unit section, when there is one: a section with no findings part then has its findings there, so `--none` is not the fix. */
export interface Scope { kind: Kind; file: string; where: string; spec: string; units: number[]; heading: number; end: number; state: 'table' | 'none' | 'missing'; findings: Finding[]; problems: Problem[]; superseded: boolean; badIds?: number[]; outside?: number }
export interface ItemFindings { scopes: Scope[]; findings: Finding[]; problems: Problem[]; maxId: number }

/** The Findings heading in the form the templates and the commands write: `### Findings`, `## 6. Findings`. */
const FINDINGS_HEAD = /^#{2,6}[ \t]+(?:\d+\.[ \t]+)?Findings[ \t]*$/;
/** A heading whose title starts with the word Findings, other words included: read as a Findings heading, and named when it is not the exact form. */
const FINDINGS_LIKE = /^#{2,6}[ \t]+(?:\d+\.[ \t]+)?Findings(?![\p{L}\p{N}_])/iu;
const HEADING = /^#{1,6}[ \t]/;
/** A line of a Markdown list: in a note block, one of its items. */
const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]+\S/;
const clean = (line: string): string => line.replace(/\r$/, '');
/** The note labels the kit's own templates and commands write (kit/templates/review.md, qc.md, kit/commands/qc.md, review add, finding add): after the table or `No findings.`, a note
 *  opens with one of them in bold (`**Checks run:** …`, `- **Diff:** …`, `**Limitations**`, `**Full review.** …`, `**Proposed verdict: PASS** …`). Nothing else is a note (036 QC #32-33: an allow-list). */
/** The labels that say which changes a review section or QC report read: the record check (item-audit.mts sectionRecord) and the allow-list read the same list (036 review #37). */
export const DIFF_LABELS = ['Diff read', 'Diff'];
export const KNOWN_LABELS = ['Checks run', 'Limitations', ...DIFF_LABELS, 'Proposed verdict', 'Verdict', 'Performed by', 'Date', 'Accepted by', 'For the owner', 'Short checklist', 'Full review', 'Unrequested behaviour', 'Re-review'];
const LABEL = new RegExp(`^(?:[-*+][ \\t]+)?\\*\\*(?:${KNOWN_LABELS.join('|')})(?:[ \\t]*[:.]\\*\\*|\\*\\*(?=$|[ \\t:])|:[ \\t][^*]*\\*\\*)`, 'i');
/** A note-block line indented as code (four spaces or a tab): never a note's line (036 review #35, #36). */
const indentedCode = (line: string): boolean => /^(?: {4,}|[ ]*\t)/.test(line);
/** The list markers a note line may start with (`- `, `* `, `+ `, `1. `, `1) `, nested ones too), each followed by one to four spaces: five or more open a code block. */
const MARKERS = /^(?:(?:[-*+]|\d{1,9}[.)]) {1,4}(?! ))*/;
/** The one start a note line may have after its list markers (the allow-list, 036 review #49): a letter, a digit, `*` or `_` (emphasis), a backtick, `(`, `'` or `"`, and not another list marker.
 *  Any other start (`>`, `[`, `!`, `<`, `#`, `|`, `=`, `-` alone …) can open a block that hides or turns the text (a quote, a link reference definition, HTML, a heading, a table, a setext underline). */
const noteStart = (raw: string): string => {
  const rest = raw.replace(MARKERS, '');
  return /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(rest) || !/^[\p{L}\p{N}*_`('"]/u.test(rest) ? (rest === '' ? 'nothing' : `"${[...rest][0]}"`) : '';
};
/** What in a note line, anywhere in it, a rendered viewer can use to hide text, named for a message, or '' (036 review #51, Deviations row 66): an HTML tag start (`<` then a letter, `/` or `!`) or link or image syntax (`](`).
 *  Any other way a renderer can hide text is a stated limit (kit/phases/enforcement.md): the raw file shows everything. */
const hidingMark = (line: string): string => /<[\p{L}/!]/u.test(line) ? 'an HTML tag start (< then a letter, / or !)' : line.includes('](') ? 'link or image syntax (a ] then a ()' : '';
/** The findings header and its separator in the exact form the kit writes (TABLE_HEAD): the only table rows that are not finding rows (036 review #34). */
const HEAD_CELLS = rowCells(TABLE_HEAD[0]!)!;
const isHead = (cells: string[]): boolean => cells.length === HEAD_CELLS.length && cells.every((x, k) => x === HEAD_CELLS[k]);
const isSeparator = (cells: string[]): boolean => cells.length === HEAD_CELLS.length && cells.every((x) => /^:?-+:?$/.test(x));
/** A table separator line: only `-`, `:`, `|` and spaces, with a run of `-` and a `|` or a second run of `-` (036 review #41). Only the one directly under the exact findings header is allowed. */
const isDelimiter = (s: string): boolean => /^[-:| \t]+$/.test(s) && s.includes('-') && (s.includes('|') || /-+[^-]+-+/.test(s));
/** The comment mark or fence marker a text holds, named in words for a message, or '' (036 review #39-#45, Deviations rows 58-60): none is allowed anywhere in a findings part, code spans included.
 *  The reader names such a line, and the commands that write into a findings part refuse it: one check for both. */
export const findingsMark = (text: string): string =>
  text.includes('<!--') ? 'an HTML comment opener' : text.includes('-->') ? 'an HTML comment closer' : text.includes('```') ? 'a backtick fence' : text.includes('~~~') ? 'a tilde fence' : '';
/** What the reader and the writers say to do instead of a mark. */
export const MARK_IN_WORDS = "write the mark in words (for example 'an HTML comment opener')";
const isSeverity = (cell: string): boolean => SEVERITIES.some((s) => s.toLowerCase() === cell.trim().toLowerCase());
/** A table row that is a finding's, wherever it stands: the header (`# | Severity`) or a row whose first cell is a number and whose second is a severity. */
export const findingLike = (cells: string[] | null): boolean => cells !== null && cells.length > 1 && (((cells[0] ?? '') === '#' && (cells[1] ?? '').toLowerCase() === 'severity') || (/^\d{1,9}$/.test(cells[0] ?? '') && isSeverity(cells[1] ?? '')));

/** The findings part of lines [from, to): from the first Findings heading outside a fence to the next heading that is not itself a Findings heading, or `to`.
 *  A second Findings heading does not end the part, so the rows under it are read (and the heading is named); `heads` lists every Findings heading of the part. */
export function findingsRegion(lines: string[], inFence: boolean[], from: number, to: number): { head: number; end: number; heads: number[] } | null {
  for (let i = from; i < to; i++) {
    if (inFence[i] || !FINDINGS_LIKE.test(clean(lines[i]!))) continue;
    const heads = [i];
    let end = to;
    for (let j = i + 1; j < to; j++) {
      if (inFence[j] || !HEADING.test(lines[j]!)) continue;
      if (FINDINGS_LIKE.test(clean(lines[j]!))) { heads.push(j); continue; }
      end = j;
      break;
    }
    return { head: i, end, heads };
  }
  return null;
}

/** The rows, the `No findings.` line and every line of one findings part the allow-list does not hold (KNOWN_LABELS). A table with a header and no row is `missing`: it says nothing. */
function readRegion(c: { kind: Kind; file: string; where: string; spec: string }, lines: string[], inFence: boolean[], r: { head: number; end: number; heads: number[] }): Pick<Scope, 'state' | 'findings' | 'problems' | 'badIds'> {
  const findings: Finding[] = [];
  const badIds: number[] = []; // the number of a malformed row is still taken: a new finding must not reuse it
  const problems: Problem[] = [];
  const bad = (line: number, message: string): void => { problems.push({ file: c.file, line: line + 1, message }); };
  for (const h of r.heads) {
    const title = clean(lines[h]!).trim();
    if (h !== r.heads[0]) bad(h, `a second Findings heading in ${c.where} (the first is line ${r.heads[0]! + 1}): delete this heading, so one Findings heading holds every row`);
    else if (!FINDINGS_HEAD.test(clean(lines[h]!))) bad(h, `the heading "${title.slice(0, 60)}" is read as the Findings heading of ${c.where} but has other words: write it as "${/^#+/.exec(title)![0]} Findings"`);
  }
  let none = -1;
  let rows = 0;
  let first = Infinity; // the first table line or "No findings." line: a note may follow it, never precede it
  let labelled = false; // in the block of a known label line: its list lines, continuation lines and indented lines are the note's
  let head = -1; // the line of the last exact findings header: the separator stands directly under it
  let blank = false; // a blank line was read since the last line: a plain line after it starts a new paragraph, outside the label's block
  let item = false; // the line above is a list item of a note block (or its continuation): an indented line is allowed only there (036 review #42)
  const unknown = (i: number, what: string): void => bad(i, `${what} is not understood in the findings part of ${c.where}: a finding goes in the table (burhan finding add); a note goes after it under a known label (${KNOWN_LABELS.join(', ')})`);
  for (let i = r.head + 1; i < r.end; i++) {
    if (r.heads.includes(i)) continue;
    // Any code block is named once, at its opening line: a finding hidden in it would be skipped (036 QC #27, #32).
    if (inFence[i]) { if (i === r.head + 1 || !inFence[i - 1]) unknown(i, 'this code block'); labelled = false; item = false; continue; }
    const raw = clean(lines[i]!).trim();
    if (raw === '') { blank = true; item = false; continue; }
    const afterBlank = blank;
    blank = false;
    // A comment mark or a fence marker anywhere on a line, code spans included, and a table separator other than the header's, are named (036 review #39-#45): each can hide or turn what follows.
    // A table row holding a mark is named and still read, so a finding in it keeps counting.
    const mark = findingsMark(raw);
    if (mark !== '') {
      bad(i, `${mark} is not allowed in the findings part of ${c.where}, code spans included: it can hide or turn what follows it in the rendered file; ${MARK_IN_WORDS}`);
      labelled = false; item = false;
      if (rowCells(raw) === null) continue;
    }
    if (isDelimiter(raw)) {
      const sep = rowCells(raw);
      if (!(head === i - 1 && sep !== null && isSeparator(sep))) {
        if (i - 1 > r.head && clean(lines[i - 1]!).trim() !== '' && !problems.some((p) => p.line === i)) bad(i - 1, `this line stands above a table separator line (line ${i + 1}), so it is read as a table header in the findings part of ${c.where}: the part holds one table, the kit's (burhan finding add)`);
        bad(i, `a table separator line in the findings part of ${c.where} that is not the one directly under the findings header: delete it; the part holds one table, the kit's (burhan finding add)`);
        labelled = false; item = false; continue;
      }
    }
    if (raw === NONE_LINE) { none = i; first = Math.min(first, i); labelled = false; continue; }
    const cells = rowCells(raw);
    if (cells === null) {
      const line = clean(lines[i]!);
      const start = noteStart(raw);
      if (start !== '') { bad(i, `this note line starts with ${start} (after any list marker) in the findings part of ${c.where}: a note line starts with a letter, a digit, *, _, a backtick, (, ' or ", as any other start can open a block that hides or turns its text; reword the line, or put a finding in the table (burhan finding add)`); labelled = false; item = false; continue; }
      const hiding = hidingMark(raw);
      if (hiding !== '') { bad(i, `this note line holds ${hiding} in the findings part of ${c.where}: a rendered viewer can hide text there; write it in words, or put a finding in the table (burhan finding add), and read the file raw when in doubt`); labelled = false; item = false; continue; }
      const indented = /^ {1,3}\S/.test(line);
      let ok: boolean;
      if (indented) ok = labelled && item && !indentedCode(line); // only the continuation of a list item directly above it (036 review #42)
      else if (i > first && LABEL.test(raw)) { labelled = true; item = LIST_ITEM.test(raw); ok = true; }
      else ok = labelled && !indentedCode(line) && (!afterBlank || LIST_ITEM.test(raw));
      if (!ok) { labelled = false; item = false; unknown(i, 'this line'); continue; }
      item = LIST_ITEM.test(raw) || item;
      continue;
    }
    labelled = false;
    item = false;
    first = Math.min(first, i);
    // Only the exact header, and the separator directly under it, are not finding rows; any other row is read as one and named when it is not (036 review #34).
    if (isHead(cells)) { head = i; continue; }
    if (head === i - 1 && isSeparator(cells)) continue;
    rows++;
    if (cells.length !== 6) { bad(i, `a finding row has ${cells.length} cells, not 6 (# | Severity | Finding | Decision | Pointer or reason | Decided by)`); continue; }
    const [id = '', sev = '', text = '', dec = '', pointer = '', by = ''] = cells;
    if (/^[1-9]\d{0,5}$/.test(id)) badIds.push(Number(id));
    const severity = SEVERITIES.find((s) => s.toLowerCase() === sev.toLowerCase());
    const decision = dec.toLowerCase();
    if (!/^[1-9]\d{0,5}$/.test(id)) { bad(i, `the # cell "${id}" is not a whole number from 1 to 999999`); continue; }
    if (severity === undefined) { bad(i, `finding ${id}: the severity "${sev}" is not Critical, Important or Minor`); continue; }
    if (text === '') { bad(i, `finding ${id} has no text`); continue; }
    if (decision !== '' && decision !== 'fixed' && decision !== 'discovery' && decision !== 'accepted') { bad(i, `finding ${id}: the decision "${dec}" is not fixed, discovery or accepted`); continue; }
    if (decision !== '') {
      if (pointer === '') { bad(i, `finding ${id}: the decision ${decision} has no pointer or reason`); continue; }
      if (!acceptedForm(by)) { bad(i, `finding ${id}: Decided by is not "<name> · YYYY-MM-DD": "${by}"`); continue; }
      if (severity === 'Critical' && decision === 'accepted') { bad(i, `finding ${id} is Critical and cannot be accepted: it is fixed, or a discovery for code this item did not change`); continue; }
    }
    findings.push({ id: Number(id), severity, text, decision: decision as Decision | '', pointer, by, kind: c.kind, file: c.file, line: i + 1, where: c.where, spec: c.spec });
  }
  if (none !== -1 && rows > 0) bad(none, `"${NONE_LINE}" stands next to finding rows in ${c.where}: delete the line, the rows say what was found`);
  const state = rows > 0 ? 'table' : none !== -1 ? 'none' : 'missing';
  return { state, findings, problems, badIds };
}

/** A findings row outside the findings part of lines [from, to) (a heading between the Findings heading and its table, a table under another heading): the first such line, named, so its rows are never silently left unread. */
function strayRows(c: { file: string; where: string }, lines: string[], inFence: boolean[], from: number, to: number, r: { head: number; end: number } | null): Problem[] {
  for (let i = from; i < to; i++) {
    if (inFence[i] || (r !== null && i > r.head && i < r.end)) continue;
    if (!findingLike(rowCells(clean(lines[i]!)))) continue;
    const where = r === null ? `${c.where} has no "### Findings" heading above it` : `it is outside the findings part of ${c.where}, which runs from line ${r.head + 1} to line ${r.end}`;
    return [{ file: c.file, line: i + 1, message: `a findings table row that is not read: ${where}; move the table directly under the one Findings heading of the section` }];
  }
  return [];
}

const eachLine = (text: string): { lines: string[]; inFence: boolean[] } => { const lines = text.split('\n'); return { lines, inFence: fenced(lines) }; };

/** How a section with no findings part is put right: with findings outside every section of the file, they are moved in (never `--none`); `finding add` writes into the latest
 *  section of a sub-unit, so an earlier one (a re-review replaced it) is written by hand. */
export const partFix = (slug: string, s: Pick<Scope, 'spec' | 'superseded' | 'heading' | 'outside'>): string => (s.outside !== undefined
  ? `the review file has findings outside every Sub-unit section (line ${s.outside}): move this section's findings under a "### Findings" heading inside it`
  : s.superseded
    ? `a later section re-reviews it and its findings still count; finding add writes into the latest section only, so write its "### Findings" part by hand under line ${s.heading + 1}`
    : `burhan finding add ${slug} --in ${s.spec} --none, or one row per finding`);

/** The findings rows and Findings headings of a review file that stand outside every Sub-unit section (before the first one, under another heading, a Findings heading that ends
 *  its section because it is not deeper than it): one problem per block under a heading, naming where it belongs, so no row is silently left unread. */
function outsideProblems(file: string, lines: string[], inFence: boolean[], scopes: Scope[]): Problem[] {
  const inside = (i: number): boolean => scopes.some((s) => i >= s.heading && i < s.end);
  const out: Problem[] = [];
  let named = false;
  let under = -1; // the last heading outside every section
  const context = (): string => {
    if (under === -1 || (/^#[ \t]/.test(lines[under]!) && (scopes.length === 0 || under < scopes[0]!.heading))) return scopes.length === 0 ? 'the file has no "## Sub-unit N — …" section' : 'before the first section';
    return `under "${clean(lines[under]!).trim().slice(0, 60)}", line ${under + 1}`;
  };
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i] || inside(i)) continue;
    const l = clean(lines[i]!);
    if (HEADING.test(l)) {
      named = false;
      if (FINDINGS_LIKE.test(l)) {
        const ended = scopes.find((s) => s.end === i);
        const title = l.trim().slice(0, 60);
        const deeper = ended === undefined ? '' : '#'.repeat(Math.min(6, /^#+/.exec(lines[ended.heading]!)![0].length + 1));
        out.push({ file, line: i + 1, message: ended !== undefined
          ? `the heading "${title}" ends ${ended.where} (line ${ended.heading + 1}) instead of standing inside it: write it one level deeper than the section's heading, as "${deeper} Findings"`
          : `a Findings heading outside every Sub-unit section of the review file (${context()}): its rows are not read; move it and its table under the heading of the section it belongs to (a section starts "## Sub-unit N — …")` });
        named = true;
      }
      under = i;
      continue;
    }
    if (named || !findingLike(rowCells(l))) continue;
    out.push({ file, line: i + 1, message: `a findings table row outside every Sub-unit section of the review file (${context()}): it is not read; move it under the "### Findings" heading of the section it belongs to (a section starts "## Sub-unit N — …")` });
    named = true;
  }
  return out;
}

/** The sections of a review file, one per `Sub-unit N …` or `Sub-units A–B …` heading of level 2 to 4 (the same headings `item set reviewed` looks for). A section is `superseded` when a later one names a sub-unit of it (a re-review); it is read and gated all the same. */
export function reviewScopes(file: string, text: string): Scope[] {
  return reviewRead(file, text).scopes;
}

/** The sections of a review file (reviewScopes) and the findings lines outside every one of them; each section carries the first such line in `outside`. */
function reviewRead(file: string, text: string): { scopes: Scope[]; outside: Problem[] } {
  const { lines, inFence } = eachLine(text);
  const out: Scope[] = [];
  for (let start = 0; start < lines.length; start++) {
    if (inFence[start] || !/^#{2,4}[ \t]/.test(lines[start]!)) continue;
    const units = reviewHeadingUnits(clean(lines[start]!));
    if (units.length === 0) continue;
    const depth = /^#+/.exec(lines[start]!)![0].length;
    let end = lines.length;
    for (let j = start + 1; j < lines.length; j++) if (!inFence[j] && new RegExp(`^#{1,${depth}}[ \\t]`).test(lines[j]!)) { end = j; break; }
    const where = `review Sub-unit${units.length > 1 ? 's' : ''} ${units.join(', ')}`;
    const c = { kind: 'review' as const, file, where, spec: `review:${units[0]}` };
    const r = findingsRegion(lines, inFence, start + 1, end);
    const read = r === null ? { state: 'missing' as const, findings: [], problems: [] } : readRegion(c, lines, inFence, r);
    out.push({ ...c, units, heading: start, end, superseded: false, ...read, problems: [...read.problems, ...strayRows(c, lines, inFence, start + 1, end, r)] });
  }
  out.forEach((s, i) => { s.superseded = out.slice(i + 1).some((later) => later.units.some((n) => s.units.includes(n))); });
  const outside = outsideProblems(file, lines, inFence, out);
  if (outside.length > 0) for (const s of out) s.outside = outside[0]!.line;
  return { scopes: out, outside };
}

/** A QC report: the whole file is one scope. `round` 1 is `<slug>-qc.md`. */
export function qcScope(file: string, text: string, round: number): Scope {
  const { lines, inFence } = eachLine(text);
  const c = { kind: 'qc' as const, file, where: round === 1 ? 'QC' : `QC round ${round}`, spec: round === 1 ? 'qc' : `qc:${round}` };
  const r = findingsRegion(lines, inFence, 0, lines.length);
  const read = r === null ? { state: 'missing' as const, findings: [], problems: [] } : readRegion(c, lines, inFence, r);
  return { ...c, units: [], heading: -1, end: lines.length, superseded: false, ...read, problems: [...read.problems, ...strayRows(c, lines, inFence, 0, lines.length, r)] };
}

/** A plain file's text, or null (a missing file, a folder, or a link: a link could lead outside the project). */
const plain = (path: string): string | null => { try { return lstatSync(path).isFile() ? readFileSync(path, 'utf8') : null; } catch { return null; } };

/** The QC report files of an item in round order: `<slug>-qc.md` is round 1, `<slug>-qc-r<N>.md` round N. */
export function qcRounds(dir: string, slug: string): Array<{ name: string; round: number }> {
  let names: string[] = [];
  try { names = readdirSync(join(dir, 'reviews')); } catch { /* no reviews yet */ }
  const esc = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return names.map((name) => ({ name, m: new RegExp(`^${esc}-qc(?:-r(\\d+))?\\.md$`).exec(name) })).filter((x) => x.m !== null).map((x) => ({ name: x.name, round: Number(x.m![1] ?? 1) })).sort((a, b) => a.round - b.round);
}

/** Every finding of the item: its review file, then each QC report in round order. A second row with a number already used is a problem naming both lines, not a finding.
 *  `maxId` is the highest number of any finding row written in those files, read or not, so a new finding never takes a number that is already there. */
export function readItemFindings(dir: string, slug: string): ItemFindings {
  const scopes: Scope[] = [];
  const texts: string[] = [];
  const reviewRel = `reviews/${slug}-review.md`;
  const review = plain(join(dir, reviewRel));
  const outside: Problem[] = [];
  if (review !== null) { const r = reviewRead(reviewRel, review); scopes.push(...r.scopes); outside.push(...r.outside); texts.push(review); }
  for (const q of qcRounds(dir, slug)) {
    const text = plain(join(dir, 'reviews', q.name));
    if (text !== null) { scopes.push(qcScope(`reviews/${q.name}`, text, q.round)); texts.push(text); }
  }
  let maxId = 0;
  for (const text of texts) {
    // Every finding-like row counts, a row inside a code block too: a new finding never takes a number already written (036 QC r6 #61).
    for (const l of text.split('\n')) { const cells = rowCells(clean(l)); if (findingLike(cells) && /^[1-9]\d{0,5}$/.test(cells![0]!)) maxId = Math.max(maxId, Number(cells![0])); }
  }
  const findings: Finding[] = [];
  const seen = new Map<number, Finding>();
  const problems: Problem[] = [...outside]; // the review file's findings lines outside every section
  for (const s of scopes) {
    problems.push(...s.problems);
    for (const b of s.badIds ?? []) maxId = Math.max(maxId, b);
    for (const f of s.findings) {
      maxId = Math.max(maxId, f.id);
      const first = seen.get(f.id);
      if (first !== undefined) { problems.push({ file: f.file, line: f.line, message: `finding ${f.id}: the number is used twice in this item (also ${first.file}:${first.line}); each finding has its own number: give this row a number no row of the item has` }); continue; }
      seen.set(f.id, f);
      findings.push(f);
    }
  }
  return { scopes, findings, problems, maxId };
}
