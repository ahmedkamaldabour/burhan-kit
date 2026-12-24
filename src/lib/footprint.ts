/** `burhan footprint [dir]`: what burhan puts in an agent's context in a project, measured in bytes, with tokens estimated as bytes ÷ 4.
 *  Read-only: it runs no hook and writes nothing. The session-start text is made by the hook's own code with no session, so no marker is written. */
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BurhanError } from './errors.js';
import type { Io } from '../main.js';
import { loadHookConfig } from '../hooks/core/config.mjs';
import { parseEvent, type Ctx } from '../hooks/core/lib.mjs';
import { TEST_FIRST_REMINDER } from '../hooks/core/post-edit-reminder.mjs';
import { ROUTER_HEAD, ROUTER_LINES, routerLineText } from '../hooks/core/prompt-router.mjs';
import { sessionStartLines } from '../hooks/core/session-gates.mjs';
import { skillLine, skillLineText } from '../hooks/core/skill-line.mjs';
import { SKILLS } from '../hooks/core/skill-table.mjs';
import { AUTOPILOT_START_REPORT, itemRecordsReport, ownerDecisionReport, patchCodeFiles, patchLaneReport } from '../hooks/core/turn-audit.mjs';
import { reminderLine, undecided } from '../hooks/core/understanding.mjs';

/** When a text is paid for, in the order they are printed. */
export const PAID = ['every request', 'once per session', 'per prompt', 'per edit', 'turn end', 'on demand'] as const;
export type Paid = (typeof PAID)[number];
export interface FootprintRow { paid: Paid; what: string; bytes: number }

const PAID_NOTE: Record<Paid, string> = {
  'every request': 'loaded with every request to the model (a prompt cache makes the repeats cheaper)',
  'once per session': 'at session start and again after each compaction, or once per item and phase',
  'per prompt': 'with each message you send',
  'per edit': 'after each edit of a matching file',
  'turn end': 'only when a turn-end report fires; a clean turn adds nothing (examples)',
  'on demand': 'when the agent invokes, reads or spawns it',
};

export const byteLength = (text: string): number => Buffer.byteLength(text, 'utf8');
/** The estimate printed beside every measured size: bytes ÷ 4, rounded. */
export const estimatedTokens = (bytes: number): number => Math.round(bytes / 4);

/** Whether `path` exists and its real path, every link resolved, is still inside the project's real path. */
function staysInside(project: string, path: string): boolean {
  try {
    const rel = relative(realpathSync(project), realpathSync(path));
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
  } catch { return true; } // missing: nothing to read, nothing to skip
}

/** Reads the project's files: plain files and folders inside it only, never through a link that leads outside; such paths are noted in `skipped`. */
function reader(project: string): { plain(rel: string): string | null; names(rel: string): string[]; skipped: string[] } {
  const skipped: string[] = [];
  const outside = (rel: string): boolean => {
    if (staysInside(project, join(project, rel))) return false;
    if (!skipped.includes(rel)) skipped.push(rel);
    return true;
  };
  return {
    skipped,
    /** The text of a plain file of the project, or null (missing, a folder, a link, a path that leaves the project). */
    plain(rel) {
      if (rel === '' || rel.startsWith('/') || /^[A-Za-z]:/.test(rel) || rel.split(/[\\/]/).includes('..')) return null;
      try { const path = join(project, rel); return !outside(rel) && lstatSync(path).isFile() ? readFileSync(path, 'utf8') : null; } catch { return null; }
    },
    /** The names in a folder of the project, sorted ([] when it is missing or leads outside the project). */
    names(rel) {
      try { return outside(rel) ? [] : readdirSync(join(project, rel)).sort(); } catch { return []; }
    },
  };
}

/** burhan's block of CLAUDE.md or AGENTS.md, markers included, or null when the file has none. */
function burhanBlock(text: string): string | null {
  const lines = text.split('\n');
  const begin = lines.findIndex((l) => l.replace(/\r$/, '') === '<!-- burhan:start -->');
  const end = lines.findIndex((l, i) => i > begin && l.replace(/\r$/, '') === '<!-- burhan:end -->');
  return begin === -1 || end === -1 ? null : `${lines.slice(begin, end + 1).join('\n')}\n`;
}

/** The context a hook gets, for a session start with no session id: nothing is linked and nothing is written. */
function hookCtx(project: string, env: NodeJS.ProcessEnv): Ctx {
  const ev = parseEvent(JSON.stringify({ event: 'session_start', project_dir: project }))!;
  return { ev, cfg: loadHookConfig(project, env), project, env };
}

/** Every text burhan puts in an agent's context in `target`, with its measured size and when it is paid. */
export function footprintRows(target: string, env: NodeJS.ProcessEnv = process.env): FootprintRow[] {
  return footprintScan(target, env).rows;
}

