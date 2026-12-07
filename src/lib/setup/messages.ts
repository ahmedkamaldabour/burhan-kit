import type { Agent } from '../bootstrap.js';
import type { ExistingHook } from '../hooks-merge.js';
import type { HiddenFolder } from '../committed-files.js';

export type Lang = 'en' | 'ar';
export interface Option { value: string; label: string; hint?: string }
export interface Question<I extends string = 'agents' | 'mode' | 'docs' | 'discovery'> { id: I; ask: string; options: Option[] }

/** The install questions (AC-04). Plain words only: no setting names, patterns or internal terms. */
export const QUESTIONS: Record<Lang, Question[]> = {
  en: [
    { id: 'agents', ask: 'Which coding agents do you use in this project?', options: [
      { value: 'claude', label: 'Claude Code', hint: 'full support' },
      { value: 'codex', label: 'Codex', hint: 'works after you trust its hooks inside Codex; its sandbox may stop burhan writing the .codex/ folder, and you then run one command yourself' },
      { value: 'both', label: 'Both' },
    ] },
    { id: 'mode', ask: 'When should the agent come back to you? There are three modes; the third, autopilot, is closed here: you list one or more stories in the order you want, answer all their questions once, and start the run with one command in your name; the agent then continues through them without stopping and without asking for approvals, on its own branch with a draft pull request, and never merges or publishes. Use it on request, case by case.', options: [
      { value: 'step', label: 'Show me the plan, then pause after each part' },
      { value: 'auto', label: "Show me the plan once, then continue until it's ready to commit; it stops only for a problem that needs your decision", hint: 'recommended' },
    ] },
    { id: 'docs', ask: "Where should burhan save each task's story, plan and reviews?", options: [
      { value: 'shared', label: 'In git, for the team — docs/burhan/work/', hint: 'recommended' },
      { value: 'private', label: 'Only on my machine — .burhan/work/ (not in git)' },
      { value: 'custom', label: 'A folder I choose' },
    ] },
    { id: 'discovery', ask: 'Where should burhan save side findings it notices mid-task?', options: [
      { value: 'beside', label: 'Next to the work files — a discovery folder already there, else a new one', hint: 'recommended' },
      { value: 'custom', label: 'A folder I choose' },
    ] },
  ],
  ar: [
    { id: 'agents', ask: 'بتستخدم أنهي أدوات AI للبرمجة في المشروع ده؟', options: [
      { value: 'claude', label: 'Claude Code', hint: 'شغّال بالكامل' },
      { value: 'codex', label: 'Codex', hint: 'بيشتغل بعد ما توافق على الـ hooks بتاعته جوّه Codex؛ ولو الـ sandbox منعه يكتب في .codex/ هتشغّل أمر واحد بنفسك' },
      { value: 'both', label: 'الاتنين' },
    ] },
    { id: 'mode', ask: 'الـ agent يرجعلك إمتى؟ فيه تلات أوضاع؛ التالت، autopilot، مقفول هنا: إنت بتكتب story أو أكتر بالترتيب اللي عايزه، وبتجاوب على كل أسئلتها مرة واحدة، وبتبدأ الـ run بأمر واحد باسمك؛ والـ agent بعدها بيكمّل فيها من غير ما يقف ومن غير ما يطلب موافقات، على branch بتاعه مع draft pull request، وعمره ما بيعمل merge أو publish. استخدمه لما تطلبه، حالة بحالة.', options: [
      { value: 'step', label: 'وريني الخطة، وبعدين استنّى بعد كل جزء' },
      { value: 'auto', label: 'وريني الخطة مرة واحدة، وبعدين كمّل لحد ما الشغل يبقى جاهز للـ commit؛ وبيقف بس لمشكلة محتاجة قرارك', hint: 'مقترح' },
    ] },
    { id: 'docs', ask: 'burhan يحفظ الـ story والخطة والـ reviews بتاعة كل مهمة فين؟', options: [
      { value: 'shared', label: 'في git للفريق — docs/burhan/work/', hint: 'مقترح' },
      { value: 'private', label: 'على جهازي بس — .burhan/work/ (بره git)' },
      { value: 'custom', label: 'فولدر أختاره أنا' },
    ] },
    { id: 'discovery', ask: 'burhan يحفظ الملاحظات الجانبية اللي بيلاحظها أثناء الشغل فين؟', options: [
      { value: 'beside', label: 'جنب ملفات الشغل — فولدر discovery لو موجود هناك، وإلا فولدر جديد', hint: 'مقترح' },
      { value: 'custom', label: 'فولدر أختاره أنا' },
    ] },
  ],
};

export const REVIEWER_QUESTION: Record<Lang, Question<'reviewer'>> = {
  en: { id: 'reviewer', ask: 'Who should review and QC the work independently?', options: [{ value: 'other', label: 'The other agent — if Claude built it, Codex reviews, and the reverse', hint: 'recommended' }, { value: 'same', label: 'The same agent, in a fresh context' }] },
  ar: { id: 'reviewer', ask: 'مين يراجع الشغل ويعمل الـ QC بشكل مستقل؟', options: [{ value: 'other', label: 'الـ agent التاني — لو Claude بنى، Codex يراجع، والعكس', hint: 'مقترح' }, { value: 'same', label: 'نفس الـ agent، في context جديد' }] },
};

/** The block the agent shows the person, verbatim in both languages (AC-13). */
const BLOCK = [
  'burhan needs one thing before it can check your work:',
  '',
  'Recommended for this project (<stack>):',
  '  Check before commit   <command or "none found, tell me which to use">',
  '  Code files            <the kinds of files that are code, in words>',
  '  Test files            <how test files are named, in words>',
  '  Proof                 <the command that shows a change works, in words>',
  '  Sensitive             <paths, or "nothing">',
  '',
  '● Use these   ○ Change something',
];

