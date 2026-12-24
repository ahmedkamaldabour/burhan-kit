import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Io } from '../main.js';
import { checkText, crossCheck, hasContractMarker, kindOf, NO_LINE, storyIsApproved, type Fault, type Kind } from '../hooks/core/item-contract.mjs';
import { BurhanError } from './errors.js';
import { auditFolder } from '../hooks/core/item-audit.mjs';
import { readProjectConfig } from './config.js';
import { fenced, folderNames, itemFolder, overallStatus, planRoute, qcAccepted, readOr, routeNeeds } from './item-files.js';
import { evidenceMatches, type Tester } from '../hooks/core/evidence-cmd.mjs';
import { isPiped, ledgerDir, tryReadLedger } from './evidence.js';
import { realTarget } from './fs-safe.js';
import { latestQcFile } from './items.js';
import { patternOf } from './pattern.js';
import { editAfter, itemRecords, judgeVerify } from './verify.js';
import { sharedNumbers, parseId } from '../hooks/core/item-id.mjs';
import { isSlug, SLUG_RULE } from './item-io.js';
import { placeholderReport } from './placeholders.js';
import { docsLocation } from './status.js';

export interface FileResult { file: string; kind: Kind; legacy: boolean; faults: Fault[] }

/** Every item file of `<docs>/<slug>/` (the folder itself and its reviews/) checked against the contract. A file with no
 *  `**Contract:** 1` line is legacy: its faults are advice, never a failure. */
export function checkItem(docsAbs: string, slug: string, project?: string): FileResult[] {
  const dir = join(docsAbs, slug);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new BurhanError(`item "${slug}" has no folder under the docs location`);
  const results: FileResult[] = [];
  for (const sub of ['', 'reviews']) {
    let names: string[] = [];
    try { names = readdirSync(join(dir, sub)).sort(); } catch { /* no reviews folder yet */ }
    for (const name of names) {
      const file = sub === '' ? name : `${sub}/${name}`;
      const kind = kindOf(file);
      if (kind === null) continue;
      let text: string;
      try {
        if (!lstatSync(join(dir, file)).isFile()) continue; // a folder or a link named like an item file is not one
        text = readFileSync(join(dir, file), 'utf8');
      } catch (error) {
        results.push({ file, kind, legacy: false, faults: [{ code: 'unreadable', message: `no line (the whole file): could not be read: ${(error as NodeJS.ErrnoException).code ?? 'error'}` }] });
        continue;
      }
      results.push({ file, kind, legacy: !hasContractMarker(text), faults: checkText(kind, text) });
    }
  }
  // The checks that read more than one file: only for a plan made with the contract (an old plan is advice only).
  const plan = results.find((r) => r.kind === 'plan');
  if (plan !== undefined && !plan.legacy) {
    const text = (f: string): string | null => readOr(join(dir, f));
    const spec = results.find((r) => r.kind === 'build-spec');
    if (spec === undefined) {
      // The line it is about: the plan's Build spec field, when it has one (036 QC #28).
      const lines = (text(plan.file) ?? '').split('\n');
      const inFence = fenced(lines);
      const at = lines.findIndex((l, i) => !inFence[i] && /^- \*\*Build spec:\*\*/.test(l));
      const message = `the plan names a build spec (${slug}-build-spec.md) and there is none`;
      plan.faults.push({ code: 'spec-missing', message: at === -1 ? `${NO_LINE}: ${message}` : `line ${at + 1}: ${message}` });
    }
    plan.faults.push(...crossCheck({ story: text(`${slug}-story.md`), plan: text(plan.file) ?? '', spec: spec === undefined ? null : text(spec.file) }));
  }
  // The whole folder, read strictly (src/hooks/core/item-audit.mts): each problem is named in its file, with its line and what puts it right.
  const discovery = project === undefined ? null : join(project, readProjectConfig(project).values.WF_DISCOVERY_DIR || '.burhan/discovery'); // the default of finding.ts discoveryDir
  for (const p of auditFolder(dir, slug, { discoveryDir: discovery })) {
    let r = results.find((x) => x.file === p.file);
    if (r === undefined) { r = { file: p.file, kind: kindOf(p.file) ?? 'plan', legacy: p.advice, faults: [] }; results.push(r); }
    r.faults.push({ code: p.code, message: `${p.line > 0 ? `line ${p.line}` : NO_LINE}: ${p.message}`, when: p.when });
  }
  // The proof the box "Every completion claim" stands on: read from the item's burhan verify records and the evidence ledger, so only with the project.
  if (project !== undefined && plan !== undefined && !plan.legacy) {
    const planText = readOr(join(dir, plan.file)) ?? '';
    const lines = planText.split('\n');
    const inFence = fenced(lines);
    const at = lines.findIndex((l, i) => !inFence[i] && /^[ \t]*- \[[xX]\][ \t]+Every completion claim/i.test(l));
    const why = at === -1 ? null : proofProblem(project, dir, slug, planText);
    if (why !== null) plan.faults.push({ code: 'proof-missing', message: `line ${at + 1}: the box "Every completion claim backed by shown command output" is ticked but ${why}`, when: 'always' });
  }
  // Placeholders of the templates: only once the file is approved (an item under construction may have them).
  if (project !== undefined && plan !== undefined && !plan.legacy) {
    const planText = readOr(join(dir, plan.file)) ?? '';
    const status = overallStatus(planText);
    const underway = status === 'Approved' || status === 'In progress' || status === 'Completed';
    const flag = (r: FileResult | undefined, template: 'story' | 'plan' | 'build-spec'): void => {
      if (r === undefined || r.legacy) return;
      const text = readOr(join(dir, r.file));
      const report = text === null ? null : placeholderReport(project, text, template);
      if (report !== null) r.faults.push({ code: 'placeholder-left', message: report });
    };
    if (underway) { flag(plan, 'plan'); flag(results.find((r) => r.kind === 'build-spec'), 'build-spec'); }
    const story = results.find((r) => r.kind === 'story');
    const storyText = story === undefined ? null : readOr(join(dir, story.file));
    if (story !== undefined && storyText !== null && storyIsApproved(storyText)) flag(story, 'story');
  }
  // A concluded findings file: the same check against the findings template.
  const findings = results.find((r) => r.kind === 'findings');
  if (project !== undefined && findings !== undefined && !findings.legacy) {
    const text = readOr(join(dir, findings.file));
    if (text !== null && /^- \*\*Status:\*\*[ \t]*Concluded/m.test(text)) {
      const report = placeholderReport(project, text, 'findings');
      if (report !== null) findings.faults.push({ code: 'placeholder-left', message: report });
    }
  }
  return results;
}