/** The rows, and the paths not read because a link leads outside the project. */
export function footprintScan(target: string, env: NodeJS.ProcessEnv = process.env): { rows: FootprintRow[]; skipped: string[] } {
  const project = resolve(target);
  const rows: FootprintRow[] = [];
  const { plain, names, skipped } = reader(project);
  const add = (paid: Paid, what: string, text: string): void => { rows.push({ paid, what, bytes: byteLength(text) }); };

  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    const text = plain(file);
    const block = text === null ? null : burhanBlock(text);
    if (block === null) continue;
    add('every request', `${file}: the burhan block`, block);
    for (const m of block.matchAll(/^@(\S+)\r?$/gm)) {
      const imported = plain(m[1]!);
      if (imported !== null) add('every request', `${m[1]} (imported by ${file})`, imported);
    }
  }

  const ctx = hookCtx(project, env);
  const start = sessionStartLines(ctx);
  if (start.length > 0) {
    add('once per session', 'session start: the gates (gates.txt, filled from the config)', start[0]!);
    if (start.length > 1) add('once per session', "session start: this project's state (state block, kit line, autopilot runs, guide lines; no session linked)", `\n\n${start.slice(1).join('\n\n')}`);
  }
  const sk = skillLine(ctx);
  add('once per session', `skill line of the prompt router (once per item and phase; again after a compaction${sk === null ? '; example: the build line' : ''})`, skillLineText(sk ?? { label: 'build', skill: SKILLS.build.name }));
  const lines = Object.values(ROUTER_LINES).map(routerLineText).sort((a, b) => byteLength(b) - byteLength(a));
  add('per prompt', 'router lines (only when the words match: at most two, the two longest here)', `${ROUTER_HEAD}\n${lines.slice(0, 2).join('\n')}`);
  let state: ReturnType<typeof undecided> = null;
  try { state = undecided(ctx); } catch { state = null; }
  if (state !== null) add('per prompt', "baseline reminder (until the project's baseline is decided)", reminderLine(state));

  add('once per session', 'test-first reminder (the first code edit per item; again after a compaction)', TEST_FIRST_REMINDER);
  const note = ctx.cfg.WF_SENSITIVE_NOTE ?? '';
  if (note !== '' && (ctx.cfg.WF_SENSITIVE_REGEX ?? '') !== '') add('per edit', 'sensitive-path note (each edit of a sensitive file)', note);
  add('once per session', 'skill line before a story, plan, review or code write (once per item and skill)', skillLineText({ label: 'build', skill: SKILLS.build.name }));

  add('turn end', 'OWNER DECISION report (one approval run with --by)', ownerDecisionReport([{ command: 'approve plan 001-example --by Owner', item: '001-example', by: 'Owner' }]));
  add('turn end', 'PATCH LANE report (two code files)', patchLaneReport([patchCodeFiles(['src/a.ts', 'src/b.ts'])]));
  add('turn end', 'AUTOPILOT START report', AUTOPILOT_START_REPORT);
  add('turn end', 'ITEM RECORDS report (a turn that wrote into the item folder; three of its problems shown)', itemRecordsReport('001-example', [
    'reviews/001-example-review.md:38 a second Findings heading in review Sub-unit 2 (the first is line 36): delete this heading, so one Findings heading holds every row',
    'reviews/001-example-review.md:61 finding 1: the number is used twice in this item (also reviews/001-example-review.md:42); each finding has its own number: give this row…',
    '001-example-implementation-plan.md:35 the box "Close-out in the state file" is ticked with no evidence after it: burhan gate tick 001-example "<gate>" --evidence "<what…',
  ], 5));

  // Claude Code loads .claude/skills; Codex reads .burhan/skills: each skill is counted once, from the first folder that has it.
  const seen = new Set<string>();
  for (const dir of ['.claude/skills', '.burhan/skills']) {
    for (const name of names(dir)) {
      const text = seen.has(name) || !name.startsWith('burhan-') ? null : plain(`${dir}/${name}/SKILL.md`);
      if (text === null) continue;
      seen.add(name);
      add('on demand', `skill ${dir}/${name}/SKILL.md`, text);
    }
  }
  for (const name of names('.burhan/phases').filter((n) => n.endsWith('.md'))) {
    const text = plain(`.burhan/phases/${name}`);
    if (text !== null) add('on demand', `phase file .burhan/phases/${name}`, text);
  }
  const commands = names('.claude/commands/burhan').length > 0 ? '.claude/commands/burhan' : '.burhan/commands';
  for (const name of names(commands).filter((n) => n.endsWith('.md'))) {
    const text = plain(`${commands}/${name}`);
    if (text !== null) add('on demand', `command ${commands}/${name}`, text);
  }
  for (const name of names('.claude/agents').filter((n) => n.startsWith('burhan-') && n.endsWith('.md'))) {
    const text = plain(`.claude/agents/${name}`);
    if (text !== null) add('on demand', `agent definition .claude/agents/${name} (each spawn)`, text);
  }
  return { rows, skipped };
}

/** The bytes of one class of rows. */
export const paidBytes = (rows: FootprintRow[], paid: Paid): number => rows.filter((r) => r.paid === paid).reduce((n, r) => n + r.bytes, 0);

/** Prints the rows, grouped by when they are paid, each with its measured bytes and its estimated tokens. Exit 0; a target that is not a folder: exit 2. */
export function footprint(o: { target: string; env?: NodeJS.ProcessEnv }, io: Io): number {
  let st;
  try { st = statSync(o.target); } catch { st = null; }
  if (st === null || !st.isDirectory()) throw new BurhanError(`footprint: ${resolve(o.target)} is not a folder`);
  const { rows, skipped } = footprintScan(o.target, o.env);
  const out: string[] = [
    `burhan footprint — what burhan puts in an agent's context in ${resolve(o.target)}`,
    'Bytes are measured; tokens are an estimate (bytes ÷ 4), not a count from a model. Nothing was run or written.',
  ];
  const size = (bytes: number): string => `${String(bytes).padStart(7)} B  ~${String(estimatedTokens(bytes)).padStart(6)} tokens`;
  for (const paid of PAID) {
    const mine = rows.filter((r) => r.paid === paid);
    if (mine.length === 0) continue;
    out.push('', `${paid} — ${PAID_NOTE[paid]}`, ...mine.map((r) => `${size(r.bytes)}  ${r.what}`), `${size(paidBytes(rows, paid))}  total`);
  }
  if (skipped.length > 0) out.push('', ...skipped.map((rel) => `skipped: ${rel} (a link that leads outside the project)`));
  io.stdout(`${out.join('\n')}\n`);
  return 0;
}