export interface Messages {
  title(target: string): string;
  created: string; changed: string; removed: string; none: string;
  settings: string;
  agents(list: Agent[]): string;
  mode(m: 'step' | 'auto'): string;
  docs(label: string): string;
  discovery(label: string): string;
  reviewer(value: 'other' | 'same' | 'claude' | 'codex'): string;
  docsPrivate: string; docsShared: string; docsCustom: string;
  models: string;
  /** One line: the six skills burhan installs and where. */
  skills(): string;
  branches: string;
  check(pending: boolean, cmd: string): string;
  changeUndo: string;
  nothingCommitted: string;
  nothingCommittedOutside(allowed: boolean): string;
  codexTrust: string;
  newAgentSession(target: string): string;
  /** Step 3 of the first run, the last block setup prints: a ready-to-copy line per selected agent. */
  onboardStep(agents: readonly Agent[]): string[];
  /** Printed before the Step 3 block when the kit command is not found without the network: the one command the person runs. */
  kitInstall(cmd: string): string[];
  /** The first line of the summary when the install step will run: what burhan installs, and the exact command. */
  kitStep(kind: 'package' | 'private' | 'update', cmd: string): string;
  /** What burhan will write in the root .gitignore (the lines of its block) because the project's own .gitignore files hide files burhan installs. */
  rootGitignoreBlock(lines: readonly string[]): string[];
  /** burhan will remove its block from the root .gitignore: the project's own .gitignore files hide none of the files burhan installs. */
  rootGitignoreRemoved: string;
  /** git could not say which files it ignores, so the root .gitignore is left as it is; `problem` is git's reason. */
  ignoreNotChecked(problem: string): string;
  /** The rules of this machine only that hide files burhan installs (`privateRuleLines`): named, never written. */
  privateIgnoreRules(lines: readonly string[]): string[];
  /** No .gitignore in the project's folder while rules above it hide files burhan installs: `rules` name them (file, line, rule), `lines` are the block's lines; `hint`, when one file above holds every such rule: how the lines would have to be written there. */
  noRootGitignore(rules: readonly string[], lines: readonly string[], hint: { file: string; from: string; example: string; line: string } | null): string[];
  /** A .gitignore above the project hides the project's folder (or a folder above it), so git reads no line inside it and burhan writes no block: the rule, and that it is changed in its own file; `fix`: two lines that can take the rule's place, or null. */
  hiddenFolder(h: HiddenFolder, fix: readonly [string, string] | null): string[];
  /** Files git still ignores because of rules burhan cannot override: `rules` name them, `files` are the files; `after`: a line of the person's after the block; `below`: a .gitignore in a folder below. */
  stillIgnoredFiles(rules: readonly string[], files: readonly string[], after: boolean, below: boolean): string[];
  outsideWrites(paths: readonly { rel: string; real: string }[], allowed: boolean): string[];
  existingHooks(hooks: readonly ExistingHook[]): string[];
  wizard: {
    what: string[]; scope: string; recommended: string; current: string;
    useOrChoose: string; use: string; choose: string;
    applyOrChange: string; apply: string; change: string; cancel: string;
    customPath: string; customDiscoveryPath: string; cancelled: string;
    done: string; askAgent: string; runCheck(cmd: string): string; runYes: string; runNo: string;
    terminalOnly: string;
  };
  agent: {
    rules: string[];
    readFailed(file: string, why: string): string;
    notRegular(file: string): string;
    tooLarge(file: string): string;
    notJson(file: string): string;
    notObject: string;
    unknownField(field: string): string;
    conflictingFlags(first: string, second: string): string;
    badAgents: string;
    badMode: string;
    autopilotNotSetting: string;
    badDocs: string;
    badDiscovery: string;
    badLang: string;
    badReviewer: string;
  };
  stack: {
    instructions: string;
    notInstalled: string;
    running(cmd: string, secs: number): string;
    none: string;
    result(code: number | null, timedOut: boolean): string;
    failed(cmd: string): string;
    saved(check: string): string;
    savedSettings: string;
  };
  what: {
    kit(created: boolean): string;
    config(created: boolean): string;
    bindings(created: boolean): string;
    hooks(created: boolean, agent: string): string;
    bootstrap(created: boolean): string;
    managed(created: boolean): string;
    gitignore: string;
    rootGitignore: string;
    state: string;
    removed: string;
  };
}

