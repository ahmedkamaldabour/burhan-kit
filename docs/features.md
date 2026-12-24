# burhan — features in detail

[README](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/README.md) · [العربية](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/README.ar.md) · [Configuration](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/docs/configuration.md)

Every feature has four lines: **What it is**, **When it shows up**, **Example**, **Limit**. A rule that is behavioural (the agent is told to follow it) is called that; a check that runs is called a check. Nothing here blocks an action: every hook reports and fails open.

## Agree before you build

### Routing — how much process a request gets
- **What it is:** every request is classified before work starts: a type (`feature`, `bug`, `investigation`, `change`, `refactor`, `release`) and a scope (`spike`, `bounded`, `architectural`, `patch`). Security, access rules, data model, money, public APIs, irreversible and concurrent behaviour make work `architectural` whatever its size. One obvious change (a typo, a config line) takes the small `patch` lane.
- **When it shows up:** at the start of each item; the prompt router suggests it on your prompt.
- **Example (illustrative):** "fix a typo in the README" is a `patch`; "change who can see an invoice" is `architectural`.
- **Limit:** the router matches phrases (English and Arabic) and only suggests; the route is whatever the item records.

| Type | bounded | architectural |
| --- | --- | --- |
| feature | story + plan · build · review · verify · QC · knowledge | story · plan (with options) · build · review · verify · QC · knowledge |
| change | story + plan · build · review · verify · knowledge | story · plan · build · review · verify · QC · knowledge |
| bug | story + plan (root cause in it) · build (failing regression test first) · review · verify · knowledge | story · plan · build · review · verify · QC · knowledge |
| refactor | plan · build · review · verify | plan (with options) · build · review · verify · knowledge |
| release | plan (checklist) · verify · review | plan (checklist and rollback) · verify · review |
| investigation | read-only: findings, no application code | read-only |
| patch | routing line · the change · evidence after it · commit (no story or plan) | — |

A `spike` is exploratory: only an investigation or a bug diagnosis may be one, and it is read-only.

### Story and plan, then your approval
- **What it is:** the agent writes a **story** (what and why, with acceptance criteria) and a **plan** (how, in two files: the decisions, the criteria-to-tests table and the rules for whoever builds, and a build spec with the complete code of every step) and asks for your explicit yes to both before code. On bounded work they are one gate; on architectural work the story and the plan are separate.
- **When it shows up:** after intake, before any code.
- **Example:** in the recorded run the agent wrote both files, showed a one-screen "decision card" and waited ([the walkthrough](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/docs/first-task.md)).
- **Limit:** behavioural. No hook stops an agent that ignores it; a story or plan written without the planning skill is flagged at the end of the turn.

