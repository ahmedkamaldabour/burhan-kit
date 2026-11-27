import { join } from 'node:path';
import type { Io } from '../main.js';
import { allRuns, RUN_FILE, standing, unreadableRuns } from '../hooks/core/autopilot-run.mjs';
import { BurhanError } from './errors.js';
import { itemFolder } from './item-files.js';
import { fieldLine, filled, read, readItem } from './items.js';
import { realTarget } from './fs-safe.js';
import { docsLocation } from './status.js';

/** The most stories one run takes. */
export const MAX_ITEMS = 10;
/** Item states that are over or set aside: a run takes only stories that are still open. */
export const NOT_OPEN = ['Paused', 'Superseded', 'Already satisfied', 'QC PASS', 'Done (no QC)', 'Legacy'];

/** The scope escalators of WORKFLOW §3, each with the words a routing reason uses for it. A reading of text, never a proof: it can miss one, which is why an architectural story is always warned. */
const ESCALATORS: Array<[string, RegExp]> = [
  ['security or privacy', /\b(security|privacy)\b/i],
  ['authorization or visibility rules', /\b(authori[sz]ation|permissions?|visibility|access (rules?|control))\b/i],
  ['persistent data model or migration', /\b(data[- ]model|migrations?|schema|persistent data)\b/i],
  ['money or accounting', /\b(money|accounting|payments?|billing|invoices?)\b/i],
  ['derived state shared across modules', /\bderived state\b/i],
  ['external integration contract or public API', /\b(public (api|cli)|api contract|cli contract|external integration|integration contract)\b/i],
  ['irreversible behaviour', /\birreversible\b/i],
  ['concurrency or transaction rules', /\b(concurrency|transactions?|race conditions?)\b/i],
];

/** The warning for a story, or null when it has none: an `architectural` scope always has one (the reading of the reason can miss an escalator), and so does a route that is not exact (its scope is not known);
 *  any other scope has one only when its routing reason names an escalator. `route` is the item's `type / scope`, or `—`; `reason` is its routing reason, or null when none is written. */
export function warningOf(route: string, reason: string | null): string | null {
  const named = ESCALATORS.filter(([, re]) => reason !== null && re.test(reason)).map(([name]) => name);
  const scope = /^[a-z]+ \/ ([a-z]+)$/.exec(route)?.[1] ?? '';
  if (scope === '') return 'no exact route is written, so its scope is not known';
  if (scope === 'architectural') return named.length > 0 ? `architectural; its routing reason names: ${named.join(', ')}` : 'architectural, no escalator named';
  return named.length > 0 ? `${scope}, but its routing reason names: ${named.join(', ')}` : null;
}

export interface BatchStory { id: string; route: string; state: string; warning: string | null }

/** The stories of a would-be run, in order, each checked as `start` checks it: at most MAX_ITEMS, each in the docs location, none twice, none over or set aside. Reads only; `command` names the caller in an error message. */
export function readBatch(target: string, project: string, stories: string | undefined, docs: string | undefined, command: string): BatchStory[] {
  const names = (stories ?? '').split(',').map((x) => x.trim()).filter((x) => x !== '');
  if (names.length === 0) throw new BurhanError('--stories is needed: the stories of the run in order, as ids, numbers or slugs separated by commas');
  if (names.length > MAX_ITEMS) throw new BurhanError(`a run takes at most ${MAX_ITEMS} stories: ${names.length} are listed`);
  const abs = docsLocation(target, docs).abs;
  const out: BatchStory[] = [];
  for (const n of names) {
    const { slug: id, dir } = itemFolder(abs, n, command);
    if (out.some((x) => x.id === id)) throw new BurhanError(`story ${id} is listed twice`);
    const item = readItem(dir, id, project);
    if (NOT_OPEN.includes(item.state)) throw new BurhanError(`story ${id} is ${item.state}: a run takes stories that are still open`);
    out.push({ id, route: item.typeScope, state: item.state, warning: warningOf(item.typeScope, filled(fieldLine(read(join(dir, `${id}-story.md`)), 'Routing reason'))) });
  }
  return out;
}

/** The words for a run record that does not read as a run. */
export const unreadableText = (id: string): string => `run ${id} has an unreadable run record (${RUN_FILE} does not read as a run): nothing is authorized by it; burhan autopilot stop ${id} writes the stop mark`;

/** Refuses while any run record is unreadable: its stories are not known, so neither `start` nor `plan` can say the batch is free. */
export function refuseUnreadableRuns(project: string): void {
  const broken = unreadableRuns(project);
  if (broken.length > 0) throw new BurhanError(`${unreadableText(broken[0]!)}; no run starts while such a record is there (its stories are not known)`);
}

/** Refuses a story that is still pending in a run that is live at `now`: a story is in one live run at a time. */
export function refuseLiveClash(project: string, ids: string[], now: Date): void {
  for (const r of allRuns(project)) {
    if (!standing(r.run, now, r.stopped).live) continue;
    const twice = ids.find((x) => r.run.stories.some((s) => s.id === x && s.state === 'pending'));
    if (twice !== undefined) throw new BurhanError(`story ${twice} is already in the live run ${r.run.id}`);
  }
}

/** One `WARNING <id>: <what>` line for each story that has a warning, in the batch's order. */
export const warningLines = (batch: BatchStory[]): string[] => batch.flatMap((b) => (b.warning === null ? [] : [`WARNING ${b.id}: ${b.warning}`]));

/** `burhan autopilot plan --stories <id,id,…> [--docs <path>]`: the batch the owner is about to authorize, listed in order with a WARNING line for each architectural story or one whose routing reason names a scope escalator.
 *  Read-only: nothing is written, no git or gh command runs, and it is not the owner's authorization, so it takes no `--by`. A warning never changes the exit code. */
export function autopilotPlan(target: string, o: { stories?: string; docs?: string }, io: Io): number {
  const project = realTarget(target);
  refuseUnreadableRuns(project);
  const batch = readBatch(target, project, o.stories, o.docs, 'autopilot plan');
  refuseLiveClash(project, batch.map((b) => b.id), new Date());
  io.stdout(`autopilot plan: ${batch.length} stor${batch.length === 1 ? 'y' : 'ies'}, in this order; nothing was written, and this is not an authorization\n`);
  batch.forEach((b, i) => {
    io.stdout(`  ${i + 1}. ${b.id} — ${b.route} — ${b.state}\n`);
    if (b.warning !== null) io.stdout(`WARNING ${b.id}: ${b.warning}\n`);
  });
  const warned = batch.filter((b) => b.warning !== null).length;
  io.stdout(`warnings: ${warned} of ${batch.length}. The escalators are read from each routing reason by keyword and can miss one, so an architectural story is always warned; a warning never stops a run\n`);
  io.stdout(`to authorize this run, you run: burhan autopilot start --by <your name> --stories ${batch.map((b) => b.id).join(',')}   (the agent never runs start)\n`);
  return 0;
}