/** Matches nothing: a proof pattern that is set but not usable recognises no proof (as in item finish). */
const NEVER: Tester = { test: () => false };

/** Why the proof the box "Every completion claim" stands on does not hold, judged as `item finish` judges it without `--evidence`; null when it holds. `item finish` judges it
 *  when it writes Completed; it is judged again while the plan is Completed and the QC the route needs is not accepted yet, because a fix during the QC needs a new proof. */
export function proofProblem(project: string, dir: string, slug: string, plan: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const qc = readOr(latestQcFile(dir, slug));
  if (overallStatus(plan) !== 'Completed' || !routeNeeds(planRoute(plan)).qc || (qc !== null && qcAccepted(qc))) return null;
  const values = readProjectConfig(project).values;
  const code = patternOf(values.WF_CODE_REGEX);
  const proof = patternOf(values.WF_EVIDENCE_REGEX);
  const anyProof = (values.WF_EVIDENCE_REGEX ?? '') === '';
  const { records, current } = itemRecords(project, dir, slug);
  const judged = judgeVerify(records, current, anyProof ? null : (proof ?? NEVER));
  const run = `burhan verify ${slug} -- <proof command> records one`;
  if (judged.kind === 'proven') return null;
  if (judged.kind === 'failed') return `the latest burhan verify run of a proof (${judged.rec.cmd}, exit ${judged.rec.exit ?? 'none'}) failed: fix it, then ${run}`;
  const read = tryReadLedger(project, env);
  const recs = read.recs.filter((r) => r.item === slug || !r.item || r.item === '-');
  const edits = recs.map((r, i) => (r.kind === 'edit' && r.file !== undefined && (code === null || code.test(r.file)) ? i : -1)).filter((i) => i >= 0);
  const last = edits.length > 0 ? edits[edits.length - 1]! : -1;
  if (judged.kind === 'stated' && (last === -1 || !editAfter(recs[last]!.ts, judged.rec.ts))) return null;
  if (last === -1) {
    if (read.error === undefined && existsSync(ledgerDir(project, env)) && recs.length > 0) return null; // the ledger has the item's steps and no code edit among them
    if (/^- \*\*Overall status:\*\*.*stated evidence:/m.test(plan)) return null; // the finish recorded the evidence it was given, with no ledger to read
    return `no proof of the current code is recorded (no burhan verify record, and ${read.error !== undefined ? `the evidence ledger could not be read (${read.error})` : 'no step of this item in the evidence ledger'}): ${run}`;
  }
  const shown = proof !== null && recs.some((r, i) => i > last && r.kind === 'cmd' && r.status === 'ok' && !isPiped(r.cmd ?? '') && evidenceMatches(proof, r.cmd ?? ''));
  return shown ? null : `no passing proof after the last code edit (${recs[last]!.file}) is in the evidence ledger: ${run} (the ledger is written when a turn ends)`;
}

