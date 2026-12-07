/** The item files a hook reads to place an item the way `burhan guide` places it (item-stage.mts). Read-only; every read fails open. */
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { satisfiedClose } from './item-model.mjs';
import { routeOf, stageOf, type Stage } from './item-stage.mjs';

/** A plain file's text under the project, or null (a missing file, a folder, a link: a link could lead outside the project). */
export const plainText = (project: string, rel: string): string | null => {
  try { const path = join(project, rel); const st = lstatSync(path); return st.isFile() ? readFileSync(path, 'utf8') : null; } catch { return null; }
};

/** The text of the item's latest QC report: `<slug>-qc-rN.md` with the highest N, else `<slug>-qc.md`. */
export const latestQcText = (project: string, dir: string, slug: string): string | null => {
  try {
    const re = new RegExp(`^${slug.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}-qc(?:-r(\\d+))?\\.md$`);
    const best = readdirSync(join(project, dir, 'reviews')).map((name) => ({ name, n: re.exec(name) })).filter((x) => x.n !== null).sort((a, b) => Number(b.n![1] ?? 1) - Number(a.n![1] ?? 1))[0];
    return best === undefined ? null : plainText(project, `${dir}/reviews/${best.name}`);
  } catch { return null; }
};

/** The stage of the item in `<docs>/<slug>/`, read from its files as `burhan guide` reads them, without the count of undecided findings (a hook reads no
 *  review file). `blockRoute`, the route of its state block, stands in when no file names one. null when the item has no story, plan or findings file. */
export function itemStage(project: string, docs: string, slug: string, blockRoute: string): Stage | null {
  const dir = `${docs}/${slug}`;
  const story = plainText(project, `${dir}/${slug}-story.md`);
  const plan = plainText(project, `${dir}/${slug}-implementation-plan.md`);
  const findings = plainText(project, `${dir}/${slug}-findings.md`);
  if (story === null && plan === null && findings === null) return null;
  return stageOf({
    slug, route: routeOf(story, plan, findings) || blockRoute, story, plan, findings, qc: latestQcText(project, dir, slug),
    spec: plainText(project, `${dir}/${slug}-build-spec.md`), satisfied: satisfiedClose(plainText(project, `${dir}/${slug}-already-satisfied.md`)) !== null,
  });
}
