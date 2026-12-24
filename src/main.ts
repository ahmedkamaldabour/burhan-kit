import { parseArgs } from 'node:util';
import { BurhanError } from './lib/errors.js';
import { install, parseAgents } from './lib/install.js';
import { readVersion } from './lib/kit.js';
import { changed } from './lib/changed.js';
import { uninstall } from './lib/uninstall.js';
import { doctor } from './lib/doctor.js';
import { prBody } from './lib/pr-body.js';
import { evidence, projectRoot } from './lib/evidence.js';
import { findProject } from './lib/find-project.js';
import { fullRunFor, fullRunLine } from './lib/full-run.js';
import { stats } from './lib/stats.js';
import { status } from './lib/status.js';
import { useItem } from './lib/use.js';
import { realTarget } from './lib/fs-safe.js';
import { itemCheck, openProblemLines } from './lib/item-check.js';
import { itemNew } from './lib/item-new.js';
import { itemSet } from './lib/item-set.js';
import { gateTick } from './lib/gate-tick.js';
import { stateCompact } from './lib/state-compact.js';
import { stateClose, stateSet, stateShow } from './lib/state-set.js';
import { reviewAdd } from './lib/review-add.js';
import { approve } from './lib/approve.js';
import { deviationAdd, deviationDone, deviationResolve } from './lib/deviation.js';
import { findingAdd, findingDecide, findingDecideMany, findingDiscover, findingList } from './lib/finding.js';
import { itemFinish } from './lib/item-finish.js';
import { itemList } from './lib/item-list.js';
import { itemClose } from './lib/item-close.js';
import { autopilotDecided, autopilotDone, autopilotPark, autopilotPr, autopilotPush, autopilotReport, autopilotStart, autopilotStatus, autopilotStop } from './lib/autopilot.js';
import { autopilotPlan } from './lib/autopilot-plan.js';
import { autopilotResume } from './lib/autopilot-resume.js';
import { realRunner, type Runner } from './lib/autopilot-git.js';
import { itemIdForReport, itemRecordsQuiet, verify } from './lib/verify.js';
import { guide } from './lib/guide.js';
import { printAdvice } from './lib/skill-advice.js';
import { memoryAffected, memoryCheck, memoryStatus } from './lib/memory.js';
import { inspectCommand } from './lib/inspect.js';
import { footprint } from './lib/footprint.js';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { statSync } from 'node:fs';
import { clackPrompter, numberedPrompter, withFallback } from './lib/setup/prompter.js';
import { runWizard } from './lib/setup/wizard.js';
import type { KitSeam } from './lib/kit-install.js';
import { agentInstructions, runAnswers } from './lib/setup/agent.js';
import { messages } from './lib/setup/messages.js';
import { parseSetArgs, setStack, stackInstructions } from './lib/setup/stack.js';
import type { SetupFilesystem } from './lib/setup/engine.js';

const CONFLICTING_SETUP_FLAG_PAIRS = [
  ['agent', 'answers'],
  ['agent', 'apply'],
  ['agent', 'set'],
  ['agent', 'stack'],
  ['stack', 'set'],
  ['stack', 'answers'],
] as const;

const SETUP_FLAG_NAMES = {
  agent: '--agent', answers: '--answers', apply: '--apply', set: '--set', stack: '--stack',
} as const;

const isDir = (p: string): boolean => { try { return statSync(p).isDirectory(); } catch { return false; } };

export interface Io { stdout(s: string): void; stderr(s: string): void; cwd: string; /** stdin and stdout are both terminals: only then may a prompt be shown. */ interactive?: boolean }

