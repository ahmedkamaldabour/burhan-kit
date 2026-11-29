import { BurhanError } from './errors.js';

/** burhan's block in the project's root `.gitignore`: a start line, the exact negate lines `ignoredCommittedSetupFiles` computes, an end line. The person's own lines are never changed or reordered. */
export const BLOCK_START = '# burhan:start — managed by burhan: do not edit; burhan upgrade --apply keeps it right and burhan uninstall --apply removes it';
export const BLOCK_END = '# burhan:end';
const isStart = (line: string): boolean => line.replace(/\r$/, '').startsWith('# burhan:start');
const isEnd = (line: string): boolean => line.replace(/\r$/, '') === BLOCK_END;

/** The text's own line end: a file with a CRLF anywhere is a CRLF file. */
export const eolOf = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n');

/** Where the block sits (line numbers of its start and end lines), or null when there is none; a start with no end, an end with no start or two blocks are refused: burhan edits nothing it cannot read exactly. */
function findBlock(file: string, lines: string[]): { start: number; end: number } | null {
  const starts = lines.flatMap((l, i) => (isStart(l) ? [i] : []));
  const ends = lines.flatMap((l, i) => (isEnd(l) ? [i] : []));
  if (starts.length === 0 && ends.length === 0) return null;
  if (starts.length !== 1 || ends.length !== 1 || ends[0]! < starts[0]!) throw new BurhanError(`${file} has a burhan block that is not one start line followed by one end line (# burhan:start … # burhan:end): fix it or remove it, then run the command again`);
  return { start: starts[0]!, end: ends[0]! };
}

/** The lines inside the block, or [] when there is none. */
export function blockLinesOf(file: string, text: string): string[] {
  const lines = text.split('\n');
  const at = findBlock(file, lines);
  return at === null ? [] : lines.slice(at.start + 1, at.end).map((l) => l.replace(/\r$/, ''));
}

/** `needed` are the lines git still needs (computed with the block already in the file, so a second run needs none): the block gets those it lacks, in order, after the lines it has; a text with no block gets
 *  one at its end, after a line end it lacks. null: nothing to change (no line is needed, or every one is in the block already). */
export function withBlock(file: string, text: string, needed: readonly string[]): string | null {
  const lines = text.split('\n');
  const at = findBlock(file, lines);
  const eol = eolOf(text);
  if (at === null) {
    if (needed.length === 0) return null;
    const head = text === '' || text.endsWith('\n') ? text : `${text}${eol}`;
    return `${head}${[BLOCK_START, ...needed, BLOCK_END].map((l) => `${l}${eol}`).join('')}`;
  }
  const have = lines.slice(at.start + 1, at.end).map((l) => l.replace(/\r$/, ''));
  const more = needed.filter((l, i) => !have.includes(l) && needed.indexOf(l) === i);
  if (more.length === 0) return null;
  lines.splice(at.end, 0, ...more.map((l) => (eol === '\r\n' ? `${l}\r` : l)));
  return lines.join('\n');
}

/** The text without the block (its two marker lines and what is between them); null when there is none. Everything else, in the same order, byte for byte. */
export function withoutBlock(file: string, text: string): string | null {
  const lines = text.split('\n');
  const at = findBlock(file, lines);
  if (at === null) return null;
  lines.splice(at.start, at.end - at.start + 1);
  return lines.join('\n');
}
