import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BurhanError } from './errors.js';
import { isSlug, SLUG_RULE } from './item-io.js';
import { matchItem, type Match } from '../hooks/core/item-id.mjs';

import { deviations, fenced, openDeviations, overallStatus, planRoute, qcAccepted, qcVerdict, reviewHeadingUnits, routeNeeds, RUNGS, setFieldLine, traceProblem, traceUnit, units, untracedDeviations, withDeviationResolved, withDeviationRow, withDeviationTrace, withRung } from '../hooks/core/item-model.mjs';
export type { Unit } from '../hooks/core/item-model.mjs';
export { deviations, fenced, openDeviations, overallStatus, planRoute, qcAccepted, qcVerdict, reviewHeadingUnits, routeNeeds, RUNGS, setFieldLine, traceProblem, traceUnit, units, untracedDeviations, withDeviationResolved, withDeviationRow, withDeviationTrace, withRung };

/** The item folders of the docs location: every directory (a link to a directory too) whose name does not start with a dot, sorted. A missing docs folder has none. */
export function folderNames(docsAbs: string): string[] {
  let names: string[] = [];
  try { names = readdirSync(docsAbs); } catch { return []; }
  const isDir = (n: string): boolean => { try { return statSync(join(docsAbs, n)).isDirectory(); } catch { return false; } };
  return names.filter((n) => !n.startsWith('.') && isDir(n)).sort();
}

/** The refusal for an argument that names more than one item: the candidates are listed, never guessed between. */
export const ambiguous = (arg: string, m: Extract<Match, { kind: 'many' }>): BurhanError =>
  new BurhanError(`"${arg}" names more than one item${m.by === 'number' ? ` (the number ${arg.padStart(3, '0')} is used by more than one)` : ''}: ${m.ids.join(', ')} — give the full id`);

/** The full id (folder name) an argument names: a full id, a number (`12`, `012`) or the plain slug. null when no folder matches; more than one is refused. */
export function resolveId(docsAbs: string, arg: string): string | null {
  const m = matchItem(arg, folderNames(docsAbs));
  if (m.kind === 'many') throw ambiguous(arg, m);
  return m.kind === 'one' ? m.id : null;
}

/** The item's folder under the docs location, checked to exist. `slug` is the plain slug, the number or the full id; the result's `slug` is always the full id (the folder name, the prefix of its files). */
export function itemFolder(docsAbs: string, slug: string | undefined, command: string): { slug: string; dir: string } {
  if (!isSlug(slug)) throw new BurhanError(`${command} needs an item slug (${SLUG_RULE})`);
  const id = resolveId(docsAbs, slug);
  if (id === null) throw new BurhanError(`item "${slug}" has no folder under the docs location`);
  return { slug: id, dir: join(docsAbs, id) };
}

export const planPath = (dir: string, slug: string): string => join(dir, `${slug}-implementation-plan.md`);
/** The file's text, or null when it is not a plain file (a missing file, a folder, or a link: a link could lead outside the project). */
export const readOr = (path: string): string | null => {
  try { return lstatSync(path).isFile() ? readFileSync(path, 'utf8') : null; } catch { return null; }
};

/** `readOr` for a command that writes the file back: the same text, but a plain file whose bytes are not valid UTF-8 is refused with its name. Reading such a file as text turns each bad byte into U+FFFD, and the command would
 *  then save that text over the file, so a Latin-1 plan or a story edited in a legacy editor would be changed in places the command never touched. Nothing has been written when this throws. */
export const readForWrite = (path: string): string | null => {
  let raw: Buffer;
  try { if (!lstatSync(path).isFile()) return null; raw = readFileSync(path); } catch { return null; }
  const text = raw.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(raw)) throw new BurhanError(`${path} is not valid UTF-8: nothing was written (fix the file, then run the command again)`);
  return text;
};

/** Does the review file have a heading for this sub-unit (its own, or a review group that names it)? */
export const hasReviewSection = (review: string | null, n: number): boolean =>
  review !== null && review.split('\n').some((l) => reviewHeadingUnits(l.replace(/\r$/, '')).includes(n));