export const USAGE = `usage: burhan <command> [options]

  init [dir] --agents claude[,codex] [--apply] [--no-bootstrap] [--allow-outside-links]
                       install the kit into a project (dir defaults to the current directory)
  upgrade [dir] [--agents …] [--apply] [--no-bootstrap] [--allow-outside-links]
                       refresh an installed project (agents default to the installed ones)
  status [dir] [--write] [--force] [--docs <path>]
                       list work items; --write regenerates <docs>/README.md
  stats [dir] [--docs <path>] [--json]
                       routes, QC verdicts, self vs independent QC, escaped defects, phase timing, evidence
  changed [dir] --item <slug> [--docs <path>] [--json]
                       files changed since the commit the story was verified at (re-check only those)
  evidence [dir] [--item <slug>] [--session <id>] [--last N] [--json]
                       the evidence ledger: every command with its exit code, in order, per turn (with --item: ends with the full run line)
  pr-body [dir] --item <slug> [--docs <path>]
                       a pull-request description from the item's files (read-only; for gh pr create --body-file)
  setup [dir] [--lang en|ar] [--allow-outside-links]
                       guided setup in a terminal (also: no command at all); shows a summary before writing anything
  setup [dir] --agent [--lang en|ar]
                       print the questions and rules for an AI agent to ask, with the recommended answers
  setup [dir] --answers <file> [--apply] [--allow-outside-links]
                       show (or, with --apply, write) the setup for the answers in a JSON file
  setup [dir] --stack  print the first-use instructions for an AI agent
  setup [dir] --set check=<cmd|none> [code=<re>] [test=<re>] [evidence=<re>] [full=<re>] [sensitive=<p;q>] [--force] [--allow-outside-links]
                       save the project's check command (runs it once first) and, if given, what counts as code, tests, proof and the whole-suite run; check= may be left out once a check is saved
  uninstall [dir] [--apply] [--all]
                       remove burhan from a project; keeps workflow.config, bindings.md, local/ and your work files unless --all
  inspect [dir] [--json]
                       read-only, bounded look at the tree (names only, no LLM): brownfield or greenfield, the important files
  memory check [dir]   read-only check of the project memory (.burhan/PROJECT.md, .burhan/context/): fact shape,
                       duplicate IDs, one state per ID, merge markers, secret-looking text (exit 1 on a fail)
  memory status [dir]  each fact fresh / changed / missing / unchecked, from the evidence hashes (no Git needed);
                       changed does not mean false
  memory affected [dir] --since <ref>
                       the facts whose evidence files changed since <ref> (needs Git)
  doctor [dir]         read-only health check: runtime, install, config, hook wiring, state (exit 1 on a fail)
  footprint [dir]      read-only: what burhan puts in an agent's context here (always-loaded files, session start, prompt and edit lines,
                       turn-end reports, skills, phase files, commands, agents), in measured bytes and estimated tokens (bytes ÷ 4); runs no hook, writes nothing
  use <slug>           validate an in-Now item; the turn-end hook links this session
  item new <slug> --type <t> --scope <s> [--docs <path>]
                       create an item's files from the templates (by route), with **Contract:** 1, and its block in Now
  item set <slug> plan <status> [--reopen <why>] | unit <N> <status> | findings concluded
                       move a plan or sub-unit status one step along its ladder (Reviewed needs a review section; Approved is set by approve;
                       --reopen reopens a Completed plan whose QC passed and records why)
  gate tick <slug> <gate> [--evidence <text>]
                       tick a gate of the plan's checklist when its evidence exists (or is given)
  state compact [--apply]
                       shorten the closed items' old lines in the state file: a dry run unless --apply; never touches a "### " block; the old text goes to the item's <slug>-state-notes.md first
  state show [<slug>]  print an item's block under Now, or list the blocks; writes nothing
  state set <slug> <Label> <value>
                       change the line "- **<Label>:** …" of that item's block in the state file, under a lock; no other byte changes (a value that starts with - goes after --)
  state close <slug> --outcome <state> --commit <id> --folder <path> [--docs <path>]
                       replace the item's block with its one closed line; the outcome must be the item's index state
  guide [slug] [--json]
                       the item's stage, whether code edits are authorized now, the process skill to run, the next step, and whether a passing full run exists after the last code edit
  verify <slug> [--docs <path>] -- <command> [args]
                       run a proof command without a shell, show how it ended, and record it in the item's folder (command, exit code, time, code state)
  item finish <slug> [--evidence <text>]
                       complete the plan: every sub-unit Reviewed, every gate the route needs ticked, a proof (a burhan verify record on the current code state, or the hook ledger)
  item list [dir] [--docs <path>]
                       one line per work item: the full id, the route and the state (the rows of status, in the same order; read-only, nothing is written)
  item close <slug> --already-satisfied <reason> --by <owner name> [--docs <path>]
                       close an item whose story the code already satisfies: the owner's decision (an agent's name is refused), with a written reason kept in <slug>-already-satisfied.md; refused for a plan In progress, Completed, Paused or Superseded
  review add <slug> --kind review|qc|verification --by <who> [--unit N] [--verdict V] [--round N] [--text T]
                       write a review section or report with Performed by in the exact form
  approve story|plan|qc <slug> --by <name> | --under autopilot:<run id>
                       write an approval in the exact form and tick its gate (the approval is a person's; under a live autopilot run the agent writes it with --under, stamped pre-authorized by the owner who started the run)
  deviation add <slug> --unit N --what <t> --where <w> --output <o> [--apply "<why no decision is needed>"] [--finding <n>]
                       record a step that did not go as the build spec said: the executor stops until the owner decides; with --apply the row is applied at once (a problem that needs no decision: the agent fixes it and reports it); with --finding the row names the finding it fixes: item finish waits for that finding's decision, and a fixed one points to the row
  deviation resolve <slug> <n> --approved|--rejected --by <name> | --under autopilot:<run id> [--decision <t>]
                       write the owner's decision on an open deviation (the decision is a person's; under a run --decision is the agent's recommendation and why, and the choice is listed as autopilot-decided)
  deviation done <slug> <n> --in unit:<N>
                       write where an approved deviation was carried out in its row (your own claim: item finish asks for it, item check reads only its form)
  finding add <slug> --in review:<unit>|qc[:<round>] (--severity <S> --text <t> | --none)
                       add one finding to a review section or QC report (a row of its findings table, with no decision), or write "No findings."
  finding list <slug>  every finding with its decision, and the grouped question for the owner about the ones with none (read-only)
  finding decide <slug> <n> (--fixed unit:<N>|deviation:<n> | --discovery <file> [--outside <why>] | --accepted <reason>) --by <owner name> | --under autopilot:<run id>
                       write the owner's decision on one finding (a person's decision; a Critical is never accepted; under a run the agent fixes a finding or leaves a non-Critical one to a discovery, and never accepts)
  finding decide <slug> --said <the owner's words> --by <owner name> --entry "<n> fixed unit:<N>|deviation:<n>" | "<n> discovery <file>[ | <why outside>]" | "<n> accepted <reason>" ...
                       write the owner's answer on several findings in one run, each --entry one finding; the owner's words are kept in every row (the checks of one decision; nothing is written when one entry is refused); under a run, --under autopilot:<run id> stands in place of --said and --by
  finding discover <slug> --by <owner name> | --under autopilot:<run id>
                       open a discovery file (and its index line) for every finding with no decision, a Critical excepted, and record each as the decision
  autopilot plan --stories <id,id,…> [--docs <path>]
                       read-only: lists the stories of a would-be run in order, each with its route and state and a WARNING line for each architectural story or one whose routing reason names a scope escalator; writes nothing and is not an authorization (the agent may run it)
  autopilot start --by <owner name> --stories <id,id,…> [--hours N] [--max-items N] [--max-failures N] [--id <run id>]
                       the owner's advance authorization for one run: records who, which stories, the limits and the deadline under .burhan/local/autopilot/<run id>/, creates the branch autopilot/<run id> and checks it out (without --id the run id is the local date, each story's number with the first words of its name, and the owner's name, 80 characters or fewer, -2 for a repeat); the agent never runs it, and it is refused when stdin or stdout is not a terminal
  autopilot status [<run id>]
                       one line per run, or one run in full: standing, limits, stories, the approvals made under the authorization and the choices the agent made (read-only)
  autopilot resume <run id> [--docs <path>]
                       read-only, for after an interruption: what is done, parked and pending, where the current story stands (from its item files and git) and the one next step; it revives nothing, and for a run that cannot go on it prints the owner's start command for the stories not reached (the agent may run it)
  autopilot stop <run id> [--reason <text>]
                       the kill switch: creates the file STOP in the run's folder; from then on --under is refused
  autopilot done <run id> <slug> --commit <sha>
                       the story is finished (it must be QC PASS or Done (no QC)); the run goes on with the next story
  autopilot park <run id> <slug> --reason <text>
                       a problem stops this story only: its plan is set to Paused, a story that depends on it is parked too, and the run counts one failure in a row
  autopilot decided <run id> --story <slug> --question <q> --options "a | b" --chosen <a> --why <the recommendation> [--ac <AC ids>]
                       record a choice the agent made with its recommendation (autopilot-decided); the final report lists it
  autopilot report <run id>
                       write the final report of the run to report.md in its folder, in the chat language of the bindings (Arabic or English) with local times, and print the line to read first
  autopilot push <run id>
                       push the run's own branch to origin, never forced: the one push a run makes through the kit (refused after the kill switch or the deadline, and when git is on another branch)
  autopilot pr <run id> [--docs <path>]
                       open ONE draft pull request for the run with gh (its body is the final report and each finished story's pr-body); without gh it says the pull request was not opened and prints the command; it never merges
  item check <slug> [--docs <path>]
                       check an item's files against the written contract; names every fault (exit 1 only for a file with **Contract:** 1)
  --version | --help
  <command> --help | -h   the usage lines of that command; <command> <subcommand> --help prints those of one subcommand

Without --apply, init, upgrade and uninstall are a dry run: they print what they would do and change nothing.
`;