### Commands that own the task files
- **What it is:** commands for the files of a task, so their shape is always the one the checks read: `item new` makes the story, plan or findings from the templates in the folder `<docs>/NNN-slug/` (the next number in three digits; the index and `guide` show it as `#012 · slug`; every command takes the id, the number or the plain slug, and refuses one that two items share, naming them), `item set` moves a status one step along its ladder, `gate tick` ticks a gate when its evidence exists, `review add` writes a review, QC or verification with *Performed by* in the exact form, `approve` writes your approval (it refuses an agent's name, and a story, plan or build spec that still has the template's placeholders; the name check is a list, not proof of who typed it), `item finish` completes a plan only with every sub-unit reviewed, no open deviation and a passing proof (`item set` does not complete a plan), `deviation add` records a step that did not go as the build spec said (the executor stops until you decide; `deviation resolve` writes your decision; with `--apply "<why no decision is needed>"` the agent records a row it fixed itself because no decision was needed, as `applied` and never as `approved`, and `guide` and `item finish` list it for you), `finding add` writes a review or QC finding as a row of its Findings table (or the line `No findings.`), `finding decide` writes your decision on it (fixed, a discovery, or accepted with your reason; a Critical is never accepted), `finding discover` opens a discovery for every finding you left undecided (a Critical is never included), `finding list` shows the open ones as one question, `guide` says the stage, the next step and whether code edits are authorized, `item list` prints one line per task (its id, route and state, the rows of `status`) and writes nothing, every command answers `--help` (and `<command> <sub> --help` for one subcommand) with its own usage lines, `item close <slug> --already-satisfied "<reason>" --by <your name>` closes a task whose story the code already satisfies (it refuses an agent's name, an empty reason and a plan that is In progress, Completed, Paused or Superseded, keeps the reason in `<slug>-already-satisfied.md`, and writes the closed line with the outcome `Already satisfied`), `item check` names every fault in a task's files, `burhan state set` changes one line of your item's block and `burhan state close` shrinks the block to its closed line, both under a lock with an atomic write, so two sessions on two items do not lose each other's block, `burhan state show` prints a block, and `burhan state compact` shortens the old lines of closed tasks in your state file: it is a dry run unless `--apply` is given, it never touches a `### ` block (another session's), and the old text goes to the task's `<slug>-state-notes.md` first. A closed task's line has one shape: `- <slug> · <type> / <scope> · <outcome> · <commit id, or uncommitted> · <folder>`. The outcome is one of `QC PASS`, `Done (no QC)`, `Paused`, `Superseded` or `Already satisfied`. `approve story` also replaces the intake line of the task's block in the state file ("Created by `burhan item new`; fill the story next") with a `**Next action:**` line, and `state set <slug> "Next action" <text>` removes that line from an older block. When a task ended as `QC PASS` or `Done (no QC)`, `burhan state close` then ticks the Close-out box of the task's plan once the closed line is written, so the box and the state file agree (a plan with no such box, a missing plan or a failed write is reported in the output and never undoes the closed line; the plan write takes no lock); `Paused` and `Superseded` leave the box open.
- **When it shows up:** the agent runs them at each step of the lifecycle; `item set`, `gate tick`, `approve` and `item finish` refuse a wrong step and say why. With `WF_ITEM_CONTRACT=on` the turn-end audit also flags a task file the agent wrote directly that breaks the contract, code edited while `guide` says "not authorized", a code file the build spec does not list or an edit of the spec after approval with no approved deviation.
- **Example:** `burhan item set foo unit 2 reviewed` is refused with "no review section for Sub-unit 2" until `burhan review add foo --kind review --unit 2 --by "Claude · Sonnet 5.5 · fresh subagent"` has written it.
- **Answering several findings at once:** the agent records your one answer with a single command, `finding decide <slug> --said "<your words>" --by <your name> --entry "<n> fixed unit:<N>" --entry "<n> discovery <file>" --entry "<n> accepted <reason>"`, one `--entry` per finding. Every entry is checked, as `finding decide` checks one, before the first row is written: a refused entry (an unknown or decided finding, a missing pointer, a Critical to be accepted) writes nothing and is named. Each row keeps your words after its pointer (`— owner said: "…"`), and a Critical is never accepted.
- **Strict records:** `gate tick`, `approve plan`, `item finish`, `approve qc` and `state close` read the item's whole folder the way `item check` reads it, and refuse while its files disagree with what was done or hold a line burhan cannot place (a second Findings heading, a reused finding number, a box ticked without its record, a pointer to a sub-unit or a row that is not there, a code block never closed or wrapped around lines the checks read), naming the file, the line and what puts it right. `status` names on stderr each open item with a problem; a closed item is checked only when you name it (`item check <id>`). A deviation that fixes a finding names it (`deviation add --finding <n>`): `item finish` waits for that finding's decision, a `fixed` one must point to that row, and `accepted` or `discovery` stay your choice; and a test run piped into another command is recorded as result unknown.
- **Limit:** a command can be skipped, and the hooks only warn. `state compact` reads the commit id as the last hex token of 7 to 40 characters in the old line that git knows as a commit (outside a git repository, the last such token that has a digit and a letter); with none it writes `uncommitted` and the dry run flags the line. It shortens an old Commit or Waiting line only when the line names one item, and reads an item named by one plain word (`release`) only at the start of the line, in backticks or after a `/`; the dry run shows every line before anything is written and says why it left a line of `Now` as it is. The deviation check is a heuristic: once any deviation of an item is approved it stops judging edits of the spec and of the plan's executable parts for the rest of that item, and a plan whose `**Executable parts:**` line was deleted is not judged; the audit cannot see a table row changed by hand from open to approved. An `applied` deviation is the agent's own claim that no decision was needed: nothing checks it, and you see the row in the plan, in `guide` and in `item finish`. The findings gate applies to every task: `item finish` refuses while a finding of its sub-unit reviews has no decision and `approve qc` refuses while a finding of its QC has none; a table written by hand can carry a decision the command never recorded, and the contract checks of a task made before this version stay quiet until its files carry `**Contract:** 1`. `item finish` accepts `--evidence "…"` when the ledger is not written yet; the plan then says the evidence was stated, not proven. A hand edit of the state file ignores the lock of `burhan state`; the turn-end audit reports a change to another live session's block only when this session's own edit-tool write or a successful `burhan state` run shows it, and it cannot prevent one.

### Modes — where the work stops for you
- **What it is:** `step` stops after every sub-unit; `auto` stops at the story and plan once, then runs until a problem that needs your decision (class B: a change of intent or scope, a real choice, security, data, money, an irreversible action, an out-of-scope finding); a problem whose answer is known (class A) is fixed, recorded with `burhan deviation add --apply`, and the build goes on. The commit always stops, in both modes.
- **When it shows up:** set per item; switch in plain words ("go end to end", "wait for my approval", or the Arabic phrases).
- **Example:** `WF_MODE_BUG_BOUNDED=auto` makes bounded bugs start in `auto`.
- **Limit:** a mode is a step in burhan's flow, not the agent's permission setting.

### Autopilot — a queue you authorize once
- **What it is:** a third mode beyond `auto`. You list the stories (`burhan autopilot plan --stories <ids>` shows them first, read-only, with a WARNING on each architectural story or one that names a scope escalator) and answer every question in one round, with no cap on how many, then run `burhan autopilot start --by <your name> --stories <ids>` once, in your own terminal. It refuses to run when stdin or stdout is not a terminal, so a plain call from an agent's shell fails. An agent can still get past this check with a pseudo-terminal, for example `script -c`. After the turn, the report `AUTOPILOT START` names a start it can read in the command text: a plain launch or one through a package runner (`npx`, `npm exec`, `pnpm`, `yarn`, `bunx`, also behind `timeout`), and one inside `bash -c` or `sh -c`, a here-document or here-string fed to a shell, or `script -c`. A start launched any other way, from a script file or through a language's pseudo-terminal library such as Python's `pty.spawn`, is not named. Your wall stays your permission rules. The command records your advance authorization on your machine (`.burhan/local/autopilot/<run id>/`, never committed): your name, the stories in order, the branch `autopilot/<run id>`, the base commit, the limits (the items, 2 failures in a row, a 12-hour deadline unless you choose another) and the time, and it creates and checks out the branch. Unless you give `--id`, the run id tells you what the run was: the date, each story's number with the first words of its name, and your name, for example `2026-12-07-032-fix-agent-bypasses-034-token-savings-dev-dabour`. The agent then carries each story to a commit on that branch, one story after the other, approving with `--under autopilot:<run id>`: the rows say `pre-authorized by <you> in run <id>` where your name would stand, and `burhan autopilot status` lists them apart. It pushes the branch with `burhan autopilot push` after each finished story, so finished work is on the remote if the session ends, and opens one draft pull request with `burhan autopilot pr` at the end of the run or when you ask. A problem that stops one story parks only that story (`burhan autopilot park`); a choice the agent cannot settle is decided with its recommendation and listed as `autopilot-decided`. `burhan autopilot report` writes the report you read first, in your chat language (Arabic or English; the pull request description is always English) with local times, plus `pr-body.md`, an English pull request description you can pass to `gh pr create` when you open the pull request yourself; the summary line it prints is in English. The report gives: how the run ended, then each story with its state read from its files and git, the commits that name it, what is left, the choices made for it, the findings that wait and the approvals made under the run, then what is wanted from you with the exact commands, and what was not measured. `burhan autopilot stop <run id>`, or a file `STOP` in the run's folder, stops it at once, and the stop is recorded in the run record, so it stays when the file is deleted: to go on you start a new run. `burhan autopilot resume <run id>` reads an interrupted run, its item files and git, and says what is done, parked and pending, where the current story stands and the next step; it writes nothing and revives nothing, and for a run that cannot go on it prints the `start` command for you to run.
- **When it shows up:** only when you run `burhan autopilot start`: no sentence and no setting turns it on (`**Mode:** autopilot` is read as `step` unless a live run names the item). Session start names a live run, also after a compaction, so an agent that lost its context continues from the record.
- **Example:** `burhan autopilot start --by "Your Name" --stories 031-a,032-b --hours 8`.
- **Limit:** nothing here is tamper-proof: the record is a file the agent can read and write, and a plain `git push origin main`, `git merge`, `git tag`, `gh pr merge` or `npm publish` typed by the agent is not a burhan command, so it is only reported at the turn end (`AUTOPILOT FENCE`), never refused. Your wall is the agent's permission rules (allow only the commands `start` prints) and a git pre-push hook that refuses every ref but `autopilot/*`. The fresh review, the fresh QC, the real verification, the tests and the fast check stay required for every story; `accepted` is never the agent's, and a Critical it cannot fix parks the story. Tokens are not measured, and neither is CI: the kit does not read checks and the agent waits for none, so you look at the pull request and tell the agent. For a long run, `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` (a percentage of Claude Code's auto-compact window, which can only lower the trigger, for example 50) makes it compact earlier; burhan only recommends it and never writes it into a settings file. Not measured: whether the variable works from the `env` of `settings.json` (Claude Code's documentation does not state it for this variable), what 50 means on a very large window, and what compaction does to the tokens billed over a whole run.

### The commit checkpoint
- **What it is:** before `git commit` the pre-commit hook runs your check command (`WF_CHECK_CMD`) and tells the agent the measured result, and asks whether you chose: (a) commit now, (b) keep going and commit later, (c) you commit.
- **When it shows up:** on any `git commit` the agent runs.
- **Example:** `Pre-commit gate — measured: PASS — `npm test` run by this hook just now.`
- **Limit:** it asks the agent to confirm your choice; it does not stop the command. A check that times out is reported as `NOT VERIFIED`.

### Test-first and sensitive-path nudges
- **What it is:** after a code file is edited (not a test file) a short reminder to write the failing test first; after a file matching `WF_SENSITIVE_REGEX` is edited, your own note (`WF_SENSITIVE_NOTE`).
- **When it shows up:** right after the first code edit of a task in a session (a subagent gets its own), and once again after a compaction; the sensitive-path note after every such edit.
- **Example:** `Code changed — was the failing test written FIRST? If not, test-first was skipped: say so. Then run only the affected test file and the fast check.`
- **Limit:** needs `WF_CODE_REGEX` (and `WF_TEST_REGEX`); with them empty the reminder stays silent.

### Read-only investigations and discoveries
- **What it is:** an `investigation` (or a bug diagnosis marked spike) writes findings and no application code; a `READ-ONLY GATE` warning appears if code was written. Something found mid-task that the task did not ask for is written to the discovery folder for you to decide, never silently fixed.
- **When it shows up:** at the end of a turn (read-only); whenever the agent finds something extra (discoveries).
- **Example:** a found bug is a `Planned` file in your discovery folder until you approve a routed item for it.
- **Limit:** behavioural for discoveries; the read-only warning only sees edits and commands the agent reports.

### Process skills
- **What it is:** six skills that ship with the kit (`burhan-story`, `burhan-plan`, `burhan-build`, `burhan-debug`, `burhan-review`, `burhan-done`), one per phase; the hooks name the skill of the phase and a skipped one is flagged at the end of the turn. Nothing to install and no setting.
- **When it shows up:** at each phase.
- **Example:** `⚠ SKILL GATE (story): a story was CREATED this turn without burhan-story.`
- **Limit:** behavioural. A report, never a block: an agent can ignore it, and Codex learns a skill only by reading its `SKILL.md`.

### How the agent talks to you
- **What it is:** one shape for everything the agent says to you, in the language `WF_CHAT_LANGUAGE` names (empty: the language you write in): numbered one-line questions with lettered options, the recommendation marked and a closing line `reply like: 1a 2b` (and `or: all recommendations`, which counts only when you write it); findings as counts first, then one plain line each, most serious first; three to five lines between sub-units; a final summary of done, measured, not measured and what is wanted from you. `finding list` and `guide` print the open findings in that shape.
- **When it shows up:** in every message of the agent; session start carries the rule and the language.
- **Example:** `reply like: 1 fixed, 2 discovery, 3 accepted "<reason>"`
- **Limit:** behavioural. No hook reads the agent's words, so a message that ignores the shape is not flagged; the CLI cannot print that a finding is already fixed, and the kit files and the CLI output stay in English, except the final report of an autopilot run.

## Prove what was done

### "Done" with no proof
- **What it is:** at the end of a turn that edited code and claimed completion, the audit checks that a passing evidence command ran after the last code edit. It warns when none ran, when the run was before the last edit, when it failed (with its exit code), or when it was blocked or ran in the background.
- **When it shows up:** at the end of the turn, in the agent's context, once.
- **Example:** `⚠ VERIFICATION GATE: completion was claimed, but the last run of `npm test 2>&1 | tail -15` was blocked and never ran. Run it, show the output — or retract the claim.`
- **Limit:** it needs `WF_CODE_REGEX` and `WF_EVIDENCE_REGEX`. The agent proposes them in first-use setup, `npx burhan-kit setup --set check=… code=… test=… evidence=…` saves them, and `npx burhan-kit doctor` warns, once first-use setup is done, when `WF_CODE_REGEX` is empty. It reads a claim from the agent's final message, so an agent that says it could not verify triggers nothing, and it sees only the edits and commands the agent reports.

### The evidence ledger
- **What it is:** each edit and command with its exit code, in order, tagged with the item in flight, written at the end of every turn under `~/.local/state/burhan/evidence/<project>/<session>/` — outside your project. It stores command lines and exit codes only, never their output (a secret typed on a command line would be stored too). Folders are private (0700, files 0600). `npx burhan-kit evidence [--item <slug>] [--json]` reads it. A subagent's steps are tagged with its name.
- **When it shows up:** `evidence` lists it; reviews and QC reports cite it.
- **Example:** `cmd  exit 0  ok  npm test  [slugify]`
- **Limit:** it is written when the turn ends, so a reviewer working inside the same turn does not see that turn yet. On Claude Code the exit code comes from the transcript; on Codex it comes from the session record, and a command with no recorded result is not a pass: the "done" check asks for a run with shown output. A command counts as evidence only when the evidence pattern matches a command the line runs, so `echo "npm test"` or a `grep` for those words does not (heuristic, listed in the [roadmap](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/ROADMAP.md)). A Codex patch path is resolved against the folder the session runs in when that is a subfolder of the project. A command line with a pipe (`npm test | head`) records the exit of its last command, so a failing first command can show as `exit 0`; `evidence` marks those lines. Cleanup: a session folder older than 30 days that holds only ledger files is removed (folders that also hold session files stay until you delete them — in practice nearly every folder, so the ledger grows until you do), and you can delete the whole folder at any time. `WF_EVIDENCE_LEDGER=off` turns it off; `WF_EVIDENCE_DIR` moves it.

### Independent review and QC
- **What it is:** each sub-unit's diff is reviewed, and the final QC (`/burhan:qc <slug>`) runs in a fresh context — in Claude Code the `burhan-reviewer` subagent, or the other agent through `WF_REVIEWER_AGENT`. Every review and QC records **Performed by**; a QC written in the same turn as the code is flagged. Review depth follows risk (a short checklist, or the full security-first one).
- **When it shows up:** after each sub-unit and at the end of routes that include QC.
- **Example:** `**Performed by:** claude · claude-sonnet-5-5 · fresh subagent`
- **Limit:** you accept the verdict (the agent never writes `Accepted by`); same-session work is recorded as a limitation and counted as self-review by `stats`.

### Records and reports
- **What it is:** every item keeps readable files (story, plan, reviews, verification, QC) in the folder you chose; `burhan status --write` builds an index of the folders that hold a story, plan or findings file (a finished plan with no route and no QC file shows `Legacy` and is folded with the other old items under one "N old items" block), `stats` counts routes and QC outcomes over the same folders, `changed --item <slug>` lists files changed since the story's facts were checked (it compares files only and cannot tell whether a fact was right), `pr-body --item <slug>` builds a pull-request description from the files.
- **When it shows up:** at close-out and whenever you run the command.
- **Example:** `| [#003 · slugify](003-slugify/) | feature / bounded | — | — | Awaiting QC | 2026-10-22 |`
- **Limit:** reports are built only from the item files; a missing part is said to be missing.

### Other end-of-turn checks
The audit also warns when a work-item file changed but the state file did not (`STATE-TRANSITION`, which also says when the item has no block in the state file, so burhan cannot link the session to it), when the state file is over its budget (`STATE-SIZE`), when a file says both pending and done (`STALE-STATUS`; only the item's own markdown files — in the item folder and its `reviews/` — and the discovery files are judged, never command output, logs or notes saved elsewhere), when a QC report has no **Performed by** (`QC PROVENANCE`) or was written with the code (`QC INDEPENDENCE`), and when a project with code has no decided baseline (`BASELINE GATE`). Each fires only on its exact condition.

## Memory and team

### Understand the project once
- **What it is:** `/burhan:onboard` (Claude Code) or "Follow .burhan/commands/onboard.md" (Codex). The agent reads the whole project, writes a draft of `.burhan/PROJECT.md` and `.burhan/context/`, shows it with what it could not examine, and keeps it only after you decide: approve, correct, or waive, with your name.
- **When it shows up:** once, in a new session after setup; an approved baseline is not redone, a draft is completed.
- **Example:** `Baseline: Approved — <name> · YYYY-MM-DD` in `PROJECT.md`.
- **Limit:** the agent never writes Approved or Waived itself; burhan checks the form of the line, not who wrote it. Until it is decided, a project with code gets a short reminder on each prompt and a warning at the end of a turn that wrote a story or code — guidance, never a block.

### Project memory and its freshness
- **What it is:** one fact per row, with confidence and evidence (a file path and the first 16 characters of its SHA-256, never content). `npx burhan-kit memory check` finds malformed rows, duplicate IDs, merge markers and secret-looking text; `memory status` marks each fact `fresh`, `changed`, `missing` or `unchecked` (a change through `package.json`, `CHANGELOG.md` or `ROADMAP.md` alone is tagged `(release file only)`, still counted as changed); `memory affected --since <ref>` lists the facts whose files changed (needs Git); `npx burhan-kit inspect` is a names-only look at the tree.
- **When it shows up:** `status` after a large change or release; `check` in CI.
- **Example:** `memory check: no project memory (.burhan/PROJECT.md, .burhan/context/) — nothing to check`
- **Limit:** a changed hash means the file moved on, not that the fact is false; the hash covers the whole file.

### Session links and the state file
- **What it is:** `npx burhan-kit use <slug>` validates an in-flight item, and the session is linked when the turn ends, so gates and the ledger use the right one; a session start lists the items in flight when it is not linked. The state file (`.burhan/local/PROGRESS.md`) is a short per-developer snapshot of where you are, kept under `WF_STATE_BUDGET` lines (default 80); removing an item block that another session is working on is warned.
- **When it shows up:** at session start and at the end of turns.
- **Example:** `⚑ ITEMS IN FLIGHT: a, b — this session isn't linked to one yet — say which, or run /burhan:e2e <slug>.`
- **Close-out:** one session per item; when an item closes, its block shrinks to one line and its details stay in the item folder, so the file stays under its budget.
- **One block, no link:** with exactly one block in `Now`, a session that is not linked is recorded under that block's item, except a turn that wrote only the files of an item with no block (`<docs>/<id>/…`): that turn, and the skills it used, are recorded under no item. A live link always wins; a turn that also wrote a code file or the docs index keeps the block, and so does a turn whose files were written only by a shell command (such as `cat >`), which are not read.
- **Limit:** the state file is local and git-ignored; the durable record is the item folder.

### Team sharing
- **What it is:** committed and reviewed like code: `.burhan/bindings.md`, `.burhan/workflow.config`, work-item folders (one owner each), `.burhan/PROJECT.md`, `.burhan/context/`. Per developer and git-ignored: `.burhan/local/`.
- **When it shows up:** when two people add facts to the same area.
- **Example:** a text conflict in `context/data.md` is resolved by keeping each row; `memory check` then catches a duplicate ID or one fact in two states.
- **Limit:** never use `merge=union` on these files — it merges silently and hides duplicates.

## Where it runs

### Claude Code and Codex
- **What it is:** one shared hook core, six hook entries per agent (session start, your prompt, before a shell command, before a file write, after a file write, end of turn). Your existing hooks are kept and run beside burhan's.
- **When it shows up:** after setup, in a new session.
- **Example:** `ok    .claude/settings.json: all 6 hooks wired` from `doctor`.
- **Limit:** Codex runs project hooks only after you trust them in `/hooks`, and says nothing when they are untrusted; `doctor` reads the trust state from the table names in `~/.codex/config.toml` (never a value) and warns, and the `AGENTS.md` block tells the agent to ask you once. Trust again after an upgrade that changes a hook. Claude Code 2.1.139 or newer is needed.

### Optional extras
- **Role subagents on chosen models (Claude Code):** setting `WF_MODEL_CLAUDE_PLANNER`, `WF_MODEL_CLAUDE_BUILDER` or `WF_MODEL_CLAUDE_EXPLORER` generates a subagent on that model, and `/burhan:e2e` hands that phase to it with only paths. The reviewer subagent exists without a setting (`WF_MODEL_CLAUDE_REVIEWER` sets its model). Their limits are instructions in the agent file, not a sandbox; for Codex use your own profiles in `~/.codex/config.toml`, which burhan never writes.
- **The `burhan-verify` skill:** when `WF_CHECK_CMD` is set, setup generates a Claude skill that runs it before commits; a skill of yours with that name is never overwritten, and Claude Code calls it at the model's discretion (the pre-commit hook runs the check on every commit regardless).
- **The `CLAUDE.md` / `AGENTS.md` block:** a marked block between `<!-- burhan:start -->` and `<!-- burhan:end -->` points the agent at `.burhan/WORKFLOW.md`; text outside it is never touched, and `--no-bootstrap` skips it.
- **Arabic setup:** `npx burhan-kit setup --lang ar` asks its questions in Arabic, and the prompt router understands Arabic phrases.

### Setup, doctor, upgrade
- **What it is:** `npx burhan-kit` in a terminal asks four questions (five when you use both agents), shows a summary and writes nothing until you confirm; `setup --agent` prints the same questions for an agent to ask. `init`, `upgrade` and `uninstall` are dry runs until `--apply`; `init` and `setup` also install the kit in the project first (a devDependency, or a private copy in `.burhan/kit/` when there is no `package.json`), and add a block to your root `.gitignore` when it makes git ignore files burhan installs (only the `.gitignore` files the project commits count: a rule on one machine, such as `.git/info/exclude`, is named by `doctor` and never written, and `upgrade --apply` rewrites an older block). `doctor` is a read-only health check: runtime, kit version, config, hooks wired, Claude Code version, Codex trust, memory baseline, state file size.
- **When it shows up:** at install and whenever you want a check.
- **Example:** `0 fail · 0 warn · 14 ok · 1 skip`
- **Limit:** see [upgrading and rollback](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/docs/upgrading.md) and [CI and Windows](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/docs/ci-and-windows.md).

### Runtime
- **What it is:** the hooks are a Node program: Node 22 or newer, and nothing else (no bash, `jq` or `timeout`).
- **When it shows up:** `doctor` checks it.
- **Example:** `ok    node 24.13.0`
- **Limit:** see [CI and Windows](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/docs/ci-and-windows.md) for what is verified on which system.

## Glossary

- **Story:** the written what and why of one piece of work, with acceptance criteria.
- **Plan:** how it will be built, in small steps called sub-units.
- **Route:** how much process a piece of work gets, from its type and scope.
- **Gate:** a point where the agent stops for you (a story and plan approval, the commit), or a check that warns at the end of a turn.
- **QC:** the final independent check of a finished item, run in a fresh context.
- **Hook:** a small script the agent runs at set moments (session start, your prompt, before a commit, after an edit, end of turn).
- **Ledger:** the private record of every edit and command with its exit code.
- **Baseline:** your recorded decision (approved or waived) on the agent's understanding of the project.
- **Session:** one agent conversation in the project; `burhan use <slug>` links it to an item.