const en: Messages = {
  wizard: {
    what: ['Your agent writes a short plan and waits for your OK before it codes.', 'It checks its own work before every commit.', 'It never commits without asking you first.'],
    scope: 'inside this project only · sends nothing · removable with one command',
    recommended: 'Recommended for this project:', current: 'Current settings of this project:',
    useOrChoose: 'How do you want to set it up?',
    use: "Use these settings (you'll see the full summary before anything is written)", choose: 'Let me choose myself',
    applyOrChange: 'What now?', apply: 'Apply', change: 'Change something', cancel: 'Cancel',
    customPath: 'Type the folder for the work files, inside this project (for example docs/work):',
    customDiscoveryPath: 'Type the folder for the side findings, inside this project (for example docs/discovery):',
    cancelled: 'Cancelled. Nothing was changed.',
    done: 'Done. burhan is set up in this project.',
    askAgent: 'To change settings later, run npx burhan-kit setup, or ask your agent: change burhan settings',
    runCheck: (c) => `Run the check now (${c})?`, runYes: 'Yes, run it', runNo: 'Not now',
    terminalOnly: 'burhan setup needs a terminal. Run it in a terminal (an AI agent: run npx burhan-kit setup --agent).',
  },
  title: (t) => `burhan will set up ${t}`,
  created: 'Created', changed: 'Changed', removed: 'Removed', none: '(nothing)',
  settings: 'Settings you can change later',
  agents: (l) => `Agents: ${l.join(', ')}`,
  mode: (m) => m === 'step' ? 'Pauses: show the plan, then pause after each part' : "Pauses: show the plan once, then continue until it's ready to commit",
  docs: (l) => `Work files: ${l}`,
  discovery: (l) => `Discoveries: ${l}`,
  reviewer: (v) => v === 'other' ? 'Review and QC: the other agent' : v === 'claude' || v === 'codex' ? `Review and QC: ${v === 'claude' ? 'Claude' : 'Codex'} (kept from your existing settings)` : 'Review and QC: the same agent in a fresh context',
  docsPrivate: 'private, not in git', docsShared: 'shared in git', docsCustom: 'your folder',
  models: 'Models: same as your session',
  skills: () => 'Process skills: burhan installs its own six (burhan-story, burhan-plan, burhan-build, burhan-debug, burhan-review, burhan-done) in .burhan/skills/ and, for Claude Code, in .claude/skills/ — nothing else to install',
  branches: 'Branches: feature branches + pull requests; commit only after the a/b/c checkpoint',
  check: (p, c) => p ? 'Check before commit: your agent sets this up on first use' : `Check before commit: ${c} (kept)`,
  changeUndo: 'Change anytime: npx burhan-kit setup · Undo: npx burhan-kit uninstall',
  nothingCommitted: 'Nothing is committed · nothing outside this project changes',
  nothingCommittedOutside: (allowed) => (allowed ? 'Nothing is committed · the files listed above are outside this project and WILL change' : 'Nothing is committed · the files listed above are outside this project (nothing changes unless you allow it)'),
  codexTrust: "Codex: first-use setup starts after you trust burhan's hooks in Codex (open Codex in this project and review them).",
  newAgentSession: (target) => `Start a new agent session in ${target} for burhan's hooks to take effect.`,
  kitInstall: (cmd) => [
    'Before step 3 — install burhan where the agent can run it with no network (once)',
    'burhan is not installed in this project and is not on the PATH, so the agent would run `npx burhan-kit`, which downloads the package: a sandbox or an auto-mode check may stop it.',
    `Run this once in the project: ${cmd}`,
    'burhan runs this command itself in `init --apply` and in `setup` (it needs the network); here it did not run, so you run it.',
  ],
  kitStep: (kind, cmd) => kind === 'package' ? `First, burhan installs the kit in this project (once, needs the network; it changes package.json and the lockfile): ${cmd}`
    : kind === 'private' ? `First, burhan installs a private copy of the kit in .burhan/kit/ (once, needs the network; nothing outside this project): ${cmd}`
      : `First, burhan updates the private copy of the kit in .burhan/kit/ to this version (needs the network): ${cmd}`,
  onboardStep: (agents) => [
    'Step 3 — start your first session (once, in a NEW agent session)',
    'Open a NEW agent session inside this project and type any message — for example: start.',
    "burhan's reminders tell the agent to set up the project's check command first, if it is not set yet (you approve it once), then to read the whole project and understand it. It shows you a draft and what it could not examine, and saves it in the repo only after you approve. Run once: an approved understanding is not repeated, and a draft is completed. If the agent only greets you, use the direct line below.",
    'To go straight to the understanding step instead:',
    ...(agents.includes('claude') ? ['  Claude Code — type: /burhan:onboard'] : []),
    ...(agents.includes('codex') ? ['  Codex — say: Follow .burhan/commands/onboard.md'] : []),
  ],
  rootGitignoreBlock: (lines) => ['burhan will write this block in your .gitignore, because the project’s own .gitignore files hide some files burhan installs and a teammate who pulls would not get them. The rest of your file is not touched:', ...lines.map((l) => `  ${l}`)],
  rootGitignoreRemoved: 'burhan will remove its block from your .gitignore: the project’s own .gitignore files hide none of the files burhan installs. The rest of your file is not touched.',
  ignoreNotChecked: (problem) => `Warning: burhan could not check which of its files git ignores, so it will leave .gitignore as it is: ${problem}`,
  privateIgnoreRules: (lines) => ['Note: on this machine only, git hides files burhan installs because of these rules outside the project’s .gitignore files. burhan writes nothing for them in the shared .gitignore; to see the files here, change these lines of yours:', ...lines.map((l) => `  ${l}`)],
  noRootGitignore: (rules, lines, hint) => ['Warning: git ignores files burhan installs because of these rules, and no .gitignore sits in this project’s own folder to hold burhan’s block (burhan never creates one):', ...rules.map((l) => `  ${l}`),
    `The lines below work only from a .gitignore in this project's folder: create an empty one there, then burhan upgrade --apply writes them in it as its block.${hint === null ? '' : ` Copied as they are into ${hint.file} they do nothing; there each path needs ${hint.from} in front (${hint.example} for ${hint.line}), below its rule.`}`, ...lines],
  hiddenFolder: (h, fix) => [h.project ? 'Warning: git ignores this project’s whole folder because of this rule in a .gitignore above it:' : `Warning: git ignores the folder ${h.folder}/ above this project because of this rule in a .gitignore above it:`,
    `  ${h.source}:${h.line}: ${h.pattern}`,
    'git reads no .gitignore under a folder it ignores, so nothing inside this project can bring back the files burhan installs, and burhan will not write its block.',
    `Change that rule in ${h.source}${fix === null ? ', so that git no longer ignores that folder itself' : `: for example, put ${fix[0]} and ${fix[1]} in place of ${h.pattern}, which keeps the folder’s other files hidden and lets git read this project’s .gitignore`}.`],
  stillIgnoredFiles: (rules, files, after, below) => ['Warning: git will still ignore files burhan installs, because of these rules, which no line of burhan’s can override:', ...rules.map((l) => `  ${l}`),
    ...(after ? ['A line of yours sits after the block: edit it, or put the block at the very end of the file.'] : []),
    ...(below ? ['A .gitignore in a folder below is read after the root one, so only an edit in it helps.'] : []),
    'The files:', ...files],
  outsideWrites: (paths, allowed) => ['Warning: writing these would change files outside this project (they are links that lead out of it):', ...paths.map((path) => `  ${path.rel} → ${path.real} — outside this project`), allowed ? '  They will be written because of --allow-outside-links.' : '  setup will refuse to write them, and change nothing, unless you pass --allow-outside-links.'],
  existingHooks: (hooks) => [
    'Your existing hooks',
    ...hooks.map((hook) => `  ${hook.agent} — ${hook.event}${hook.matcher === undefined ? '' : ` (${hook.matcher})`}: ${hook.command}`),
    "These will run alongside burhan's hooks, so reminders may repeat.",
  ],
  agent: {
    rules: [
      'burhan setup, for an AI agent. Follow these rules exactly:',
      '- Ask the person the questions below in order, one question per message, using the exact text and choices. Wait for each answer.',
      '- Use plain words. No tables and no setting names or config keys.',
      '- Never edit .burhan/ yourself; burhan writes it.',
      '- Put the answers in a JSON file shaped like "recommended" below, then run: npx burhan-kit setup --answers <file>',
      '- Show its summary to the person. Run it again with --apply only after the user says yes.',
      '- Relay the skills line below exactly as it appears. Do not paraphrase or omit it.',
      '- Under Q3, if CLAUDE.md, AGENTS.md, or project commands name a stories/specs folder, offer: A folder I choose — <path> (already used by this project). Never guess or select that folder.',
      '- For the discovery question, recommend "beside" and tell the person which folder "beside" means: a `discovery` folder next to the work files folder they chose if one exists there, else `<work files folder>-discovery` (the summary names it); if the person names their own folder, put {"kind":"custom","path":"<folder>"} under "discovery".',
      '- After --apply, relay the "Step 3" block it prints exactly as it appears, as its own part of your reply (not folded into the closing report): the person opens a NEW agent session in the project and types any message there.',
      '- After --apply, if it prints a "Before step 3" block, relay it exactly, before the Step 3 block: it holds a command the person runs. Never run it yourself.',
      "- End with a closing report in the user's writing language: at most six short lines; say what changed, what remains open, and how to undo. No table and no setting names.",
    ],
    readFailed: (f, w) => `cannot read the answers file ${f}: ${w}`,
    notRegular: (f) => `the answers file ${f} is not a regular file`,
    tooLarge: (f) => `the answers file ${f} is too large (over 1 MB) — it should hold only the answers`,
    notJson: (f) => `the answers file ${f} is not valid JSON`,
    notObject: 'the answers must be a JSON object like the "recommended" one',
    unknownField: (field) => `the answers include an unknown field "${field}"`,
    conflictingFlags: (first, second) => `${first} cannot be used with ${second}`,
    badAgents: 'agents must be "claude", "codex", or "both", or a non-empty list of "claude" and/or "codex"',
    badMode: 'mode must be "step" or "auto"',
    autopilotNotSetting: 'mode "autopilot" is not a setup choice: it is a request to run chosen stories in order without stopping, started case by case with `burhan autopilot start --by <your name> --stories <ids>`; use "step" or "auto" here',
    badDocs: 'docs must be "private" or "shared", {"kind":"private"} or {"kind":"shared"}, or {"kind":"custom","path":"<folder inside the project>"}',
    badDiscovery: 'discovery must be "beside", {"kind":"beside"}, or {"kind":"custom","path":"<folder inside the project>"}',
    badLang: 'lang must be "en" or "ar"',
    badReviewer: 'reviewer must be "other" or "same", and is allowed only when both agents are selected',
  },
  stack: {
    instructions: [
      'burhan first-use setup. Do this now, before other work:',
      '',
      '1. Read this project (its manifests, scripts and CI files) and decide six things: the one command that checks the work before a commit; which files are code; how test files are named; which command shows a change works (usually the check or the test run); the one command that runs the whole test suite, not one file; and the paths where a mistake costs the most (security, permissions, money, migrations).',
      '2. Show the person ONLY this block, filled in, and nothing else (no tables, no setting names, no patterns):',
      '',
      ...BLOCK,
      '',
      '3. If no check command fits, say so and ask which one to use. Never invent one.',
      "4. When the person picks 'Use these' (or changes something and agrees), save it with:",
      "   npx burhan-kit setup --set check='<command or none>' code='<pattern>' test='<pattern>' evidence='<pattern>' full='^<command>$' sensitive='<p;q>'",
      "   Separate list items with ';'. Leave a list out when it is empty. A value cannot contain a single quote (') or a line break: put the command in a small script instead.",
      '   code and test are POSIX extended regular expressions on project-relative paths (for example \\.(js|ts)$ and \\.test\\.(js|ts)$); evidence is one on the command text (for example ^npm test). full is one on the whole-suite command, written ^<command>$ (for example ^npm test$): it lets burhan tell a whole-suite run from a run of one file; leave it out only when no single command runs the whole suite, and tell the person. No \\d, \\w, lookarounds or back-references. Leave a pattern out only when nothing fits: with no code pattern the "done without proof" warning stays off, so tell the person.',
      '5. The command runs the check once and shows its output. If it fails, show the person the output and ask; do not retry with a different command on your own. Add --force only if they confirm a slow but valid check.',
      '6. The agent may edit .burhan/workflow.config only, after showing the diff and getting approval; it is a shared file, so the change reaches the team through review (a pull request) like code; never the kit-owned files.',
    ].join('\n'),
    notInstalled: 'burhan is not installed in this project — run npx burhan-kit setup first',
    running: (c, n) => `Running the check once: ${c}  (stops after ${n}s)`,
    none: 'No check chosen: burhan will not run one before commits.',
    result: (code, t) => t ? `The check timed out. exit ${code ?? 'none'}` : `exit ${code ?? 'none'}`,
    failed: (c) => `The check did not pass, so nothing was saved. Fix it and run again, or pick another command. If "${c}" is right but slow, run the same command again with --force to save it anyway.`,
    saved: (c) => c === '' ? 'Saved: no check before commit. First-use setup is done.' : `Saved: check before commit is ${c}. First-use setup is done.`,
    savedSettings: 'Saved the settings. The check before commit stays as it was.',
  },
  what: {
    kit: (c) => c ? "burhan's workflow text, hooks and commands" : "burhan's own files, refreshed to this version",
    config: (c) => c ? 'your settings, from these answers' : 'these answers written; your other values kept',
    bindings: (c) => c ? 'your project facts, with work files, branches and the kit command filled in' : 'the placeholder rows filled in; the rest untouched',
    hooks: (c, a) => c ? `burhan's hooks for ${a}` : `burhan's hooks added for ${a}; your other settings kept`,
    bootstrap: (c) => c ? 'a short pointer to the working agreement' : 'a short block at the end, your text untouched',
    managed: (c) => c ? 'managed by burhan' : 'refreshed (managed by burhan)',
    gitignore: 'scoped rules keep local state, private work, discoveries and the private copy of the kit out of git; kit, config and memory stay trackable',
    rootGitignore: 'burhan’s block, so git keeps the files burhan installs; your own lines stay as they are',
    state: 'an empty state file for the agent to read first and keep up to date',
    removed: 'no longer needed with these settings',
  },
};

