import { deviationCell, fenced } from '../hooks/core/item-model.mjs';
import { findingsMark, findingsRegion, MARK_IN_WORDS, NONE_LINE, partFix, TABLE_HEAD, type Decision, type Finding, type ItemFindings, type Kind, type Problem, type Scope } from '../hooks/core/findings-read.mjs';
import { BurhanError } from './errors.js';
// The reader lives in the hooks' core (src/hooks/core/findings-read.mts), so the turn-end hook reads the findings the way the commands do.
export { findingsMark, NONE_LINE, partFix, qcScope, readItemFindings, reviewScopes, SEVERITIES, TABLE_HEAD } from '../hooks/core/findings-read.mjs';
export type { Decision, Finding, ItemFindings, Kind, Problem, Scope, Severity } from '../hooks/core/findings-read.mjs';

export interface Gate { undecided: Finding[]; problems: Problem[]; missing: Scope[]; noSection: number[] }
/** What stops the step: `review` gates `item finish` (every Reviewed sub-unit has a section, every section a table or `No findings.`, a section a re-review replaced too), `qc` gates `approve qc` (every QC report). */
export function gateOf(f: ItemFindings, kind: Kind, reviewed: number[] = []): Gate {
  const mine = f.scopes.filter((s) => s.kind === kind);
  const files = new Set(mine.map((s) => s.file));
  return {
    undecided: f.findings.filter((x) => x.kind === kind && x.decision === ''),
    problems: f.problems.filter((p) => files.has(p.file)),
    missing: mine.filter((s) => s.state === 'missing'),
    noSection: kind === 'review' ? reviewed.filter((n) => !mine.some((s) => s.units.includes(n))) : [],
  };
}
/** Refuses a text a command is about to write into a findings part when it holds a comment mark or a fence marker anywhere, code spans included: it would hide or turn what follows it (Deviations rows 57-60). */
export function refuseMark(flag: string, text: string): void {
  const mark = findingsMark(text);
  if (mark !== '') throw new BurhanError(`${flag} holds ${mark}: it can hide what follows it in the rendered file; ${MARK_IN_WORDS}; nothing was written`);
}
export const gateOpen = (g: Gate): number => g.undecided.length + g.problems.length + g.missing.length + g.noSection.length;

/** The one sentence a refusal gives: what is open and the command that shows the question. */
export function gateSentence(slug: string, g: Gate): string {
  const parts: string[] = [];
  if (g.undecided.length > 0) parts.push(`${g.undecided.length} without a decision (${g.undecided.map((x) => `#${x.id} ${x.severity}`).join(', ')})`);
  for (const p of g.problems) parts.push(`malformed row ${p.file}:${p.line} (${p.message})`);
  for (const s of g.missing) parts.push(`${s.where} (${s.file}) has neither a findings table nor "${NONE_LINE}" (${partFix(slug, s)})`);
  if (g.noSection.length > 0) parts.push(`${g.noSection.map((n) => `Sub-unit ${n}`).join(', ')} ha${g.noSection.length > 1 ? 've' : 's'} no review section`);
  return `findings are not all decided: ${parts.join('; ')} (burhan finding list ${slug} puts the question to the owner; the owner decides, never --evidence)`;
}

// ---- writers: pure text in, text out ----------------------------------------------------------------------------------------------

const eachLine = (text: string): { lines: string[]; inFence: boolean[] } => { const lines = text.split('\n'); return { lines, inFence: fenced(lines) }; };

/** A cell of a finding row on one line: line ends become a space and a pipe is escaped. */
export const cell = deviationCell;

export const rowLine = (r: { id: number; severity: string; text: string; decision?: string; pointer?: string; by?: string }): string =>
  `| ${r.id} | ${r.severity} | ${cell(r.text)} | ${r.decision ?? ''} | ${cell(r.pointer ?? '')} | ${cell(r.by ?? '')} |`;

type Where = Pick<Scope, 'kind' | 'heading' | 'end'>;
const level = (s: Where, lines: string[]): string => (s.kind === 'qc' ? '##' : '#'.repeat(Math.min(6, /^#+/.exec(lines[s.heading]!)![0].length + 1)));

/** The text with one more row in the section's findings table. With no `Findings` heading yet, one is made at the end of the section; a `No findings.` line is replaced by the table. */
export function addRow(text: string, scope: Where, row: string): string {
  const crlf = text.includes('\r\n');
  const mark = (s: string): string => (crlf ? `${s}\r` : s);
  const { lines, inFence } = eachLine(text);
  const r = findingsRegion(lines, inFence, scope.heading + 1, scope.end);
  if (r === null) {
    let at = scope.end;
    while (at - 1 > scope.heading && lines[at - 1]!.trim() === '') at--;
    lines.splice(at, 0, ...['', `${level(scope, lines)} Findings`, '', ...TABLE_HEAD, row].map(mark));
    return lines.join('\n');
  }
  let last = -1;
  let noneAt = -1;
  for (let i = r.head + 1; i < r.end; i++) {
    const t = lines[i]!.replace(/\r$/, '').trim();
    if (inFence[i]) continue; // a table line inside a code block is not the table: a row written there would not be read (036 QC r7 #65)
    if (t.startsWith('|')) last = i;
    else if (t === NONE_LINE) noneAt = i;
  }
  if (last !== -1) lines.splice(last + 1, 0, mark(row));
  else if (noneAt !== -1) lines.splice(noneAt, 1, ...(lines[noneAt - 1]!.trim() === '' ? [] : ['']).concat(...TABLE_HEAD, row).map(mark));
  else lines.splice(r.head + 1, 0, ...['', ...TABLE_HEAD, row].map(mark));
  return lines.join('\n');
}

/** The text with `No findings.` in the section's findings region (a heading is made when there is none). */
export function addNone(text: string, scope: Where): string {
  const crlf = text.includes('\r\n');
  const mark = (s: string): string => (crlf ? `${s}\r` : s);
  const { lines, inFence } = eachLine(text);
  const r = findingsRegion(lines, inFence, scope.heading + 1, scope.end);
  if (r === null) {
    let at = scope.end;
    while (at - 1 > scope.heading && lines[at - 1]!.trim() === '') at--;
    lines.splice(at, 0, ...['', `${level(scope, lines)} Findings`, '', NONE_LINE].map(mark));
  } else lines.splice(r.head + 1, 0, ...['', NONE_LINE].map(mark));
  return lines.join('\n');
}

/** The text with the finding on 1-based `line` decided. */
export function withDecision(text: string, f: Pick<Finding, 'id' | 'severity' | 'text' | 'line'>, decision: Decision, pointer: string, by: string): string {
  const lines = text.split('\n');
  const old = lines[f.line - 1]!;
  lines[f.line - 1] = rowLine({ id: f.id, severity: f.severity, text: f.text, decision, pointer, by }) + (old.endsWith('\r') ? '\r' : '');
  return lines.join('\n');
}
