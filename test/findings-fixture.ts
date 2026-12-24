import { join } from 'node:path';
import { cli, itemDir, planFile, projectWithItem, read, storyFile, write } from './item-fixture.js';

export const BY = 'Claude · Sonnet 5.5 · fresh subagent';
export const OWNER = 'dev-dabour';
export const reviewFile = (dir: string): string => join(itemDir(dir), 'reviews', 'foo-review.md');
export const qcFile = (dir: string, round = 1): string => join(itemDir(dir), 'reviews', round === 1 ? 'foo-qc.md' : `foo-qc-r${round}.md`);

/** What a review section or a QC report says it read and ran: the record `item check` asks of each (036 AC-09). */
export const RECORD = '**Checks run:** node --test: pass 1, fail 0\n- **Diff:** working tree'; // a value that starts with - is read as an option by the argument parser

/** Item foo (made by `burhan item new`, two sub-units) with a review section for each sub-unit in `units`, written by `review add` with its record. */
export async function withReviews(units: number[] = [1]): Promise<string> {
  const dir = await projectWithItem();
  for (const n of units) {
    const r = await cli(dir, ['review', 'add', 'foo', '--kind', 'review', '--unit', String(n), '--by', BY, '--text', RECORD]);
    if (r.code !== 0) throw new Error(`review add failed: ${r.err}`);
  }
  return dir;
}

/** `burhan finding add foo --in <spec> --severity <severity> --text <text>`. */
export const addFinding = (dir: string, spec: string, severity: string, text: string) => cli(dir, ['finding', 'add', 'foo', '--in', spec, '--severity', severity, '--text', text]);
export const addQc = (dir: string, verdict = 'PASS', round?: number) => cli(dir, ['review', 'add', 'foo', '--kind', 'qc', '--by', BY, '--verdict', verdict, '--text', RECORD, ...(round === undefined ? [] : ['--round', String(round)])]);

/** Removes the old plan line `- **Findings gate:** on`: a plan made before the gate was always on. Nothing reads that line, so the plan behaves the same with or without it. */
export const stripGateLine = (dir: string): void => write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Findings gate:\*\* on\n/m, ''));
/** Puts the old line under the Contract line (a plan that still carries it); does nothing when it is there. */
export const addGateLine = (dir: string): void => {
  const text = read(planFile(dir));
  if (!/^- \*\*Findings gate:\*\* on$/m.test(text)) write(planFile(dir), text.replace(/^(- \*\*Contract:\*\* 1\n)/m, '$1- **Findings gate:** on\n'));
};

/** Every sub-unit in `units` has a review section (written by `review add`) that says `No findings.`: what a test needs that finishes an item, because the findings of every item are decided before the finish. */
export async function reviewsDecided(dir: string, units: number[] = [1, 2]): Promise<void> {
  for (const n of units) {
    for (const args of [['review', 'add', 'foo', '--kind', 'review', '--unit', String(n), '--by', BY, '--text', RECORD], ['finding', 'add', 'foo', '--in', `review:${n}`, '--none']]) {
      const r = await cli(dir, args);
      if (r.code !== 0) throw new Error(`${args.slice(0, 2).join(' ')} failed: ${r.err}`);
    }
  }
}

/** The QC report (the latest, or `round`) says `No findings.`: what a test needs that runs `approve qc` for another reason. */
export async function qcDecided(dir: string, spec = 'qc'): Promise<void> {
  const r = await cli(dir, ['finding', 'add', 'foo', '--in', spec, '--none']);
  if (r.code !== 0) throw new Error(`finding add --none failed: ${r.err}`);
}

/** Item foo ready for `item finish` with every record its boxes stand on (036 AC-07): a review section with its record and "No findings." for each sub-unit, and readyBoxes. */
export async function finishable(dir: string): Promise<void> {
  await reviewsDecided(dir);
  await readyBoxes(dir);
}

/** The story approved, the plan In progress with every sub-unit Reviewed, a verification file, and every box before Completed ticked: a box a file decides as it stands, any other with
 *  the evidence written after it. The review sections are the caller's (finishable writes them). */
export async function readyBoxes(dir: string): Promise<void> {
  write(storyFile(dir), read(storyFile(dir)).replace(/^- \*\*Status:\*\* .*$/m, '- **Status:** Approved — dev-dabour · 2026-12-08'));
  write(planFile(dir), read(planFile(dir)).replace(/^- \*\*Overall status:\*\* .*$/m, '- **Overall status:** In progress').replace(/· (⬜ Draft|🟡 Approved|🔵 In progress|🟢 Implemented)$/gm, '· ✅ Reviewed'));
  const v = await cli(dir, ['review', 'add', 'foo', '--kind', 'verification', '--by', 'Claude · Sonnet 5.5 · same session', '--text', RECORD]);
  if (v.code !== 0) throw new Error(`review add failed: ${v.err}`);
  const after = /^(QC|Knowledge review|Close-out)/i; // these come after Completed: left open
  const byFile = /^(Route stated|Story approved|No open material question|Plan approved|Per sub-unit: review done|No open deviation|Real verification)/i;
  write(planFile(dir), read(planFile(dir)).replace(/^- \[ \] (.*)$/gm, (line, text: string) => (after.test(text) ? line : `- [x] ${text}${byFile.test(text) ? '' : ' — shown in the test'}`)));
}