const ar: Messages = {
  wizard: {
    what: ['الـ agent بتاعك بيكتب خطة قصيرة ويستنّى موافقتك قبل ما يكتب كود.', 'بيشيّك على شغله بنفسه قبل كل commit.', 'عمره ما بيعمل commit من غير ما يسألك.'],
    scope: 'جوّه المشروع ده بس · مبيبعتش أي حاجة لأي حد · بيتشال بأمر واحد',
    recommended: 'المقترح للمشروع ده:', current: 'إعدادات المشروع ده دلوقتي:',
    useOrChoose: 'تحب تظبطها إزاي؟',
    use: 'استخدم الإعدادات دي (هتشوف الملخص كله قبل ما أي حاجة تتكتب)', choose: 'هختار بنفسي',
    applyOrChange: 'نعمل إيه دلوقتي؟', apply: 'نفّذ', change: 'غيّر حاجة', cancel: 'إلغاء',
    customPath: 'اكتب فولدر ملفات الشغل جوّه المشروع ده (مثلًا docs/work):',
    customDiscoveryPath: 'اكتب فولدر الملاحظات الجانبية جوّه المشروع ده (مثلًا docs/discovery):',
    cancelled: 'اتلغى. مفيش حاجة اتغيّرت.',
    done: 'خلاص. burhan جاهز في المشروع ده.',
    askAgent: 'عشان تغيّر الإعدادات بعدين: شغّل npx burhan-kit setup، أو قول للـ agent بتاعك: غيّر إعدادات burhan',
    runCheck: (c) => `أشغّل الفحص دلوقتي (${c})؟`, runYes: 'أيوه، شغّله', runNo: 'مش دلوقتي',
    terminalOnly: 'الـ setup محتاج terminal. شغّله من terminal (ولو إنت AI agent: شغّل npx burhan-kit setup --agent).',
  },
  title: (t) => `burhan هيتظبط في ${t}`,
  created: 'هيتعمل', changed: 'هيتعدّل', removed: 'هيتشال', none: '(ولا حاجة)',
  settings: 'إعدادات تقدر تغيّرها بعدين',
  agents: (l) => `الـ agents: ${l.join('، ')}`,
  mode: (m) => m === 'step' ? 'الوقفات: يوريك الخطة، وبعدين يستنّى بعد كل جزء' : 'الوقفات: يوريك الخطة مرة واحدة، وبعدين يكمّل لحد ما الشغل يبقى جاهز للـ commit',
  docs: (l) => `ملفات الشغل: ${l}`,
  discovery: (l) => `الـ discoveries: ${l}`,
  reviewer: (v) => v === 'other' ? 'المراجعة والـ QC: الـ agent التاني' : v === 'claude' || v === 'codex' ? `المراجعة والـ QC: ${v === 'claude' ? 'Claude' : 'Codex'} (متسابة زي ما هي من إعداداتك)` : 'المراجعة والـ QC: نفس الـ agent في context جديد',
  docsPrivate: 'خاصة بيك، بره git', docsShared: 'مشتركة في git', docsCustom: 'الفولدر بتاعك',
  models: 'الموديلات: نفس موديل الـ session بتاعتك',
  skills: () => 'الـ process skills: burhan بيسطّب 6 skills بتاعته (burhan-story وburhan-plan وburhan-build وburhan-debug وburhan-review وburhan-done) في .burhan/skills/ وكمان في .claude/skills/ لـ Claude Code — مفيش حاجة تانية تسطّبها',
  branches: 'الـ branches: branch لكل ميزة + pull request؛ ومفيش commit غير بعد ما تختار a/b/c',
  check: (p, c) => p ? 'الفحص قبل الـ commit: الـ agent بتاعك هيظبطه أول ما يشتغل' : `الفحص قبل الـ commit: ${c} (زي ما هو)`,
  changeUndo: 'تغيّر في أي وقت: npx burhan-kit setup · ترجع في كلامك: npx burhan-kit uninstall',
  nothingCommitted: 'مفيش حاجة بتتعمل لها commit · ومفيش حاجة بتتغيّر بره المشروع ده',
  nothingCommittedOutside: (allowed) => (allowed ? 'مفيش حاجة بتتعمل لها commit · بس الملفات المذكورة فوق برّه المشروع ده وهتتغيّر' : 'مفيش حاجة بتتعمل لها commit · والملفات المذكورة فوق برّه المشروع ده (مفيش حاجة بتتغيّر إلا لو سمحت)'),
  codexTrust: 'Codex: الـ setup بتاع أول استخدام بيبدأ بعد ما توافق على الـ hooks بتاعة burhan جوّه Codex (افتح Codex في المشروع ده وراجعها).',
  newAgentSession: (target) => `ابدأ session جديدة للـ agent جوّه ${target} عشان hooks burhan تشتغل.`,
  kitInstall: (cmd) => [
    'قبل الخطوة 3 — سطّب burhan في مكان الـ agent يقدر يشغّله منه من غير إنترنت (مرة واحدة)',
    'burhan مش مسطّب في المشروع ده ومش على الـ PATH، فالـ agent هيشغّل `npx burhan-kit` وده بينزّل الباكيدج: ممكن الـ sandbox أو فحص الـ auto mode يمنعه.',
    `شغّل الأمر ده مرة واحدة في المشروع: ${cmd}`,
    'burhan بيشغّل الأمر ده بنفسه في `init --apply` وفي `setup` (محتاج النت)؛ هنا ماشتغلش، فشغّله إنت.',
  ],
  kitStep: (kind, cmd) => kind === 'package' ? `الأول burhan بيسطّب الـ kit في المشروع ده (مرة واحدة، محتاج النت؛ بيعدّل package.json وملف الـ lock): ${cmd}`
    : kind === 'private' ? `الأول burhan بيسطّب نسخة خاصة من الـ kit في .burhan/kit/ (مرة واحدة، محتاج النت؛ مفيش حاجة برّه المشروع ده): ${cmd}`
      : `الأول burhan بيحدّث النسخة الخاصة من الـ kit في .burhan/kit/ للنسخة دي (محتاج النت): ${cmd}`,
  onboardStep: (agents) => [
    'الخطوة 3 — ابدأ أول جلسة (مرة واحدة، في جلسة agent جديدة)',
    'افتح جلسة agent جديدة جوّه المشروع ده واكتب أي رسالة — مثلًا: ابدأ.',
    'تنبيهات burhan بتقول للـ agent يظبط الأول أمر الفحص بتاع المشروع لو لسه مش متظبط (بتوافق عليه مرة واحدة)، وبعدين يقرا المشروع كله ويفهمه. بيوريك مسودة وإيه اللي ما قدرش يفحصه، ومش بيحفظها في الريبو غير بعد موافقتك. الفهم المعتمد مش بيتكرر، والمسودة بتتكمّل. ولو الـ agent رد بتحية بس، استخدم السطر المباشر تحت.',
    'ولو عايز تروح للفهم على طول:',
    ...(agents.includes('claude') ? ['  Claude Code — اكتب: /burhan:onboard'] : []),
    ...(agents.includes('codex') ? ['  Codex — قول: اتبع .burhan/commands/onboard.md'] : []),
  ],
  rootGitignoreBlock: (lines) => ['burhan هيكتب البلوك ده في .gitignore بتاعك، لأن ملفات .gitignore بتاعة المشروع نفسه مخبّية ملفات burhan بيسطّبها وزميل بيعمل pull مش هياخدها. باقي الملف ماتلمّسش:', ...lines.map((l) => `  ${l}`)],
  rootGitignoreRemoved: 'burhan هيشيل البلوك بتاعه من .gitignore بتاعك: ملفات .gitignore بتاعة المشروع نفسه مش مخبّية ولا ملف من اللي burhan بيسطّبها. باقي الملف ماتلمّسش.',
  ignoreNotChecked: (problem) => `تحذير: burhan ماقدرش يعرف git مخبّي أنهي ملفات من ملفاته، فهيسيب .gitignore زي ما هو: ${problem}`,
  privateIgnoreRules: (lines) => ['ملحوظة: على الجهاز ده بس، git مخبّي ملفات burhan بيسطّبها بسبب القواعد دي اللي برّه ملفات .gitignore بتاعة المشروع. burhan مابيكتبش حاجة عشانها في الـ .gitignore المشترك؛ ولو عايز تشوف الملفات هنا، غيّر السطور دي بتاعتك:', ...lines.map((l) => `  ${l}`)],
  noRootGitignore: (rules, lines, hint) => ['تحذير: git مخبّي ملفات burhan بيسطّبها بسبب القواعد دي، والمشروع مفيهوش .gitignore في فولدره هو عشان burhan يحط فيه البلوك بتاعه (burhan عمره ما بيعمل واحد):', ...rules.map((l) => `  ${l}`),
    `السطور اللي تحت دي بتشتغل من .gitignore في فولدر المشروع ده بس: اعمل هناك ملف فاضي، وبعدين burhan upgrade --apply هيكتبها فيه كبلوك بتاعه.${hint === null ? '' : ` لو نسختها زي ما هي في ${hint.file} مش هتعمل حاجة؛ هناك كل مسار محتاج ${hint.from} قدّامه (${hint.example} بدل ${hint.line})، وتحت القاعدة بتاعته.`}`, ...lines],
  hiddenFolder: (h, fix) => [h.project ? 'تحذير: git مخبّي فولدر المشروع ده كله بسبب القاعدة دي في .gitignore فوقه:' : `تحذير: git مخبّي الفولدر ${h.folder}/ اللي فوق المشروع ده بسبب القاعدة دي في .gitignore فوقه:`,
    `  ${h.source}:${h.line}: ${h.pattern}`,
    'git مابيقراش أي .gitignore جوّه فولدر هو مخبّيه، فمفيش حاجة جوّه المشروع تقدر ترجّع الملفات اللي burhan بيسطّبها، وburhan مش هيكتب البلوك بتاعه.',
    `غيّر القاعدة دي في ${h.source}${fix === null ? '، عشان git مايخبّيش الفولدر ده نفسه.' : `: مثلًا حط ${fix[0]} و${fix[1]} مكان ${h.pattern}، فباقي ملفات الفولدر تفضل مخبّية وgit يقرا .gitignore بتاع المشروع ده.`}`],
  stillIgnoredFiles: (rules, files, after, below) => ['تحذير: git هيفضل مخبّي ملفات burhan بيسطّبها، بسبب القواعد دي اللي مفيش سطر من سطور burhan يقدر يغلبها:', ...rules.map((l) => `  ${l}`),
    ...(after ? ['سطر بتاعك بعد البلوك: غيّره، أو انقل البلوك لآخر الملف.'] : []),
    ...(below ? ['ملف .gitignore في فولدر تحت بيتقري بعد اللي في الجذر: غيّر القاعدة اللي فيه.'] : []),
    'الملفات:', ...files],
  outsideWrites: (paths, allowed) => ['تحذير: الكتابة في الملفات دي هتغيّر ملفات برّه المشروع (دي links بتودّي لبرّه):', ...paths.map((path) => `  ${path.rel} → ${path.real} — دي برّه المشروع`), allowed ? '  هتتكتب بسبب --allow-outside-links.' : '  setup هيرفض يكتبها وميغيّرش حاجة إلا لو مررت --allow-outside-links.'],
  existingHooks: (hooks) => [
    'الـ hooks اللي عندك',
    ...hooks.map((hook) => `  ${hook.agent} — ${hook.event}${hook.matcher === undefined ? '' : ` (${hook.matcher})`}: ${hook.command}`),
    'دول هيشتغلوا جنب hooks بتاعة burhan، فممكن التنبيهات تتكرر.',
  ],
  agent: {
    rules: [
      'إعداد burhan عن طريق AI agent. امشي على القواعد دي بالظبط:',
      '- اسأل الشخص الأسئلة اللي تحت بالترتيب، سؤال واحد في كل رسالة، بنفس النص والاختيارات. واستنّى كل إجابة.',
      '- كلام بسيط. من غير جداول ومن غير أسماء إعدادات.',
      '- متعدّلش فولدر .burhan/ بنفسك؛ burhan هو اللي بيكتبه.',
      '- حط الإجابات في ملف JSON بنفس شكل "recommended" اللي تحت، وبعدين شغّل: npx burhan-kit setup --answers <file>',
      '- وري الشخص الملخص. ومتشغّلوش بـ --apply غير لما المستخدم يقول أيوه.',
      '- وصّل سطر الـ skills اللي تحت زي ما هو بالظبط. متعيدش صياغته ومتسيبهوش.',
      '- في سؤال الـ discovery، رشّح "beside" وقول للشخص "beside" يعني أنهي فولدر: فولدر `discovery` جنب فولدر ملفات الشغل اللي اختاره لو موجود هناك، وإلا `<فولدر ملفات الشغل>-discovery` (الملخص بيذكره)؛ ولو الشخص سمّى فولدر بنفسه حط {"kind":"custom","path":"<folder>"} تحت "discovery".',
      '- بعد --apply، وصّل بلوك "الخطوة 3" اللي بيطبعه زي ما هو بالظبط، كجزء لوحده في ردّك (مش جوّه التقرير الختامي): الشخص يفتح جلسة agent جديدة جوّه المشروع ويكتب أي رسالة هناك.',
      '- بعد --apply، لو طبع بلوك "قبل الخطوة 3" وصّله زي ما هو، قبل بلوك "الخطوة 3": فيه أمر الشخص هو اللي يشغّله. متشغّلوش بنفسك.',
      '- تحت السؤال التالت، لو CLAUDE.md أو AGENTS.md أو أوامر المشروع مسمّيين فولدر stories/specs، اعرض: فولدر أختاره — <path> (المشروع ده بيستخدمه بالفعل). متخمنش أو تختار الفولدر ده.',
      '- اختم بتقرير بلغة كتابة المستخدم: ستة سطور قصيرة بالكتير؛ قول إيه اتغيّر، وإيه لسه مفتوح، وإزاي يرجع. من غير جدول ولا أسماء إعدادات.',
    ],
    readFailed: (f, w) => `مقدرتش أقرا ملف الإجابات ${f}: ${w}`,
    notRegular: (f) => `ملف الإجابات ${f} مش ملف عادي`,
    tooLarge: (f) => `ملف الإجابات ${f} كبير قوي (أكتر من 1 MB) — المفروض يكون فيه الإجابات بس`,
    notJson: (f) => `ملف الإجابات ${f} مش JSON سليم`,
    notObject: 'الإجابات لازم تبقى JSON object زي "recommended"',
    unknownField: (field) => `ملف الإجابات فيه field مش معروف: "${field}"`,
    conflictingFlags: (first, second) => `مينفعش تستخدم ${first} مع ${second}`,
    badAgents: 'agents لازم تبقى "claude" أو "codex" أو "both"، أو list مش فاضية فيها "claude" و/أو "codex"',
    badMode: 'mode لازم يبقى "step" أو "auto"',
    autopilotNotSetting: 'mode "autopilot" مش اختيار في الـ setup: هو طلب بتشغّل بيه stories محددة بالترتيب من غير وقفات، وبيبدأ حالة بحالة بـ `burhan autopilot start --by <اسمك> --stories <ids>`؛ استخدم "step" أو "auto" هنا',
    badDocs: 'docs لازم يبقى "private" أو "shared"، أو {"kind":"private"} أو {"kind":"shared"}، أو {"kind":"custom","path":"<فولدر جوّه المشروع>"}',
    badDiscovery: 'discovery لازم يبقى "beside" أو {"kind":"beside"} أو {"kind":"custom","path":"<فولدر جوّه المشروع>"}',
    badLang: 'lang لازم يبقى "en" أو "ar"',
    badReviewer: 'reviewer لازم يبقى "other" أو "same"، ومسموح بيه بس لما تختار الـ agents الاتنين',
  },
  stack: {
    instructions: [
      'إعداد burhan لأول استخدام. اعمله دلوقتي قبل أي شغل تاني:',
      '',
      '1. اقرا المشروع ده (ملفات الإعدادات والـ scripts وملفات الـ CI) وطلّع ست حاجات: الأمر الواحد اللي بيشيّك على الشغل قبل الـ commit؛ إيه الملفات اللي تعتبر كود؛ إزاي بتتسمّى ملفات الاختبار؛ أنهي أمر بيثبت إن التغيير شغّال (غالبًا هو الفحص نفسه أو تشغيل الاختبارات)؛ الأمر الواحد اللي بيشغّل مجموعة الاختبارات كلها (مش ملف واحد)؛ والأماكن اللي الغلط فيها مكلّف أكتر (الأمان والصلاحيات والفلوس والـ migrations).',
      '2. وري المستخدم الـ block ده بس، بعد ما تملاه، ومفيش أي حاجة غيره (من غير جداول ولا أسماء إعدادات ولا patterns):',
      '',
      ...BLOCK,
      '',
      '3. لو مفيش أمر فحص مناسب للمشروع، قول كده واسأل يستخدم أنهي أمر. وعمرك ما تألّف أمر (never invent).',
      "4. لما المستخدم يختار 'Use these' (أو يعدّل ويوافق)، احفظ بالأمر ده:",
      "   npx burhan-kit setup --set check='<الأمر أو none>' code='<pattern>' test='<pattern>' evidence='<pattern>' full='^<command>$' sensitive='<p;q>'",
      "   افصل عناصر القوايم بـ ';'. ولو القايمة فاضية شيلها. القيمة مينفعش يبقى فيها علامة تنصيص مفردة (') ولا سطر جديد: حط الأمر في script صغير واستخدمه.",
      '   code وtest هما POSIX extended regular expressions على مسارات المشروع النسبية (مثلًا \\.(js|ts)$ و\\.test\\.(js|ts)$)؛ وevidence واحد على نص الأمر (مثلًا ^npm test). وfull واحد على نص أمر المجموعة كلها، مكتوب ^<command>$ (مثلًا ^npm test$): بيخلّي burhan يفرّق بين تشغيل المجموعة كلها وتشغيل ملف واحد؛ سيبه بس لو مفيش أمر واحد بيشغّلها كلها، وقول للمستخدم. من غير \\d ولا \\w ولا lookarounds ولا back-references. سيب pattern بس لو مفيش حاجة تناسب: من غير code pattern إنذار "done من غير دليل" بيفضل مقفول، فقول للمستخدم.',
      '5. الأمر ده بيشغّل الفحص مرة واحدة ويطبع النتيجة. لو فشل، وري النتيجة للمستخدم واسأله؛ ومتجرّبش أمر تاني من دماغك. ضيف --force بس لو هو أكّد إن الفحص صح بس بطيء.',
      '6. الـ agent يقدر يعدّل .burhan/workflow.config بس، بعد ما يورّي الـ diff وياخد موافقة؛ ده ملف مشترك، فالتغيير يوصل للفريق من خلال review (pull request) زي الكود؛ عمره ما يعدّل ملفات الـ kit.',
    ].join('\n'),
    notInstalled: 'burhan مش متسطّب في المشروع ده — شغّل npx burhan-kit setup الأول',
    running: (c, n) => `بشغّل الفحص مرة واحدة: ${c}  (هيقف بعد ${n} ثانية)`,
    none: 'مفيش فحص متختار: burhan مش هيشغّل فحص قبل الـ commit.',
    result: (code, t) => t ? `الفحص خد وقت أكتر من المسموح. exit ${code ?? 'none'}` : `exit ${code ?? 'none'}`,
    failed: (c) => `الفحص منجحش، فمفيش حاجة اتحفظت. صلّحه وشغّله تاني، أو اختار أمر تاني. ولو "${c}" صح بس بطيء، شغّل نفس الأمر بـ --force عشان يتحفظ.`,
    saved: (c) => c === '' ? 'اتحفظ: من غير فحص قبل الـ commit. إعداد أول استخدام خلص.' : `اتحفظ: الفحص قبل الـ commit هو ${c}. إعداد أول استخدام خلص.`,
    savedSettings: 'اتحفظت الإعدادات. الفحص قبل الـ commit زي ما هو.',
  },
  what: {
    kit: (c) => c ? 'نص طريقة الشغل والـ hooks والأوامر بتاعة burhan' : 'ملفات burhan نفسها، متحدّثة للنسخة دي',
    config: (c) => c ? 'إعداداتك، من الإجابات دي' : 'الإجابات دي بتتكتب؛ وباقي قيمك زي ما هي',
    bindings: (c) => c ? 'بيانات مشروعك، ومعاها ملفات الشغل والـ branches' : 'سطرين بيتملوا؛ والباقي زي ما هو',
    hooks: (c, a) => c ? `الـ hooks بتاعة burhan لـ ${a}` : `بيضيف الـ hooks بتاعة burhan لـ ${a}؛ وباقي إعداداتك زي ما هي`,
    bootstrap: (c) => c ? 'إشارة قصيرة لاتفاق الشغل' : 'block قصير في الآخر، والنص بتاعك زي ما هو',
    managed: (c) => c ? 'burhan هو اللي بيديره' : 'متحدّث (burhan بيديره)',
    gitignore: 'قواعد للفولدرات الخاصة بس: الحالة والشغل والاكتشافات والنسخة الخاصة من الـ kit بره git؛ والـ kit والإعدادات والذاكرة ينفع يتسجّلوا',
    rootGitignore: 'بلوك burhan، عشان git يحتفظ بالملفات اللي burhan بيسطّبها؛ وسطورك بتفضل زي ما هي',
    state: 'ملف حالة فاضي الـ agent بيقراه الأول وبيحدّثه',
    removed: 'مبقاش له لازمة بالإعدادات دي',
  },
};

export const messages = (lang: Lang): Messages => (lang === 'ar' ? ar : en);