/** Which problems a step refuses (src/hooks/core/item-audit.mts · When): `build` (gate tick, approve plan, a close that is not a finish) the ones that refuse every step, `finish` those
 *  and the ones that wait for item finish, `all` (item check, approve qc, a close after the finish) every one. */
export type Step = 'build' | 'finish' | 'all';

/** The problems of a file made with the contract that the step refuses, each as "<file> <code>: <message>", leaving out `skip` (the codes a command says in its own sentence). One
 *  list for every step: they all read it from checkItem, as item check prints it. */
export function stepProblems(target: string, slug: string, step: Step, docs?: string, skip: readonly string[] = []): string[] {
  const results = checkItem(docsLocation(target, docs).abs, slug, realTarget(target));
  const wanted = (when: Fault['when']): boolean => step === 'all' || (when ?? 'always') === 'always' || (step === 'finish' && when === 'finish');
  return results.filter((r) => !r.legacy).flatMap((r) => r.faults.filter((f) => wanted(f.when) && !skip.includes(f.code)).map((f) => `${r.file} ${f.code}: ${f.message}`));
}

/** The one sentence a refusal gives for those problems: the count, the first few, and the command that lists every one. */
export function problemsSentence(slug: string, list: readonly string[]): string {
  const MAX = 6;
  return `the item's files do not agree with what was done (${list.length} problem${list.length === 1 ? '' : 's'}): ${list.slice(0, MAX).join('; ')}${list.length > MAX ? `; and ${list.length - MAX} more` : ''} (burhan item check ${slug} lists them all, each with what puts it right)`;
}

/** The states of an item that is closed: its files are checked only when asked (burhan item check <id>), never by `status`. */
const CLOSED = ['QC PASS', 'Done (no QC)', 'Superseded', 'Already satisfied', 'Legacy'];

/** For `burhan status`: one line for each item that is not closed and whose files hold a problem, with the first one and the command that lists them all. */
export function openProblemLines(project: string, docsAbs: string, items: ReadonlyArray<{ slug: string; state: string }>): string[] {
  const out: string[] = [];
  for (const i of items) {
    if (CLOSED.includes(i.state)) continue;
    let list: string[] = [];
    try { list = checkItem(docsAbs, i.slug, project).filter((r) => !r.legacy).flatMap((r) => r.faults.map((f) => `${r.file} ${f.code}: ${f.message}`)); } catch { continue; }
    if (list.length > 0) out.push(`status: ${i.slug} has ${list.length} problem${list.length === 1 ? '' : 's'} in its files; the first: ${list[0]} (burhan item check ${i.slug} lists them all)`);
  }
  return out;
}

/** `burhan item check <slug>`: prints every fault by name; exit 1 only when a file that carries the marker has one. */
export function itemCheck(target: string, slug: string | undefined, io: Io, docs?: string): number {
  if (!isSlug(slug)) throw new BurhanError(`item check needs one item slug (${SLUG_RULE})`);
  const abs = docsLocation(target, docs).abs;
  const { slug: id } = itemFolder(abs, slug, 'item check');
  const results = checkItem(abs, id, target);
  const faulty = results.filter((r) => r.faults.length > 0);
  const shared = sharedNumbers(folderNames(abs)).find((s) => s.number === parseId(id).number); // a warning only: the full id stays unique
  const warning = shared === undefined ? '' : `warning: the number ${shared.number} is used by more than one item: ${shared.ids.join(', ')}\n`;
  if (faulty.length === 0) {
    io.stdout(`item check: ok — ${id} (${results.length} file${results.length === 1 ? '' : 's'})\n${warning}`);
    return 0;
  }
  io.stdout(warning);
  for (const r of faulty) {
    io.stdout(`${r.file} (${r.kind}${r.legacy ? ', legacy: no **Contract:** 1, so advice only' : ''})\n`);
    for (const f of r.faults) io.stdout(`  ${f.code}: ${f.message}\n`);
  }
  const failing = faulty.filter((r) => !r.legacy).length;
  io.stdout(`item check: ${failing} file${failing === 1 ? '' : 's'} fail${failing === 1 ? 's' : ''}, ${faulty.length - failing} legacy with advice\n`);
  return failing > 0 ? 1 : 0;
}