/** The line after a mistake in the command line: the full usage is for --help. */
const POINTER = 'burhan --help lists every command; burhan <command> --help shows one';

const USAGE_SUBCOMMANDS = ['item', 'state', 'deviation', 'finding', 'review', 'gate', 'memory', 'autopilot'];

/** The usage lines of one command, or of one subcommand of it: the entries of `USAGE` itself, so there is one wording and it cannot drift. An entry is a line with two spaces and a
 *  lowercase word, then the lines indented further. null when `USAGE` has no entry for the command. A subcommand that names no entry gives all the entries of the command. */
export function usageFor(command: string, sub?: string): string | null {
  const entries: Array<{ command: string; sub: string | null; text: string }> = [];
  for (const line of USAGE.split('\n')) {
    const head = /^ {2}([a-z][a-z-]*)(?: ([a-z]+))?/.exec(line);
    if (head !== null) entries.push({ command: head[1]!, sub: USAGE_SUBCOMMANDS.includes(head[1]!) ? head[2] ?? null : null, text: line });
    else if (/^ {10,}\S/.test(line) && entries.length > 0) entries[entries.length - 1]!.text += `\n${line}`;
  }
  const own = entries.filter((e) => e.command === command);
  if (own.length === 0) return null;
  const one = sub === undefined ? [] : own.filter((e) => e.sub === sub);
  return `${(one.length > 0 ? one : own).map((e) => e.text).join('\n')}\n`;
}

/** `--help` or `-h` after a command and before any `--` (what follows `--` is the command's own): the text to print, or null when it is not a help request. */
function helpText(cmd: string | undefined, rest: string[]): string | null {
  if (cmd === undefined || cmd.startsWith('-') || cmd === 'help') return null;
  const cut = rest.indexOf('--');
  const own = cut === -1 ? rest : rest.slice(0, cut);
  if (!own.includes('--help') && !own.includes('-h')) return null;
  const all = usageFor(cmd);
  for (const a of own) { if (a.startsWith('-')) continue; const one = usageFor(cmd, a); if (one !== all) return one; } // the first word that names a subcommand: an option's value before it names none
  return all;
}

/** `seams` are for tests: `unnumberedItems` makes `item new` use the plain slug as the folder name (an item in the older shape), so the tests of the other commands keep their names. */
export interface Seams { unnumberedItems?: boolean; /** runs git and gh for the autopilot commands: a test hands one that records the calls, so nothing real is pushed or opened */ runner?: Runner;
  /** the install step of `init` and `setup` (what it looks at and the program it starts): the CLI entry hands the real ones, a test hands a probe and a runner that records. Left out, no install step is planned. */ kitInstall?: KitSeam }

export async function runCli(argv: string[], io: Io, setupFilesystem?: SetupFilesystem, seams: Seams = {}): Promise<number> {
  const [cmd, ...rest] = argv;
  let here: string | undefined;
  /** The folder a command works on: the nearest folder at or above `dir` (default: the current one) that holds .burhan/WORKFLOW.md, said on
   *  stderr when it is not that folder; with no install there or above, the folder as given (as before). `init` never calls this. */
  const at = (dir?: string): string => {
    const given = dir ?? io.cwd;
    const start = resolve(io.cwd, given);
    const found = isDir(start) ? findProject(start) : null; // a folder that does not exist, or a file: as given, so the command refuses it as before
    if (found === null || found === start) return (here = given);
    io.stderr(`project: ${found}\n`);
    return (here = found);
  };
  const advise = (code: number, slug: string | undefined, docs: string | undefined, withNext = true): number => { if (code === 0) printAdvice(here ?? io.cwd, slug, io, docs, withNext); return code; };
  const help = helpText(cmd, rest);
  if (help !== null) { io.stdout(help); return 0; }
  try {
    switch (cmd) {
      case 'init': case 'upgrade': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { agents: { type: 'string' }, apply: { type: 'boolean' }, 'no-bootstrap': { type: 'boolean' }, 'allow-outside-links': { type: 'boolean' }, 'allow-outside-settings': { type: 'boolean' } },
        });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        if (cmd === 'init' && values.agents === undefined) { io.stderr('burhan: init needs --agents claude[,codex]\n'); io.stderr('burhan init --help shows its options\n'); return 2; }
        return install({
          mode: cmd, target: cmd === 'init' ? positionals[0] ?? io.cwd : at(positionals[0]),
          agents: values.agents === undefined ? null : parseAgents(values.agents),
          apply: values.apply === true, bootstrap: values['no-bootstrap'] !== true, allowOutsideSettings: values['allow-outside-links'] === true || values['allow-outside-settings'] === true,
          // init installs a kit that is not there; upgrade only names it (and updates a private copy that is another version)
          ...(seams.kitInstall === undefined ? {} : { kit: { seam: seams.kitInstall, whenMissing: cmd === 'init' ? 'install' as const : 'say' as const } }),
        }, io);
      }
      case 'status': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { write: { type: 'boolean' }, force: { type: 'boolean' }, docs: { type: 'string' } },
        });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        const target = at(positionals[0]);
        // The open items whose files hold a problem are named on stderr, so the index on stdout stays what --write saves.
        return status({ target, write: values.write === true, force: values.force === true, docs: values.docs, after: (items, docsAbs) => { for (const l of openProblemLines(realTarget(target), docsAbs, items)) io.stderr(`${l}\n`); } }, io);
      }
      case 'changed': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { item: { type: 'string' }, docs: { type: 'string' }, json: { type: 'boolean' } },
        });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return changed({ target: at(positionals[0]), item: values.item, docs: values.docs, json: values.json === true }, io);
      }
      case 'evidence': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { item: { type: 'string' }, session: { type: 'string' }, last: { type: 'string' }, json: { type: 'boolean' } },
        });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        const target = at(positionals[0]);
        const root = projectRoot(target);
        const item = values.item === undefined ? undefined : itemIdForReport(root, values.item); // a number or a plain slug names the item's full id
        const records = item !== undefined && values.json !== true ? itemRecordsQuiet(root, item) : undefined;
        const code = evidence({ target, item, session: values.session, last: values.last, json: values.json === true, records }, io);
        if (code === 0 && item !== undefined && values.json !== true) io.stdout(`${fullRunLine(fullRunFor(root, process.env, { slug: item, records }))}\n`);
        return code;
      }
      case 'stats': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { docs: { type: 'string' }, json: { type: 'boolean' } },
        });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return stats({ target: at(positionals[0]), docs: values.docs, json: values.json === true }, io);
      }
      case 'pr-body': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { item: { type: 'string' }, docs: { type: 'string' } },
        });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return prBody({ target: at(positionals[0]), item: values.item, docs: values.docs }, io);
      }
      case 'uninstall': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { apply: { type: 'boolean' }, all: { type: 'boolean' } },
        });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return uninstall({ target: at(positionals[0]), apply: values.apply === true, all: values.all === true }, io);
      }
      case 'doctor': {
        const { positionals } = parseArgs({ args: rest, allowPositionals: true, strict: true, options: {} });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return doctor({ target: at(positionals[0]) }, io);
      }
      case 'footprint': {
        const { positionals } = parseArgs({ args: rest, allowPositionals: true, strict: true, options: {} });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return footprint({ target: at(positionals[0]) }, io);
      }
      case 'inspect': {
        const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, strict: true, options: { json: { type: 'boolean' } } });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return inspectCommand(at(positionals[0]), values.json === true, io);
      }
      case 'memory': {
        const [sub, ...args] = rest;
        if (sub !== 'check' && sub !== 'status' && sub !== 'affected') throw new BurhanError(`memory needs a subcommand: check, status or affected${sub === undefined ? '' : ` (not "${sub}")`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: sub === 'affected' ? { since: { type: 'string' } } : {} });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        const dir = at(positionals[0]);
        if (sub === 'status') return memoryStatus(dir, io);
        if (sub === 'affected') return memoryAffected(dir, values.since as string | undefined, io);
        return memoryCheck(dir, io);
      }
      case 'item': {
        const [sub, ...args] = rest;
        if (sub !== 'check' && sub !== 'new' && sub !== 'set' && sub !== 'finish' && sub !== 'list' && sub !== 'close') throw new BurhanError(`item needs a subcommand: check, new, set, finish, list or close${sub === undefined ? '' : `, not "${sub}"`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, ...(sub === 'new' ? { type: { type: 'string' }, scope: { type: 'string' } } : {}), ...(sub === 'finish' ? { evidence: { type: 'string' } } : {}), ...(sub === 'set' ? { reopen: { type: 'string' } } : {}), ...(sub === 'close' ? { 'already-satisfied': { type: 'string' }, by: { type: 'string' } } : {}) } });
        if (sub === 'set') return advise(itemSet(at(), positionals[0], positionals.slice(1), io, values.docs, (values as { reopen?: string }).reopen), positionals[0], values.docs);
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        if (sub === 'finish') return advise(itemFinish(at(), positionals[0], io, { evidence: (values as { evidence?: string }).evidence, docs: values.docs }), positionals[0], values.docs, false);
        if (sub === 'new') return advise(itemNew(at(), { slug: positionals[0], type: values.type as string | undefined, scope: values.scope as string | undefined, docs: values.docs }, io, seams.unnumberedItems === true ? positionals[0] ?? null : null), positionals[0], values.docs, false);
        if (sub === 'list') return itemList({ target: at(positionals[0]), docs: values.docs }, io);
        if (sub === 'close') return itemClose(at(), positionals[0], { alreadySatisfied: (values as { 'already-satisfied'?: string })['already-satisfied'], by: (values as { by?: string }).by, docs: values.docs }, io);
        return itemCheck(at(), positionals[0], io, values.docs);
      }
      case 'guide': {
        const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, json: { type: 'boolean' } } });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return guide(at(), positionals[0], io, { json: values.json === true, docs: values.docs });
      }
      case 'review': {
        const [sub, ...args] = rest;
        if (sub !== 'add') throw new BurhanError(`review needs a subcommand: add${sub === undefined ? '' : `, not "${sub}"`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, kind: { type: 'string' }, unit: { type: 'string' }, by: { type: 'string' }, verdict: { type: 'string' }, round: { type: 'string' }, text: { type: 'string' } } });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
        return reviewAdd(at(), positionals[0], values, io);
      }
      case 'approve': {
        const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, by: { type: 'string' }, under: { type: 'string' } } });
        if (positionals.length > 2) throw new BurhanError(`unexpected argument: ${positionals[2]}`);
        return advise(approve(at(), positionals[0], positionals[1], values, io), positionals[1], values.docs);
      }
      case 'deviation': {
        const [sub, ...args] = rest;
        if (sub !== 'add' && sub !== 'resolve' && sub !== 'done') throw new BurhanError(`deviation needs a subcommand: add, resolve or done${sub === undefined ? '' : `, not "${sub}"`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, unit: { type: 'string' }, what: { type: 'string' }, where: { type: 'string' }, output: { type: 'string' }, apply: { type: 'string' }, finding: { type: 'string' }, approved: { type: 'boolean' }, rejected: { type: 'boolean' }, by: { type: 'string' }, under: { type: 'string' }, decision: { type: 'string' }, in: { type: 'string' } } });
        if (values.in !== undefined && sub !== 'done') throw new BurhanError('--in is only for deviation done');
        if (values.finding !== undefined && sub !== 'add') throw new BurhanError('--finding is only for deviation add');
        if (values.under !== undefined && sub !== 'resolve') throw new BurhanError('--under is only for deviation resolve');
        if (positionals.length > (sub === 'add' ? 1 : 2)) throw new BurhanError(`unexpected argument: ${positionals[sub === 'add' ? 1 : 2]}`);
        if (sub === 'add') return deviationAdd(at(), positionals[0], values, io);
        if (sub === 'done') return advise(deviationDone(at(), positionals[0], positionals[1], values, io), positionals[0], values.docs);
        return advise(deviationResolve(at(), positionals[0], positionals[1], values, io), positionals[0], values.docs);
      }
      case 'finding': {
        const [sub, ...args] = rest;
        if (sub !== 'add' && sub !== 'list' && sub !== 'decide' && sub !== 'discover') throw new BurhanError(`finding needs a subcommand: add, list, decide or discover${sub === undefined ? '' : `, not "${sub}"`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, in: { type: 'string' }, severity: { type: 'string' }, text: { type: 'string' }, none: { type: 'boolean' }, by: { type: 'string' }, fixed: { type: 'string' }, discovery: { type: 'string' }, accepted: { type: 'string' }, outside: { type: 'string' }, said: { type: 'string' }, entry: { type: 'string', multiple: true }, under: { type: 'string' } } });
        if (positionals.length > (sub === 'decide' ? 2 : 1)) throw new BurhanError(`unexpected argument: ${positionals[sub === 'decide' ? 2 : 1]}`);
        if ((values.said !== undefined || values.entry !== undefined) && sub !== 'decide') throw new BurhanError('--said and --entry are only for finding decide');
        if (values.under !== undefined && sub !== 'decide' && sub !== 'discover') throw new BurhanError('--under is only for finding decide and finding discover');
        if (sub === 'add') return findingAdd(at(), positionals[0], values, io);
        if (sub === 'list') return findingList(at(), positionals[0], values, io);
        if (values.said !== undefined || values.entry !== undefined) {
          if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]} (finding decide with --entry takes the item only: each --entry carries its finding number)`);
          if (values.fixed !== undefined || values.discovery !== undefined || values.accepted !== undefined || values.outside !== undefined) throw new BurhanError('--said and --entry stand apart from --fixed, --discovery, --accepted and --outside: each --entry carries its own decision');
          return findingDecideMany(at(), positionals[0], values, io);
        }
        if (sub === 'discover') return findingDiscover(at(), positionals[0], values, io);
        return findingDecide(at(), positionals[0], positionals[1], values, io);
      }
      case 'autopilot': {
        const [sub, ...args] = rest;
        const own: Record<string, string[]> = {
          start: ['docs', 'by', 'stories', 'id', 'hours', 'max-items', 'max-failures'], status: [], stop: ['reason'], done: ['commit', 'docs'], park: ['reason', 'docs'],
          decided: ['story', 'question', 'options', 'chosen', 'why', 'ac', 'docs'], report: ['docs'], push: [], pr: ['docs'], plan: ['docs', 'stories'], resume: ['docs'],
        };
        if (sub === undefined || !Object.hasOwn(own, sub)) throw new BurhanError(`autopilot needs a subcommand: ${Object.keys(own).join(', ')}${sub === undefined ? '' : `, not "${sub}"`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, by: { type: 'string' }, stories: { type: 'string' }, id: { type: 'string' }, hours: { type: 'string' }, 'max-items': { type: 'string' }, 'max-failures': { type: 'string' }, reason: { type: 'string' }, commit: { type: 'string' }, story: { type: 'string' }, question: { type: 'string' }, options: { type: 'string' }, chosen: { type: 'string' }, why: { type: 'string' }, ac: { type: 'string' } } });
        for (const name of Object.keys(values)) if (!own[sub]!.includes(name)) throw new BurhanError(`--${name} is not an option of autopilot ${sub}`);
        const arity = { start: 0, status: 1, stop: 1, done: 2, park: 2, decided: 1, report: 1, push: 1, pr: 1, plan: 0, resume: 1 }[sub as 'start']; // the most positionals the subcommand takes
        if (positionals.length > arity) throw new BurhanError(`unexpected argument: ${positionals[arity]}`);
        if (sub === 'start') return autopilotStart(at(), { by: values.by, stories: values.stories, id: values.id, hours: values.hours, maxItems: values['max-items'], maxFailures: values['max-failures'], docs: values.docs }, io, seams.runner ?? realRunner);
        if (sub === 'plan') return autopilotPlan(at(), { stories: values.stories, docs: values.docs }, io);
        if (sub === 'status') return autopilotStatus(at(), positionals[0], io);
        if (sub === 'resume') return autopilotResume(at(), positionals[0], { docs: values.docs }, io, seams.runner ?? realRunner);
        if (sub === 'stop') return autopilotStop(at(), positionals[0], { reason: values.reason }, io);
        if (sub === 'done') return autopilotDone(at(), positionals[0], positionals[1], { commit: values.commit, docs: values.docs }, io, seams.runner ?? realRunner);
        if (sub === 'park') return autopilotPark(at(), positionals[0], positionals[1], { reason: values.reason, docs: values.docs }, io);
        if (sub === 'decided') return autopilotDecided(at(), positionals[0], { story: values.story, question: values.question, options: values.options, chosen: values.chosen, why: values.why, ac: values.ac, docs: values.docs }, io);
        if (sub === 'push') return autopilotPush(at(), positionals[0], io, seams.runner ?? realRunner);
        if (sub === 'pr') return autopilotPr(at(), positionals[0], { docs: values.docs }, io, seams.runner ?? realRunner);
        return autopilotReport(at(), positionals[0], { docs: values.docs }, io, seams.runner ?? realRunner);
      }
      case 'gate': {
        const [sub, ...args] = rest;
        if (sub !== 'tick') throw new BurhanError(`gate needs a subcommand: tick${sub === undefined ? '' : `, not "${sub}"`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, evidence: { type: 'string' } } });
        if (positionals.length > 2) throw new BurhanError(`unexpected argument: ${positionals[2]}`);
        return gateTick(at(), positionals[0], positionals[1], io, { evidence: values.evidence, docs: values.docs });
      }
      case 'state': {
        const [sub, ...args] = rest;
        if (sub !== 'compact' && sub !== 'show' && sub !== 'set' && sub !== 'close') throw new BurhanError(`state needs a subcommand: compact, show, set or close${sub === undefined ? '' : `, not "${sub}"`}`);
        const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { docs: { type: 'string' }, apply: { type: 'boolean' }, outcome: { type: 'string' }, commit: { type: 'string' }, folder: { type: 'string' } } });
        const own: Record<string, string[]> = { compact: ['docs', 'apply'], show: [], set: [], close: ['docs', 'outcome', 'commit', 'folder'] };
        for (const name of Object.keys(values)) if (!own[sub]!.includes(name)) throw new BurhanError(`--${name} is not an option of state ${sub}`);
        if (sub === 'show') {
          if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]}`);
          return stateShow(at(), positionals[0], io);
        }
        if (sub === 'set') {
          if (positionals.length !== 3) throw new BurhanError('state set needs <slug> <Label> <value> (a value that starts with - goes after --)');
          return stateSet(at(), positionals[0]!, positionals[1]!, positionals[2]!, io);
        }
        if (sub === 'close') {
          if (positionals.length !== 1) throw new BurhanError('state close needs exactly one item slug');
          return stateClose(at(), positionals[0]!, { outcome: values.outcome, commit: values.commit, folder: values.folder, docs: values.docs }, io);
        }
        if (positionals.length > 0) throw new BurhanError(`unexpected argument: ${positionals[0]}`);
        return stateCompact(at(), io, { apply: values.apply === true, docs: values.docs });
      }
      case 'verify': {
        const cut = rest.indexOf('--');
        const own = cut === -1 ? rest : rest.slice(0, cut);
        const command = cut === -1 ? [] : rest.slice(cut + 1);
        const { values, positionals } = parseArgs({ args: own, allowPositionals: true, strict: true, options: { docs: { type: 'string' } } });
        if (positionals.length > 1) throw new BurhanError(`unexpected argument: ${positionals[1]} (the command goes after --)`);
        return verify(at(), positionals[0], command, io, { docs: values.docs });
      }
      case 'use': {
        if (rest.length !== 1) throw new BurhanError('use needs exactly one item slug');
        return useItem(at(), rest[0], io);
      }
      case 'setup': {
        const { values, positionals } = parseArgs({
          args: rest, allowPositionals: true, strict: true,
          options: { lang: { type: 'string' }, stack: { type: 'boolean' }, set: { type: 'boolean' }, force: { type: 'boolean' }, agent: { type: 'boolean' }, answers: { type: 'string' }, apply: { type: 'boolean' }, 'allow-outside-links': { type: 'boolean' }, 'allow-outside-settings': { type: 'boolean' } },
        });
        const allowOutside = values['allow-outside-links'] === true || values['allow-outside-settings'] === true;
        const lang = values.lang ?? 'en';
        if (lang !== 'en' && lang !== 'ar') throw new BurhanError(`--lang must be en or ar, not "${lang}"`);
        const setupFlags = {
          agent: values.agent === true,
          answers: values.answers !== undefined,
          apply: values.apply === true,
          set: values.set === true,
          stack: values.stack === true,
        };
        for (const [first, second] of CONFLICTING_SETUP_FLAG_PAIRS) {
          if (setupFlags[first] && setupFlags[second]) {
            throw new BurhanError(messages(lang).agent.conflictingFlags(SETUP_FLAG_NAMES[first], SETUP_FLAG_NAMES[second]));
          }
        }
        // With --set the KEY=VALUE pairs are the positionals that contain "="; a quoted `check=npm test` stays one argument.
        const pairs = values.set ? positionals.filter((x) => x.includes('=')) : [];
        const dirs = positionals.filter((x) => !pairs.includes(x));
        if (dirs.length > 1) throw new BurhanError(`unexpected argument: ${dirs[1]}`);
        const target = at(dirs[0]);
        if (values.agent) { io.stdout(agentInstructions(target, lang, homedir())); return 0; }
        if (values.answers !== undefined) return runAnswers(target, values.answers, values.apply === true, io, lang, homedir(), setupFilesystem, { allowOutside, kitInstall: seams.kitInstall });
        if (values.apply) throw new BurhanError('--apply needs --answers <file>');
        if (values.stack) { io.stdout(stackInstructions(lang) + '\n'); return 0; }
        if (values.set) return await setStack(target, parseSetArgs(pairs), { force: values.force === true, allowOutside }, io);
        return await setupWizard(target, io, lang, allowOutside, seams.kitInstall);
      }
      case '--version': case '-v':
        io.stdout(readVersion() + '\n'); return 0;
      case '--help': case '-h': case 'help':
        io.stdout(USAGE); return 0;
      case undefined:
        if (io.interactive) return await setupWizard(at(), io, 'en', false, seams.kitInstall);
        io.stderr('burhan: no command given\n'); io.stderr(`${POINTER}\n`); return 2;
      default:
        io.stderr(`burhan: unknown command: ${cmd}\n`); io.stderr(`${POINTER}\n`); return 2;
    }
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    if (e instanceof BurhanError || code.startsWith('ERR_PARSE_ARGS')) { io.stderr(`burhan: ${(e as Error).message}\n`); return 2; }
    throw e;
  }
}

/** The terminal wizard: clack when it loads, numbered lists when it does not or breaks mid-way (AC-08). */
async function setupWizard(target: string, io: Io, lang: 'en' | 'ar', allowOutside: boolean, kitInstall?: KitSeam): Promise<number> {
  if (!io.interactive) { io.stderr(messages(lang).wizard.terminalOnly + '\n'); return 2; }
  const numbered = (): ReturnType<typeof numberedPrompter> => numberedPrompter(process.stdin, process.stdout);
  const clack = await clackPrompter();
  const p = clack ? withFallback(clack, numbered) : numbered();
  try { return await runWizard(target, io, p, lang, homedir(), allowOutside, kitInstall?.probe, kitInstall); }
  finally { p.close?.(); }
}
