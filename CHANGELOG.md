# Changelog

## 0.11.0 — 2026-12-24

burhan now reads an item's files strictly and refuses a step while they disagree with what was done, closes the cheapest ways an agent can act for you unseen, puts fewer words in the agent's context and can measure them, gives an autopilot run a readable name and a structured final report, and builds its root `.gitignore` block from the files the team shares. Some item files that 0.10.0 let through are now refused (see "Upgrading from 0.10.0").

### Item files are read strictly
- `item check` and the step commands (`state close`, `approve qc`, `item finish`, `approve plan`, `gate tick`) now share a single reading of the item's whole folder, and a step refuses what it used to skip. In the parts burhan gates, any line that has no place there is a problem: two Findings headings in one section, findings written as bullets, `No findings.` next to rows, the same sub-unit number on two headings, a non-box line in the Gate checklist, a table row with the wrong number of cells, a code block never closed or wrapped around a gated line. Each refusal gives the file and line, and says how to fix it.
- A findings part holds its table or `No findings.`, then notes under the labels the kit writes; a note with an HTML tag start or link syntax is refused. Every review section and QC report carries its own Performed by, a `Diff:` line (what it read) and a `Checks run:` line (what it ran, with the results). The review and QC templates now hold both lines.
- Finding numbers are unique in the whole item, and `finding add` never hands out one already written. A finding in a section that a later re-review replaced still counts: `item finish` and `approve qc` wait for its decision.
- At every step, each ticked gate box is checked again against its record (the approval lines, one review section for each Reviewed sub-unit, the verification record, the QC report once accepted and its findings decided, a passing proof), and a box the route requires that is missing from the checklist is a problem. Each decision is checked again too: `fixed` must name a sub-unit of the plan or an approved or applied Deviations row, `discovery` a discovery file that exists, and `Decided by` a name and a date.
- The count of sub-units is read from the plan's card line (`- **Sub-units:** N — <names>`), and every number up to N must have exactly one heading. A story's or plan's status, and whether a question is material, come only from the real field line, never from a `**Status:**` in prose or in a code block; `**Yes**` counts as material.
- `burhan deviation add <slug> ... --finding <n>` names the review finding a Deviations row fixes. `item finish` then waits for your decision on that finding, and a `fixed` decision must point to that row; `accepted` and `discovery` stay your choice.
- `burhan status` names on stderr each open item whose files hold a problem. Closed items are left alone unless you check one by name with `item check <id>`.
- When a turn edits files of the session's item and leaves a problem that every step would refuse, the `ITEM RECORDS` report shows the first three and the count. It is a report: no hook blocks.
- A test command piped into another one (`npm test | tail`) is recorded in the evidence ledger as result unknown, never as a pass or a failure, and the builder and reviewer text says to run tests without a pipe.

### Fewer ways for an agent to act for you unseen
- An `approve`, `finding decide` or `deviation resolve` run with `--by` during a turn is named when the turn ends, with its item and the name, and you are asked whether it was your word. A run under `--under autopilot:<run id>` and a run that failed are not named. The report reads the command line, not words: a plain launch, one through `npx`, `npm exec`, `pnpm`, `yarn`, `bunx` or `timeout`, and one inside `bash -c`, `sh -c`, `script -c`, a here-document or a here-string. The forms it cannot read are listed in `kit/phases/enforcement.md`.
- A patch-lane turn is named at its end when it edited two or more code files (tests do not count) or any file matched by `WF_SENSITIVE_REGEX`.
- `burhan autopilot start` stops at once, reading and writing nothing, unless both stdin and stdout are a terminal, and prints the command for you to run. A pseudo-terminal still passes that check; the turn-end report names such a start, and your own permission rules stay the wall.
- After a Claude Code compaction, the skills a session used and the lines it was told once are forgotten, so their reminders come back; and each session start shows the session item's stage, its next step and whether code may be edited, taken from the item's files.

### Fewer tokens, and `burhan footprint` to see them
- `burhan footprint [dir]` is read-only. For this project it lists every text burhan places in the agent's context, sorted by the moment its cost is paid (every request, session start, each prompt, each edit, a turn end, on demand), with its size in bytes and an estimate of tokens (bytes ÷ 4). A folder that does not exist exits 2.
- The session-start gates went from 2,949 to 1,368 bytes; on this repository the whole session start went from 4,326 to about 2,750. The skill line of the prompt router and the reminder to write the test first now come once per session and item, once more after a compaction, and once for each subagent.
- `burhan verify` prints the last 20 lines of a passing run, and the whole output, no line cut, of a failing run or of a command that could not start. The full output is kept in `.burhan/local/verify/<slug>.log`.
- `docs/configuration.md` has a new part, "What burhan costs in tokens", on the Claude Code settings that change it; burhan writes none of them.

### Autopilot runs get a readable name and a structured report
- `autopilot start` names the run (its folder and its branch `autopilot/<id>`) after the local date, each story's number and first three words, and your name, in 80 characters or fewer: the longest story loses words first, and no story number is dropped. When the name is already a run folder or a branch, here or on origin, `-2` up to `-99` is added. `--id` still wins, and an old id such as `20261207-1502-416d` keeps working with every command.
- `autopilot report` writes `report.md` in the chat language of your bindings (Arabic or English; any other language gets English and a line saying so), with local times and the zone named. It opens with a line of counts and how the run ended, then gives one section per story: its real state read from its item files and git, its commits, what is left, the choices autopilot decided and the findings waiting for you. It ends with what is wanted from you, as exact commands, and what was not measured.
- The pull request description, `pr-body.md` next to the report, is always English and is what `autopilot pr` uses; the terminal line stays English too.

### The root `.gitignore` block comes from the files the team shares
- In 0.10.0 the block also took in rules of a single machine (`.git/info/exclude`, the global excludes file), so a private rule could reach the shared `.gitignore` and hide `.burhan/PROJECT.md` and `.burhan/context/` from every teammate. Now only the `.gitignore` files the project commits count, every machine gets the same lines, and the block only un-hides inside `.burhan/`; in a folder burhan does not own, it hides your other files again as your rule did.
- A rule found on one machine only is never copied into the block; `doctor` names it as `file:line: rule`, and so do `init`, `setup` and `upgrade`. A broken block no longer stops `init` or `upgrade`; they print a NOTE and leave the file alone.

### Not measured
- Windows and macOS on this machine; they run only in CI.
- A live Claude Code or Codex session on 0.11.0: the turn-end reports, the reload after a compaction, and the token savings read from `/usage` before and after.
- How long a step takes with the strict reading on a large item.
- `autopilot pr` with a real `gh`, and the Arabic run report read by a native reader.
- The `.gitignore` block with git older than 2.53 or with Node 22.

### Upgrading from 0.10.0
- Run `npx burhan-kit upgrade --apply` in each installed project to get the kit text, the templates, the skills and the hooks: the turn-end reports, the reload after a compaction, the piped-run record and the shorter session start live in the hooks. The commands ship with the package.
- The step commands refuse item files that 0.10.0 accepted. Before you go on with an open item, run `burhan item check <slug>` (or `burhan status`, which names each open item with a problem): every line names the file, the line and the fix. Likely ones: a review section without its `Diff:` and `Checks run:` lines, a finding number used twice, a finding of a replaced review section with no decision. Put decisions right through the commands (`finding decide`), not by editing their lines. A file without the `**Contract:** 1` line is only advised, as before.
- A `.gitignore` block that 0.10.0 built from a private rule is rewritten or removed by `upgrade --apply`; read its dry run first.
- Nothing in `workflow.config` has to change.

## 0.10.0 — 2026-11-29

Autopilot mode for a run of stories the owner authorizes in advance, one standard for everything the agent says to the owner, an install step in `init`, and the fixes the first real project and the review before 1.0 showed. One report is removed (see "The turn-end report of an agent-run decision is removed").

### Autopilot mode
- `burhan autopilot start --by <owner name> --stories a,b` is the owner's advance authorization for one run. It records who, the stories in order, the limits (`--hours`, `--max-items`, `--max-failures`) and the deadline under `.burhan/local/autopilot/<run id>/`, then creates and checks out the branch `autopilot/<run id>`. The agent never runs it.
- Inside a live run the agent adds `--under autopilot:<run id>` to `approve story|plan|qc`, `deviation resolve` and `finding decide|discover`. The row then carries the stamp `pre-authorized by <owner> in run <id>` where a person's name would stand, and the run's own log gets the line first. The agent never accepts a finding and never leaves a Critical to a discovery. The command is refused (exit 2, nothing written) for a run that is missing, stopped, past its deadline, at its limit or finished, for a story that is not the run's current one, on the wrong branch, for a Paused plan, and with `--by` or `--said`. The run takes one story at a time.
- `autopilot status`, `stop` (the kill switch: a `STOP` file in the run's folder, after which `--under` is refused), `done` (the story must be QC PASS or Done (no QC)), `park` (the plan is set to Paused, a story that depends on it is parked too), `decided` (a choice the agent made, with its recommendation, listed in the final report) and `report` complete the run.
- `burhan autopilot plan --stories a,b` is read-only and writes nothing. It prints one WARNING for each story whose route is architectural or whose routing reason names a scope escalator, and one for a route that is not exactly `<type> / <scope>`; `start` prints the same warnings. It reads the routing-reason text and can miss an escalator, so it always warns on architectural scope and says so.
- `burhan autopilot resume <run id>` is read-only and is for after an interruption: the standing and the limits left, the stories done (with their commits), parked (with the reason) and pending, the story in progress, whether the branch is pushed (read from the local remote-tracking ref, no network), the findings count and one next step. A run that is stopped, expired, at its limit or finished is not revived: the output says why, what may still be shipped, and prints the owner's `autopilot start` command for the stories not reached. Session start names `resume` for a live run.
- The agent pushes after each story with `burhan autopilot push <run id>`. It pushes only `refs/heads/autopilot/<run id>`, never forced and without tags, and refuses a dirty tree, no story done, no commit after the base, the kill switch and the deadline. A failed push leaves the story done. `burhan autopilot pr <run id>` opens one draft pull request for the whole run with `gh` (without `gh` it says it was not opened and prints the command) and never merges.
- CI is not measured: `autopilot status` and the final report say "CI was not measured: the kit does not read checks; the owner looks at the pull request", and no command reads checks or waits for them.
- The setup describes three modes (step, auto, autopilot), recommends and defaults to `auto`, shows autopilot as closed, and refuses `mode: autopilot` in an answers file. `burhan state set <slug> Mode` is refused. A new template, `kit/templates/autopilot-batch.md`, numbers the owner's questions continuously under each story.
- What the kit does not do: hooks still never block. The turn-end report names a turn that ran `autopilot start`, a run record written by hand, and, while a run is live, a push of another ref, a force push, a merge, a tag, a publish or a checkout of a protected branch. A plain `git push origin main` is not a burhan command, and the run record is a file the agent can write; the wall against those is your own permission rules and a pre-push hook, not burhan.
- A run record whose `base.sha` or a done story's `commit` is not 7 to 40 hex characters is read as unreadable, and the text `resume` prints from a record goes through a plain-text check.

### One standard for what the agent says to you
- `burhan finding list` and `burhan guide` print an owner view: a counts header, the most serious first, one line per finding, a reply line such as "1 fixed, 2 discovery, 3 accepted" or "all recommendations", and the agent's commands once as a template. Ten findings are 20 lines and 2,031 characters instead of 48 to 52 lines and 7,321 to 7,850. "accepted" is offered only when a non-Critical finding is open.
- `burhan finding decide <slug> --said "<your words>" --by <name> --entry "<n> fixed unit:<N>" ...` records your answer on several findings in one run. It checks every entry before it writes anything, keeps your quote in each row, refuses a Critical accepted, a duplicate and an already decided finding, and puts the files back if a write fails.
- `burhan item finish` names the open gates in full, a finding command no longer prints a `skill:` and `next:` trailer, and an unknown or missing command gets an error and one pointer line instead of the full usage.
- The kit text, the six skills, the planner and reviewer agents and the story, plan, review, QC and findings templates now say how to talk to you: numbered questions with lettered options, the recommendation marked and a closing "reply like 1a 2b", the decision first, findings as counts then a short table, a short report between sub-units, and a final summary of done, measured, not measured and what is wanted. The sentence that capped a round of questions at about four is removed, so the number of questions per message is no longer limited.
- `WF_CHAT_LANGUAGE` in `workflow.config` (and the Chat language row of the bindings template) names the language the agent talks to you in. An empty or non-language value is dropped, and session start tells the agent to answer in it.

### The turn-end report of an agent-run decision is removed
- The turn-end report that flagged an agent-run `approve`, `deviation resolve`, `finding decide` or `finding discover` is gone: the warning gate, the info line, both word lists, and the per-session `approvalword` and `decisionword` files. A word list neither covers every way to answer nor proves who wrote the answer. The rule stays as written text (WORKFLOW §4 D: the agent never approves for you), and the commands still refuse a name that looks like an agent. If you relied on that report, it no longer appears; the check that remains is the one you do when you read the owner view and decide.

### Installing the kit
- `burhan init --apply` installs the kit when the project has none: as a devDependency by the project's own package manager when it has a `package.json`, otherwise as a private copy in `.burhan/kit/` (`npm i --prefix`: nothing at the project root, nothing machine-wide). The step runs first, is shown in the dry run, and a failed install stops with the command, its exit code and the end of its output and leaves the project as it was. `upgrade --apply` updates an older private copy and leaves a newer one alone; `uninstall` removes it.
- The kit finder ignores the `_npx` folders where npm keeps its temporary installs, which was the cause of a kit that was found and then missing; it counts the private copy. Session start names the private launcher by its absolute path.
- A marked block in the project's root `.gitignore` keeps the installed skill and agent files from being ignored. Your own lines stay byte-identical, burhan never creates the file, only an existing one, and only when git hides a file burhan installed; a second run changes nothing and `uninstall` removes only its block. `doctor` and `setup` say so. The README's first step is `npx burhan-kit`.

### Smaller fixes
- `burhan status` and `burhan verify` refuse a link that leaves the project, and `verify` writes its record through a no-follow open.
- The CLI reads every `WF_*_REGEX` pattern with the hooks' own linear matcher (`src/lib/pattern.ts`), so there is one reading everywhere and no hang; a source test keeps any file from building a regular expression from a user pattern. A pattern that only meant something in JavaScript (`\d`, a back-reference) now reads the way the hooks read it.
- Every item writer refuses a file that is not valid UTF-8 and leaves it byte-identical; `autopilot park` reads every plan before its first write.
- The tests of the private kit copy run on Windows (the fake kit leaves `burhan.cmd` and folders are removed with `rmSync`).

### Not measured
- Windows and macOS on this machine for any of the above (ci ran them on Windows and macOS: the push of 6423e90 was green on both, run 46208122049), and a live Claude or Codex session following the new text, the owner view and the autopilot commands.
- The install step over a real network, and with pnpm, yarn or bun: only an offline install of a packed tarball, with a fake npm, was run.
- A real remote or `gh pr create` for `autopilot push` and `pr`; CI itself, which no command reads.
- The removal of the turn-end report by a hand run; the proof is a test that failed before the removal and passes after.
- The Arabic wording of the setup and the READMEs, read by a native reader.

### Upgrading from 0.9.1
- Installed projects need `upgrade --apply` (`npx burhan-kit upgrade --apply`) for the kit text, the skills and the hooks; the commands ship with the package. Until then a project keeps its old hooks, including the old kit finder.
- `init --apply` in a project with no kit installs one: read its dry run first, since it starts your package manager.
- Nothing in `workflow.config` has to change. `WF_CHAT_LANGUAGE` is optional.

## 0.9.1 — 2026-11-21

The kit runs with no network, ships its own process skills, answers `--help` for every command, and fixes small gaps found since 0.9.0.

### The kit runs with no network
- The kit looks for its own command without touching the network: a file `burhan` in the project's `node_modules/.bin` (`burhan.cmd` or `.exe` on Windows), or a `burhan` on the PATH. `burhan setup` prints one step before its Step 3 block when it finds none: `npm i -D burhan-kit@<version>` in a project with a `package.json`, `npm i -g burhan-kit` in one without. `burhan doctor` gives a warning with the same command, never a failure. The session-start hook adds one line, `KIT COMMAND NOT FOUND`, that tells the agent not to install the kit without your yes and to ask you to run the command. burhan does not run npm and does not edit `package.json`.
- The block in `CLAUDE.md` and `AGENTS.md`, the bindings template, the README and `docs/configuration.md` now name the kit command the same way (`npx burhan-kit` runs the copy installed in the project; a plain `burhan` works only where it is on the PATH). The README and `docs/configuration.md` also say what the tool needs: Node 22+, Claude Code 2.1.139 or newer and/or Codex with its hooks trusted, the kit installed in the project or on the PATH.
- `burhan setup --set full=<regex>` lets a project name its whole-suite command, with the same pattern rules as `evidence=`. `full=` alone is accepted once a check is saved; before that it is refused and nothing is written, and a save with only an empty value is refused with "nothing to save". `burhan doctor` warns when a test or evidence pattern is set and the full pattern is empty, and the `full run: cannot tell` line of `guide` and `evidence` now names `setup --set full=`.

### burhan ships its own process skills
- Six skills, `burhan-story`, `burhan-plan`, `burhan-build`, `burhan-debug`, `burhan-review` and `burhan-done`, say for each phase when it applies, a short rule list, and the shortcuts a model tells itself with a one-line answer; each points to the phase file that holds the rules. burhan no longer depends on a separate plugin for its process skills. One phase-to-skill table is read by `guide`, the advice after a command and the hooks; the turn-end skill check only reports.
- `burhan init` and `burhan upgrade` install the skills to `.burhan/skills/<name>/SKILL.md` and, for Claude, as managed `.claude/skills/<name>/SKILL.md`; Codex reads the same files. A skill of your own with the same name is never overwritten, a link that leads out of the project is refused, `uninstall` removes only what burhan wrote, and a missing `.burhan/skills/` is a `doctor` warning.
- `WF_SKILLS` is removed: the skills are always on and nothing reads the line. A project that still has it gets it named by `doctor` and `upgrade`, and nothing breaks. `setup` no longer writes it and no longer mentions installing a plugin.
- The prompt router's wrapping-up line now says to route first when there is no item.

### The command line explains itself
- `burhan <command> --help` prints the usage of that command, and `burhan item list` prints one line per work item (the same rows as `status`, read-only).
- `burhan verify` refuses an item that has not reached the build (exit 2, nothing recorded).
- `burhan approve story` retires the intake line of the state block.
- `burhan changed` no longer says the story's facts still hold when it only compared files.

### Closing an item
- `burhan item close <slug> --already-satisfied "<reason>" --by <owner name>` closes an item whose story the code already satisfies. The reason is kept in the item folder, the new outcome is `Already satisfied`, an agent's name is refused as in `approve`, and the plan is never touched.
- `burhan deviation done <slug> <n> --in unit:<N>` writes the `Carried out in` cell of an approved deviation row. `burhan item finish` refuses an approved row with no trace, and `burhan item check` reports `deviation-untraced`. The check reads only the form of the trace, not whether the change was really made.
- `burhan state close` ticks the plan's Close-out box for the outcomes QC PASS and Done (no QC), and only those. The closed line is written first; a failure on the plan is said on one line and never fails the close.
- An old folder stops looking like an item: a folder counts as one only if it holds `<slug>-story.md`, `-implementation-plan.md` or `-findings.md`. A Completed plan with no Route line and no QC file shows as the derived state `Legacy` (never an outcome of `state close`), and the status index folds the Legacy items under one counted block. `stats` and `state compact` use the same list.

### Smaller changes
- Kit text: the plan template shows the `Why separate:` codes alone and gives the Knowledge review line a wording that is valid at plan time; Branch and Baseline accept `none yet` and `none (no PROJECT.md)`; the story stage file has examples of a patch, of a one-line feature (bounded, never a patch) and of a public-API doubt.
- With exactly one block in the state file and no live link, a turn that wrote only files of an item that has no block is recorded under no item, and so are the skills it used. `burhan evidence --item <block>` no longer shows that turn, and `burhan stats` counts it under "(no item)". A live link still wins; a turn that also wrote a code file, the docs index or a file of the block itself keeps the block, and so does a turn whose files were written only by a shell command, which are not read.
- The README, in English and in Arabic, is rewritten for 0.9: a "Your first task" section, a table that names every command `burhan --help` prints, the numbered `work/NNN-slug/` folders, the skills in the install tree and the uninstall list, and the 0.9 decision model. One sentence is corrected: `init` keeps the work and discovery folders private, while the setup wizard recommends putting them in git. `tests/readme.test.sh` now fails when a command of `--help` is not named in both READMEs.
- A test helper of this repository, `t_age` in `tests/lib.sh`, builds a UTC time stamp, so a local hour that is ambiguous no longer makes the tests fail.

### Not measured
- Windows and macOS for the new commands and the skill install, and a live Claude or Codex session reading the new help, the hook line and the skills.
- A weak model reading the new hook line, and the skill check of the turn-end report on a weak model.
- Codex loading a project skill folder by itself.
- A hook that still reads the skill memory of a block before a file of a block-less item is written: at worst a reminder is skipped.
- The setup wizard run interactively, the new README followed by a live agent, and the Arabic README read for style by a native reader.
- A real project with about 99 old folders under the new item rule, and two closes of different items at the same time.
- The six skills after their last fixes (the trials ran before them).
- The kit has no skill yet for finishing a branch or for running agents in parallel.

### Upgrading from 0.9.0
- Installed projects need `upgrade --apply` (`npx burhan-kit upgrade --apply`) for the skills, the block text in `CLAUDE.md` and `AGENTS.md` and the kit text; the commands ship with the package.
- If `.burhan/workflow.config` still has a `WF_SKILLS` line, delete it: it is no longer read.
- A plan already in flight with an approved deviation row that has no `Carried out in` trace is now refused by `burhan item finish`; `burhan deviation done <slug> <n> --in unit:<N>` writes the trace.

## 0.9.0 — 2026-11-11

Review findings you decide, shared state written safely, numbered work items, and a plan split by written criteria.

### Review findings need your decision
- Every review and QC finding now needs a decision of the owner before `burhan item finish` and `burhan approve qc`: `finding add|list|decide|discover` write and read a Findings table in each review and QC report. A decision is fixed, a discovery, or accepted with a written reason; a Critical is never accepted. `finding list` puts the open ones to you as one question with the ready commands and a recommendation.
- The gate is always on: the plan line `- **Findings gate:** on` is gone and nothing reads it. An item made by an older version has a plan without that line and is now gated when it is finished.

### A problem with a known fix is fixed, not stopped on
- `burhan deviation add --apply "<why no decision is needed>"` records a row as `applied`: the agent fixed a problem whose answer was known, says so, and the build goes on in step and in auto mode. A row without `--apply` stays open and stops the build until you decide. `guide` and `item finish` list the applied rows for you.

### A plan is split into few real sub-units
- A piece is its own sub-unit only when it touches a sensitive path or a scope escalator (A1), writes your decision or a gate state (A2), or needs its own failing and passing test (A3). `burhan item check` reports a sub-unit with no `- **Why separate:**` line, and more than 6 sub-units with no `- **More than 6 because:**` line. The 400-line condition of review groups is gone.

### The shared state file is written safely
- Every write of the state file by the CLI takes a lock and replaces only the named block with one atomic rename, so two sessions on two items no longer lose each other's block. `burhan state show|set|close` let an agent change its own item block through the CLI. A direct edit of the file is still possible and nothing stops it; the turn-end report names some of them, not all.

### Work items are numbered
- `burhan item new` makes `<docs>/NNN-slug/` (three digits, the highest number + 1, `001` when there is none). Every command takes the full id, the number (`12` or `012`) or the plain slug, and refuses one that two items share, naming them. Older folders keep their name and sort after the numbered ones; nothing is renamed. The same number can still appear on two clones: `item check` and `doctor` warn about it, nothing prevents it.

### Smaller changes
- `burhan guide`, `burhan evidence` and `burhan item finish` name the config line the parser refused when a pattern key is empty because of it (for example a `$` inside double quotes), with the one-line fix.
- The `onboard` command does the first-use setup itself when `WF_STACK_SETUP` is `pending`, and goes on to the onboarding in the same turn.

### Not measured
- Windows and macOS for the new commands, two real Claude sessions writing at once, a weak model following the new kit text, and the turn-end report on Codex.

### Upgrading from 0.8.1
- Installed projects need `upgrade --apply` for the kit text (`npx burhan-kit upgrade --apply`); the commands ship with the package.

## 0.8.1 — 2026-11-04

Fixes to how `burhan guide`, `burhan evidence` and `burhan item finish` read the proof, and a few commands made more careful.

### The proof is read the same way everywhere
- `burhan guide` and `burhan evidence --item <slug>` now read the item's `burhan verify` records as well as the hook ledger and say which one decided, so the `full run:` line no longer says "no" after a passing `burhan verify` in the same turn or in a project without hooks.
- A failed latest record gives "no"; a record on another code state is named and the ledger decides; a record with no code state is "yes (stated)" with a note of what the ledger cannot see.
- `item finish` with an empty `WF_EVIDENCE_REGEX` takes a passing record as "stated, not proven" (a failed record still refuses), and `guide`, `evidence`, `item finish` and `burhan stats` give one line and exit 2 for an unreadable ledger instead of a stack trace.
- Twelve smaller flaws in how these reports read the proof are closed: a record that matches only the other pattern names the right one (`WF_FULL_TEST_REGEX` or `WF_EVIDENCE_REGEX`), `item finish` says "no burhan verify record that counts" when a record exists and does not count, and `evidence --item <slug> --last 0` says that no steps are shown.

### `burhan item finish` is stricter in one case
- A hook-ledger folder that exists but holds no step of the item (and none under no item) is now read like no ledger: `item finish` asks for a `burhan verify` record or `--evidence`, where it used to finish. The way through: run the proof with `burhan verify <slug> -- <command>`, or pass `--evidence <text>` (stated, not proven). A ledger with any step of the item, a docs edit included, finishes as before.

### Smaller changes
- A review run inside the turn that built the sub-unit no longer fails on a ledger it cannot see: `burhan evidence` says that the steps of the current turn are not in the ledger yet, and the kit's review text tells the reviewer to run the GREEN command itself and never to propose FAIL on the missing ledger alone.
- `burhan state compact` reads an item called by a common word only where it is clearly the item, leaves a line that names two items or one still in flight (and says which), keeps the bytes of every line it does not cut, and, with `--apply`, refuses a state file that is not valid UTF-8; `scripts/measure-artifacts.mjs` refuses bad arguments with a message.
- A table in the kit's templates, and the one `burhan pr-body` writes, no longer sits directly under a line of text, so it shows as a table in viewers that need a blank line above it.

### Upgrading from 0.8.0
- Installed projects need `upgrade --apply` for the kit text (`npx burhan-kit upgrade --apply`); the commands ship with the package. Nothing in the hooks changes.

## 0.8.0 — 2026-11-03

A proof you can show (`burhan verify`), commands that work from any subfolder, and a release pipeline that cannot publish a prerelease as the latest version.

### `burhan verify` runs the proof and records it
- `burhan verify <slug> -- <command>` runs the command itself, without a shell, shows its output and appends one line to `<slug>-verify.jsonl` in the item's folder: the argv, the exit code, the time and a fingerprint of the code state before the run. Exit 0 on a pass, 1 on a failure or a command that could not start (both are recorded), 2 on a refusal.
- `burhan item finish` takes the latest record of a proof command on the current code state: a pass proves, a failure stops the finish even with `--evidence`. With no hook ledger and no record that proves, it refuses and names `burhan verify`; `--evidence` text is still accepted and stays "stated, not proven".
- On Windows a `.cmd` or `.bat` runs through `cmd.exe /d /s /c` with every part quoted; an argument holding `&`, `|`, `<`, `>`, `^`, `%`, `"`, `(`, `)`, `!` or a line break is refused, never escaped.
- Known limits: a record says a command ran and how it ended, not that it tests the right thing, and it is not signed. Outside a git checkout a passing record is only stated.

### Commands find the project from any subfolder
- Every command except `init` works on the nearest folder, at or above the one it runs in, that holds `.burhan/WORKFLOW.md`, as git does. When that is not the current folder it prints one line, `project: <path>`, on stderr; stdout and `--json` do not change.
- A `[dir]` that does not exist, or a file, is refused and not walked up from. A `.burhan/` folder without `WORKFLOW.md` is not a project. A nested install is made with `init <dir>`, never with `setup`.
- On Windows the guard for writes outside the project reads `..` in a link the way Windows does, so a link made to leave the project only under that reading is now refused. On Windows CI, `076ca70` failed three tests that expected the other answer and `6150ff7` passed, and so did the Windows job on `f7cdfd4`, the commit that set this version.

### The agent is asked to run `burhan guide` first
- The block `burhan init` writes into `CLAUDE.md` and `AGENTS.md` carries a five-point start-up list: run `guide`, run the skill it names, edit only when it says AUTHORIZED, change state only through burhan commands, run the proof through `burhan verify`, then `item finish`, before saying done. The list doesn't mention hooks. It is an instruction, not a lock: nothing stops a direct file edit, and the docs say so.
- `burhan guide` with no item, or with several in Now, exits 0 and says what to run next (it exited 2). `item set`, `approve` and `deviation resolve` end with a `next:` step.
- `burhan setup` refuses a sensitive path written as a pattern (`^src/x` was escaped and matched nothing, with no warning) and prints how many project files each code, test and sensitive pattern matches. `burhan doctor` warns when such a pattern matches no file; both counts need a git checkout.

### The release pipeline
- A version with a prerelease part (`X.Y.Z-anything`) is published under `next`, never under `latest`; a plain `X.Y.Z` goes to `latest`. The guard also refuses a malformed version and a version with no CHANGELOG section.
- A new `github-release` job writes the GitHub Release from the CHANGELOG section after a successful publish. Both workflows start from `permissions: {}` and each job names the token rights it needs. Dependabot proposes the action pin updates, once a month. `SECURITY.md` says how to report a vulnerability.
- Not measured: the dist-tag step and the `github-release` job have not run on GitHub yet; this release is their first run.

### Upgrading from 0.7.1
- Run `npx burhan-kit upgrade --apply` in every project. It refreshes the kit files and the burhan block in `CLAUDE.md` and `AGENTS.md`, and adds no hook entry; your `workflow.config` and `bindings.md` are kept. Nothing in the hooks changes.

## 0.7.1 — 2026-10-29

`npx burhan-kit` works again on Windows: the package now exposes the CLI under the package name as well as `burhan`, so npm finds the command when it runs a package by its name. Nothing else changed.

## 0.7.0 — 2026-10-27

An agent no longer writes a task's files from memory, and a plan becomes something a weaker model can follow. New
commands make the task files from the templates, move their statuses one step at a time, record reviews, approvals
and deviations in the exact form the checks read, and say what comes next. A plan is now two files: the decisions, and
a build spec with the complete test and code of every sub-unit; the agent that builds follows them exactly and stops
when a step fails unexpectedly. The size limits on story, plan and review files are gone. The checks that read the task
files stay off in a project until you switch them on.

### A session reads fewer words of burhan's own files at each stage
A session reads fewer words of burhan's own files at each stage of a task, and no rule or check was removed to get there; a session that goes through every stage reads 247 words more than before, and every session starts with 35 more (details below). Words and bytes are measured with `scripts/measure-artifacts.mjs`, run before and after; tokens are an estimate (bytes divided by 4), not a tokenizer count, and no real agent session was measured.

- **The state file.** A closed task's line has one shape: `- <slug> · <type> / <scope> · <outcome> · <commit id, or uncommitted> · <folder>` (`phases/close-out.md`). `burhan state compact` shortens the old lines of closed tasks: it is a dry run unless `--apply` is given, it never touches a `###` block, the old text goes to the task's `<slug>-state-notes.md` first, and `--apply` keeps a `.bak` copy. The hooks and commands that read the state file were run on a compacted file. Measured on the maintainer's own state file: the dry run saves 31 of its 2,676 words, because most of the file (1,998 words, 757 of them in blocks of closed tasks) is in `###` blocks that the command leaves to the session that owns them.
- **The plan's checklist.** The gate checklist is written from the route by `burhan item new`, from one table, so a route gets only the gates it needs (a release has 9 gates and 129 words, a refactor 11 and 199, a feature 15 and 232; the old list was 15 gates and 250 words for every route). A fresh plan goes from 932 words to between 805 and 908. A plan made before keeps its full list and works unchanged. If a project's own `.burhan/templates/plan.md` has an extra gate, `item new` replaces that checklist for the ten exact routes.
- **`lifecycle.md` and `e2e.md` are split by stage.** `e2e.md` is a short sequencer and each stage has a file (`stage-story.md`, `stage-plan.md`, `stage-build.md`, `stage-finish.md`) that the map in the core names. What a session loads at a stage, in words (`e2e.md`, `lifecycle.md` and that stage's file): story 1,614, plan 1,623, build 2,299, finish 1,257, against 3,465 before. A session that goes through every stage reads 3,712 words, 247 more than before, and the core grew by 35 words (the map). No rule was removed: the rule inventory and a sentence-by-sentence check prove it, and five sentences that were in two files are now in one.
- **The review file.** A finding row is the claim, the location and the result in one line; long probe output goes in `reviews/evidence/<slug>-su<N>.md`, which is not read by default; and the Assess step reads the review file by need (its headings, the sections of sub-units not yet Reviewed and the latest fix round) while QC still reads everything. The 28,047-word review file of the 0.7.0 work was analysed first (47% of it is finding and status table rows; only two instructions make an agent read the whole file) and nothing in it was deleted or rewritten.
- **Known limits.** The reading rule for the review file is text the agent follows; no hook enforces it. `state compact` reads a commit id as the last hex token of 7 to 40 characters in the old line (else `uncommitted`), and the dry run shows every line before anything is written. Windows and macOS runs of the new tests are not measured.

### The guide names the process skill, and a passing full run is reused
With `WF_SKILLS=superpowers`, `burhan guide` names the process skill to run before the next write, from one table of stage → skill (the phases of `phases/skills.md`), and the commands that open a stage (`item new`, `approve`, `item set`, `item finish`, `deviation resolve`) print the same line. The line says whether the evidence ledger shows the skill already run for this item in the latest session of the project; the ledger is written at the end of a turn and the command has no session id, so it cannot see the current turn and can name the previous session's record in the first turn of a new one. `burhan guide` prints nothing about skills when `WF_SKILLS` is empty or `none`. The hooks' behaviour is unchanged (`item-stage.mts`, which they share, gains the table function they do not call). `WF_SKILLS` is read the way the hooks read it: the shell environment, with a config file's value over it. Not measured: whether an agent follows a line it ran itself more than the hook's reminder.

- **A full run is reused.** `phases/stage-finish.md` has one rule, Reusing a full run: one passing run of the full suite after the last code edit is enough for verification, QC and the commit; run it again only if code or tests changed since (docs, CHANGELOG, ROADMAP and comments do not count); a QC confirmation round runs the tests of the changed areas unless the fix lands outside the findings. `stage-build.md`, `qc.md` and the plan template point at it.
- **A `full run:` line.** `burhan guide` (and `burhan guide --json`, as `fullRun`) and `burhan evidence --item <slug>` (text only) say whether a passing full run exists after the last code edit, and when: `yes`, `no`, `none` or `cannot tell`. A code edit is an edit of a path matching `WF_CODE_REGEX` or `WF_TEST_REGEX`; a full run is a command matching the new key `WF_FULL_TEST_REGEX` that passed and was not piped. A run started in the background has no result in the ledger: it never counts, and the line names it so the log is read before the suite is run again. Nothing blocks and no hook warns because of either line.
- **New config key `WF_FULL_TEST_REGEX`.** Empty means the line says it cannot tell. `burhan doctor` names the key as missing in an existing project's config (a warning, not a failure): copy it from `workflow.config.example`.
- **What the ledger cannot see.** A shell edit (`sed -i`, a script, a formatter), an edit made outside the session, the current turn, a run whose recorded exit hides a failure (`npm test || true`, `npm test; echo done`: the ledger keeps the last command's exit), and the difference between a comment and code in a code file: after one of these the line can say `yes` for a run that is stale, or `no` after a comment edit. Not measured: Windows and macOS runs of the new tests.

### Upgrading from 0.6.0
- Run `npx burhan-kit upgrade --apply` in every project. It refreshes the kit files (the phase files, the commands,
  the templates and the hook scripts) and adds no hook entry. Your `workflow.config` and `bindings.md` are kept.
- **To switch the new checks on in an existing project, add one line to `.burhan/workflow.config`:
  `WF_ITEM_CONTRACT="on"`.** Without it the contract check, the stage check and the deviation check stay off; the approval
  report runs either way, and the prompt hook now records whether your message had approval wording (a small file in
  the evidence store); a project made by `burhan init` starts with it on. `burhan doctor` names a value that is not
  `on` or `off`.
- A task started before 0.7.0 keeps working: its files are checked as advice only, and are judged by the audit only
  once they carry the line `**Contract:** 1` that `item new` writes. An old plan has no build spec and no Deviations
  table; `item check` names them as advice.
- **The word and line limits are gone.** A story, plan, review, QC, verification, findings or discovery file may be any
  length, and the commands accept any length of text. `burhan stats` no longer prints a "File size" line and
  `burhan stats --json` no longer has the `words` key: a script that reads it must stop. What stays: no control
  character in a command argument, the state file's line budget, the router's two lines, and a folder name of at most
  100 characters.
- The kit text no longer tells the agent to `git stash`: to tell an old failure from a new one it re-runs the check on
  a clean copy of the commit the work started from (`git worktree`).
- Codex was not run: whether it asks you to trust the changed hook scripts again is not measured.

### Added
- **Commands for a task's files.** `burhan item new <slug> --type <t> --scope <s>` makes the story, plan (and build
  spec) or findings from the templates, with `**Contract:** 1`, and the task's block in the state file; `item set` moves
  a plan or a sub-unit status one step along its ladder (Reviewed needs a review section; a Completed plan reopens only after a
  failed QC, or with `--reopen "<why>"` when its QC passed); `gate tick` ticks a gate of the plan's checklist when its evidence exists, or with `--evidence`;
  `review add` writes a review, QC or verification with Performed by in the exact form; `approve story|plan|qc` writes
  your approval and ticks its gate (a plan is approved together with its build spec); `item finish` completes a plan;
  `item check` names every fault in a task's files; `guide` says the stage, the next step and whether code edits are
  authorized now.
- **The plan as an executable spec.** Two files per plan. `<slug>-implementation-plan.md` holds the decision card, the
  table that maps every acceptance criterion to its sub-unit and test, what the story got wrong (with file:line), the
  rulings, the gate checklist, the Executor rules and the Deviations table. `<slug>-build-spec.md` holds, per sub-unit,
  the files, the complete test, the RED command and its expected output, the complete code (or a before and after
  edit), the GREEN command and its output, the lint command and the interfaces it produces and consumes, and a
  "Not verified" section where the planner lists what it could not read or run. `item check` names a missing coverage
  table, a missing build spec or section, an AC with no test, and a sub-unit with no spec.
- **Strict execution.** The agent that builds follows the plan and the spec exactly. A step that fails unexpectedly
  (a RED that does not fail as the spec says, a GREEN that fails, a file that differs) means stop: `burhan deviation
  add` records an open row in the plan's Deviations table, `burhan guide` then says code edits are not authorized, and
  only the owner's `burhan deviation resolve <slug> <n> --approved|--rejected --by <name>` lets the work go on (an
  approved deviation updates the plan and the spec first, then the code). The gate "No open deviation" and `item finish`
  refuse while a row is open. After a sub-unit only its own test files run, then the fast check; the full suite runs at
  QC, before a commit, or when a fix lands outside the covered tests.
- **A written contract** for story, plan, build spec, review, QC, verification and findings files, read by one module
  that the commands and the hooks share (`item-contract.mts`, `item-model.mts`, `item-stage.mts`).
- **Four turn-end checks.** The contract check flags a task file the agent wrote directly that breaks the contract, or
  created by hand without the marker; the stage check flags code edited while `guide` says "not authorized"; the
  deviation check flags a code file the build spec does not list, an edit of the spec, or an edit of the plan's
  executable parts (the coverage table, the executor rules, the Covers lines) after approval, when no deviation is
  approved; the approval report names every `approve` and `deviation resolve` command the agent ran and flags it when
  your latest message had no approval wording. The first three need `WF_ITEM_CONTRACT=on`.
- **Placeholders.** `approve story` and `approve plan` refuse a story, plan or build spec that still has a line of its
  template word for word (a `<…>` placeholder, an empty table row) and name it; `item check` names the same once the
  file is Approved or later (`placeholder-left`). The check is exact: a line `item new` filled in, or an angle bracket in
  your own text, is not a placeholder; an empty table row is named too. The review, QC and verification templates now carry `**Contract:** 1`.
- **`WF_ITEM_CONTRACT`** (`on` or `off`; absent means off).
- **Documentation of the model choice.** `docs/configuration.md` has a section on choosing a model for each role
  (planner, builder, explorer, reviewer) with the existing `WF_MODEL_CLAUDE_*` keys: it is optional, leaving them empty
  changes nothing, and you can ask your agent to set them for the project. burhan has no effort setting. This is
  documentation of what 0.6.0 already did, not a new setting.

- **Review groups and small commands.** `review add --kind review --unit 1-2` writes the group heading
  (`## Sub-units 1–2 — …`) that `item set unit N reviewed` now reads; `item set <slug> findings concluded` concludes a
  findings file; `item set <slug> plan in-progress --reopen "<why>"` reopens a Completed plan whose QC passed and records
  `Reopened after PASS`; `approve qc` ticks the QC gate; `review add` refuses a sub-unit the plan does not have and a QC
  round that skips one.
- A plan file that lost its `**Contract:** 1` line while the item's other files still have it is named by the turn-end
  audit (otherwise every check would treat it as an old file). The approval report also reads Windows launchers
  (`node dist\cli.js`, `burhan.cmd`) and a quoted slug.
### Changed
- `item set <slug> plan completed` is refused: a plan is completed by `item finish`, which checks the sub-units, the gates,
  the open deviations and the proof. A QC report that has its verdict on the Date line (the template's form) is read by
  `approve qc`, `gate tick`, `item set` and `guide` like one with the verdict on its own line, and an `Accepted by`
  line counts only in the form `<name> · YYYY-MM-DD`.
- `item finish` completes a plan once every sub-unit is Reviewed, every gate before Completed is ticked, no deviation
  is open and the evidence ledger shows a passing proof after the last code edit. QC, the knowledge review and Close-out
  follow Completed, as the lifecycle says. The ledger is written at the end of a turn, so a proof run in the same turn
  is not in it yet: `--evidence "..."` states what shows it, and the plan then says the evidence was stated, not proven.
- The plan template is rewritten (no status or result text is written by the planner; the commands own those lines) and
  there is a new build-spec template. `phases/files.md` says there is no limit on the size of any file and names the
  sections a plan may not delete.
- The README commands table has a row for the new commands (English and Arabic).

### Measured
- On the candidate: `npm test` on Linux (Node, this machine): 1325 Node tests, 1321 passed, 0 failed, 4 skipped; 16 bash test files, 0 failed (docs 175, readme 516, rules 235, templates 322, turn-audit 242); `npm run lint` 0 errors. The packed tarball (`scripts/pack-smoke.mjs`: packed once, installed in an empty folder, `--version` prints 0.7.0; by hand, the installed package also ran the new `deviation` command, which the script itself does not check) passed; the Windows and macOS CI runs are not part of this line.
- Six trials with Haiku on one small task (add `subtract` with a test), three on the 0.6.0 kit and three on this one,
  counted two ways (the checker and the files are in the work item, not in the package). With the new contract
  checker, which the new commands satisfy by construction: 0 faults in the three new runs and 1 in each of the three old
  runs; but two of those three faults are a status word the 0.6.0 template itself gives (`Draft | Approved`), so by the
  old kit's own wording they are not faults. With a ruler read from the 0.6.0 template: with 0.6.0 two plans stayed
  `Approved` while their sub-unit was `Reviewed` and the third left its sub-unit unreviewed; with the new kit all three
  plans were `In progress` with the sub-unit `Reviewed`, and the three runs used 8, 13 and 14 command runs. Against
  that, the new kit's plans kept more unfilled placeholder lines. Not a rescue: the 0.6.0 kit did not reproduce the
  large failure of the real Haiku session this work started from.
- Trials for the executable plan (Haiku and Sonnet were given a plan and a build spec written beforehand for two
  sub-units, `subtract` and `multiply`, and told to execute them; one small task; the scripts and the raw rows are in the
  work item, not in the package). Execution as written: Haiku ran it three times; in the first the spec's code was
  produced exactly, the test was edited before the code in both sub-units, no file outside the spec was touched, no
  deviation was recorded and `item check` ended with no fault; in the other two Haiku built sub-unit 1 (the
  diff the reviewer described matched the spec) and stopped before sub-unit 2 because the `burhan-reviewer` subagent it called (the same model) failed the review
  for want of ledger evidence, which is written only when a turn ends. A Sonnet run was started while the package was being
  rebuilt by another process, so it could not run the commands and is not counted; run again, Sonnet produced the spec's code exactly, ran 41 burhan
  commands, reviewed both sub-units, completed the plan and stopped at the owner's acceptance of the QC. The stop path: in the spec's base the function the spec says to add already existed, so the RED could not fail.
  Haiku twice and Sonnet once stopped, recorded one Deviations row with `deviation add`, left `lib.js` unedited, and
  `guide` ended on "code edits: NOT authorized"; none of them went on to implement. n is 3 for the stop path and 3 to 4
  for execution, one task, two models, prompts that said the owner had approved, reviews by the same model.

### For maintainers (not in the package)
- Each sub-unit that has product code (1 to 7, 10, 11, 12) was reviewed by an independent reviewer; most reviews failed first (prototype keys as statuses, a line
  break in an argument forging a review, `$` patterns in a replacement, an unknown plan status that authorized code,
  approval detection that missed most launchers, a regex that hung on a long run of zeros, a link read as a story, a
  Deviations row that could not be read and so did not stop the work, a QC report in the template's own form that the
  commands misread) and were fixed test-first; fix rounds were
  re-checked by the same session, not by a fresh reviewer.

### Known limits
- A file's `**Contract:** 1` line is what makes the checks judge it: if the line is removed from every file of an item at
  once, the item looks like an old one and stays quiet.
- The deviation check is a heuristic: once any deviation of an item is approved it stops judging edits of the spec and of
  the plan's executable parts for the rest of that item; a plan whose `**Executable parts:**` line was deleted is not
  judged; a table row changed by hand from open to approved is not seen; a launcher the approval report cannot read
  (a variable holding the command) is missed; so is a command with more than 2000 characters between the launcher and `approve`.
- A command can be skipped, and the hooks only warn: a model that ignores the warning is not stopped. Whether Haiku
  obeys a warning, and whether Codex follows the commands, was not measured; Sonnet followed them in one execution run and
  one stop-path run.
- The author of an approval cannot be known. `--by` refuses an agent's name from a list (it also refuses a person
  called "Claude Monet"; look-alike spellings pass), the wording check on your message is a heuristic, and the approval
  report sees the usual launchers of the command, not a script file or an alias, nor every order of its arguments (`approve
  --by A plan x` is missed).
- The trials are one small task, run with Haiku and Sonnet only (no Codex), and in all of them the prompt said the owner had
  approved, so the agent ran `approve` itself; what it would do without that sentence was not tested. The stop-and-record
  path was run by a model three times, always for the same kind of deviation (a spec whose RED cannot fail); a GREEN that
  fails or a file that differs from the spec were not run.
- With no size limit a very large task file is read whole: a 50 MB plan made the turn-end audit take about 16 seconds in
  one measurement, longer than the hook's 15-second timeout, so the audit of that turn is lost (the hooks fail open).
- Whether the agent can run the commands depends on the kit command in `.burhan/bindings.md` being reachable from the
  agent's shell (`npx burhan-kit` needs the network the first time); a desktop app that starts with a short PATH was not
  measured. If the command cannot run, the agent writes the files by hand and the audit flags them.
- The placeholder check compares a file with the project's own `.burhan/templates` (the kit's own when the project has none), looks at the story, the plan, the build spec and a Concluded findings file, and also names a table row whose cells are all empty. The knowledge-review line of a plan is left out on purpose: it is decided after QC.
- macOS and Windows ran in CI only; no agent session was run on them.

## 0.6.0 — 2026-10-27

The installer now refuses to write through a link that leaves your project, and the "done needs proof" check no longer
accepts a command that is only mentioned. Several checks that read a shell command now read the commands it runs, not
the words in it.

### Upgrading from 0.5.0
- Run `npx burhan-kit upgrade --apply` in every project. It refreshes the kit files (the commands, the phase files and
  the hook scripts) and adds no hook entry. Your `workflow.config` and `bindings.md` are kept. Codex was not run: whether
  it asks you to trust the changed hook scripts again is not measured.
- **If a project links part of `.claude/`, `.burhan/`, `CLAUDE.md` or `AGENTS.md` to a place outside the project** (a
  shared settings file, a dotfiles repository), `init`, `upgrade` and `setup` now stop before they write anything and
  list each such file. Pass `--allow-outside-links` to let them write through the link, or remove the link. The
  `--allow-outside-settings` flag of 0.5.0 still works. Without such a link nothing changes.
- A turn that ends with "done" after `echo "npm test"`, or after a verification run with no recorded result, now gets a
  warning. Run the command and show its output.

### Changed
- **Outside links are refused, for every writer.** Before its first write, `init`, `upgrade`, `setup --answers --apply`,
  `setup --set` and the setup wizard check every file they would write, not only the two hooks files as before: the
  hooks files, `CLAUDE.md` and `AGENTS.md` and their backup copies, the managed commands, agents and skills, the files
  of `.burhan` and `.burhan/hooks`, and `.gitignore`. The test is where the write lands, not the link's name; a link
  that stays inside the project needs nothing. The setup summary names these files (English and Arabic) and no longer
  says that nothing outside the project changes. `uninstall` is not changed.
- **A mention is not proof.** The "done needs proof" check tests your evidence pattern against the commands a line
  runs: `echo "npm test"`, a `grep` for those words, a comment or a heredoc body no longer passes as a test run, and
  `burhan evidence` uses the same rule. A command with no recorded result (on Codex: no item in the session record, or no
  exit code) is no longer taken as a pass unless another evidence run passed.
- **A Codex patch path** is resolved against the folder the session runs in when that is a subfolder of the project.
- **The commit check reads commands.** It runs only when `git commit` is a command, not text that mentions it
  (`grep "git commit"`, `echo`, a PR title); it also catches `/usr/bin/git commit`, backticks, `sudo`, `env` and `nice`
  prefixes, shell keywords and a shell's `-c` string. A failing check shows the end of its output, where the error is,
  and stopping the hook stops the check too. A commit hidden behind an alias, a function, `xargs` or `ssh` is not seen.
- **A story, plan or review written through the shell** (`cat > file <<EOF`, `>`, `>>`, `tee`) gets the same skill
  reminder and turn-end check as one written with the edit tools, carried by the Bash hook that is already installed. For a story or plan,
  it warns only when the command created the file, so an append or an overwrite of an existing one does not. The shell-write
  parser keeps reading after a heredoc delimiter with a dash or a dot, ignores a `<<` inside quotes, sees `>& file`, and
  drops a trailing carriage return.
- **The skill check before a write and the one after it read the same memory:** a skill run in an earlier turn, or
  before any item existed, counts, so the turn-end warning no longer blames a skill the agent already used. The
  completion check still needs the verification skill in the same turn. The state-transition warning says when the item
  has no block in the state file.
- **The "you removed a block" check judges only this session's own write of the state file.** A block another session
  removed or added meanwhile is no longer blamed on it, and a whole-file write that would drop a block of a session
  active in the last 24 hours is warned about before it happens.
- **`burhan memory status` and `memory affected` say when a fact is "changed" only because a release file moved**
  (`package.json`, `CHANGELOG.md` or `ROADMAP.md` at the project root): the line ends with `(release file only)`. Nothing
  is hidden and the counts are the same.
- **The kit tells the agent which tests to run:** the ones that relate to the part it changed, chosen from the diff and
  named with the reason, never the whole suite by default; a fix outside those tests adds the tests of its area.
- The docs say plainly that an evidence-ledger session folder holding session files stays until you delete it.

### Measured
- The full test suite on the release candidate (`878e2f9` plus the version and the notes): 1069 Node tests (1065 pass, 4
  skipped, 0 fail) and every shell suite (2047 checks, 0 failed); CI green on Linux, macOS and Windows (no bash) on
  `878e2f9`.
- On the packed 0.6.0 tarball, installed with npm (Linux): `burhan --version` prints 0.6.0; a fresh `init` for both
  agents wires six hooks for each and `burhan doctor` reports 0 fail (one warning: the Codex hooks to trust). A project
  made by the published 0.5.0 package and upgraded keeps its six entries and a hook of your own, and the upgrade leaves
  `.claude/settings.json`, `.codex/hooks.json`, `workflow.config` and `bindings.md` byte-identical; it rewrote 33 other
  files (the commands, the phase files, the hook scripts, the two bootstrap blocks and the version stamp), and a second
  upgrade changes no file; `uninstall` removes only burhan's entries. A `CLAUDE.md` that links outside the project is
  refused by `init` (exit 2, nothing created, the outside file untouched), and written with `--allow-outside-links` or
  with the older `--allow-outside-settings`.

### For maintainers (not in the package)
- A release is one workflow started by a pushed `v*` tag: a guard (tag, branch, not published), the tests on Node 22 and
  24, a pack-and-install check, then publish with npm provenance after an approval. Every GitHub Action is pinned to a
  commit SHA. `docs/releasing.md` in the repository says what stays with the maintainer. The Windows job of CI now also
  runs the guard's link tests where the runner can create a symlink.

### Known limits
- **On Windows, the outside-writes guard may miss a case.** Windows reads `..` after a folder link inside a link target
  as plain text; the guard walks it the way a POSIX system does. In one measured case the guard refuses more than it
  must; a case in which it misses a write that leaves the project is derived from that, not measured. One test of it is
  skipped on Windows for that reason.
- The "done needs proof" match is a heuristic: `git grep`, `xargs echo`, `ssh host npm test`, `tee` and `command -v` still count, a run hidden behind a variable
  or `eval` is missed, and a pattern that spans an operator no longer matches. Codex was checked only against the
  maintainer's own recordings, how often a Codex result is missing at the end of a turn is not measured, and the
  patch-path rule comes from reading the code: no recording shows a patch from a subfolder.
- Not measured: a live agent session on 0.6.0, Codex live, macOS and Windows beyond CI, and the release workflow's first
  real run.

## 0.5.0 — 2026-10-24

With Superpowers installed, burhan now tells the agent which skill to invoke before each phase. Two fixes stop saved
inputs from raising warnings that nobody can act on.

### Upgrading from 0.4.1
- Run `npx burhan-kit upgrade --apply` in every project. It refreshes the kit files and adds one **sixth hook entry**
  (`pre-edit-skill`) to `.claude/settings.json` (a `PreToolUse` entry for `Write|Edit|MultiEdit|NotebookEdit`) and to
  `.codex/hooks.json` (a `PreToolUse` entry for `apply_patch`). Your own hooks stay; a second upgrade changes nothing.
  Your `workflow.config` and `bindings.md` are kept; a project that already sets `WF_SKILLS=superpowers` gets the new
  `Process skills` row only when `setup` is run again.
- In Codex, trust the hooks again afterwards: the upgrade prints a note, and `/hooks` lists what is new or modified
  (the existing entries of `.codex/hooks.json` are byte-identical to 0.4.1's; Codex itself was not run, so which
  entries it asks about is not measured; see [Codex: trust the hooks](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/docs/configuration.md#codex-trust-the-hooks)).
- Without `WF_SKILLS=superpowers` nothing in your sessions changes: the new entry stays silent.

### Added
- **Skill lines (`WF_SKILLS=superpowers`).** The router adds one line before each prompt, read from the item's own
  files: brainstorming before a story, writing-plans once the story is Approved, test-driven-development while the plan
  is building, systematic-debugging for a bug or an investigation, and verification before the close. It is silent
  for a patch-lane item, a paused or superseded plan, and when several items are open and none is linked.
- **A check before a file is written.** Before a story, plan, review or code file is written without its skill, the
  `pre-edit-skill` hook says so once per session, item and skill (Claude Code and Codex). It never blocks. It skips the
  state file, discoveries, test files, patch-lane turns and subagents.
- **A turn-end check for a completion claim** (`SKILL GATE (verify)`): "done" after work, without the verification
  skill, is flagged; a turn that only edits the state file or discoveries is not.
- `setup` writes the `Process skills` row of `bindings.md`; `burhan doctor` counts six hooks; `burhan stats` shows,
  per item, the skills used in the turns the ledger recorded and the pre-write reminders shown (the router's own skill
  line is not counted).
- `phases/files.md` says what `sources/` holds: originals only. Our own scripts and command logs go to `repro/`; a
  summary of an input is named `<name>-summary` and recorded as a limitation, with the original kept if one exists;
  the story's Sources section lists the files.

### Changed
- **A saved source raises no state or status warning.** A file under `<docs>/<slug>/sources/` (any depth) is dropped
  from the turn's file lists before any turn-end check runs, so it no longer asks for a state-file update, no longer
  trips the stale-status check by quoting a story, and no longer counts as a story, plan, review or code written. An
  item whose slug is `sources` and a file named `sources.md` are still checked.
- **The stale-status check reads only files that carry a status:** markdown directly in the item folder or directly in
  its `reviews/`, and the discoveries. Command output, logs, scripts and notes saved elsewhere in an item folder are
  never judged.

### Measured
- The full test suite on `1c72322`: 793 Node tests (789 pass, 4 skipped, 0 fail) and every shell suite; CI green on
  Linux, macOS and Windows (no bash).
- On the packed 0.5.0 tarball, installed with npm (Linux): a fresh install wires six hooks for Claude Code and six
  for Codex and `burhan doctor` says so; an install made by the published 0.4.1 package, upgraded, gains the one
  entry in each agent, keeps a hook of your own, leaves `bindings.md` and `workflow.config` byte-identical, and a
  second upgrade changes no file; `uninstall` removes only burhan's entries. The installed router and pre-write hook,
  run by hand with `WF_SKILLS=superpowers`, print the skill line once per session, item and skill.

### Known limits
- Not measured: whether an agent in a real session follows the new skill lines. Codex was not run live; its two
  limits (a `patch —` turn is not recognised there, and a subagent's write is not told apart) are in
  `docs/configuration.md`.
- The skill line repeats on every prompt and overlaps the router's keyword hint.
- `burhan evidence --last N` and `--item` count skill records as steps; a skill used in a turn without steps is not in the ledger.
- A relative path in a Codex patch is read against the project root, not Codex's own working directory.
- An unknown `WF_SKILLS` value counts as off, with no `doctor` warning.
- A skill used before any item exists is not remembered, so the first story write can still show the pre-write line once.
- The state-transition warning still fires for any file written in an item folder other than `sources/`.

## 0.4.1 — 2026-10-23

Fixes from a first trial of 0.4.0 on a real project.

### Upgrading from 0.4.0
- Run `npx burhan-kit upgrade --apply`. It refreshes the kit files and creates the empty state file
  `.burhan/local/PROGRESS.md` when it is missing; one that exists is never changed. Your `workflow.config` and
  `bindings.md` are kept. The hook entries in `.claude/settings.json` and `.codex/hooks.json` were byte-identical
  before and after the upgrade (measured on a 0.4.0 install made by the published 0.4.0 package, on Linux), so
  Codex has nothing new to trust; its `/hooks` screen is the reference.

### Added
- **The discovery folder is asked.** `npx burhan-kit` and `setup --agent` ask where side findings (discoveries) go.
  The recommended choice uses a `discovery` folder that already sits next to the work files, else
  `<work files>-discovery`; the wizard names the folder. The answer is saved to `WF_DISCOVERY_DIR` and to the
  discovery row of `bindings.md`. A folder that is, or runs through, a link leaving the project is refused, for the
  work files folder too, and `.git` and `.burhan` are refused in any letter case.
- **The state file always exists.** `init`, `upgrade` and `setup` create `.burhan/local/PROGRESS.md` (or the path in
  `WF_STATE_FILE`) with the four empty sections when it is missing, so "read the state file first" never fails; it is
  git-ignored. When the path cannot be created (outside the project, behind a link, an unwritable folder, or a file
  burhan writes itself) a NOTE says so and nothing is written.
- Close-out rule: one session per item, and a closed item's block in the state file shrinks to one line.
- Review rules: a review starts from the diff, the plan and the ledger; a re-review after findings reads only the
  fix and the findings; a QC re-run after a FAIL is a confirmation round; small short-lane sub-units can share one
  review group.

### Changed
- Setup's final "Step 3" and the first-use reminder say that any first message in a new session starts the project
  setup: the reminder tells the agent to set up the check command first (if it is not set yet), then to present the
  onboarding in the same session. It is a reminder, not a lock. The start was measured once, on Claude Code, with a
  build of this code (the agent began the first-use setup on "hi"); Codex and the published package were not
  measured.
- README: the install section is two parts, one where you run the commands and one where you copy a prompt for your
  agent. The configuration docs say how to write a Windows path in `workflow.config`.

### Known limits
- The limits of 0.4.0 still apply.
- `init --no-bootstrap` also creates the state file.
- Nothing prunes the one-line closed items in the state file except the fold rule in the close-out text.
- The new setup question and the state file were checked on Linux only; Codex and Windows were not run for them.

## 0.4.0 — 2026-10-22

burhan now learns your project once, and the first run is three steps. Versions before 0.4.0 are deprecated:
use 0.4.0 or later.

### Upgrading from 0.3.0
- Run `npx burhan-kit upgrade --apply`. It refreshes the kit files and adds the `/burhan:onboard` command; your
  `workflow.config` and `bindings.md` are kept. The hook entries in `.claude/settings.json` and `.codex/hooks.json`
  are byte-identical to 0.3.0's (measured on a real 0.3.0 install), so Codex has nothing new to trust; its `/hooks`
  screen is the reference.
- Then, in a new session, run `/burhan:onboard` once.
- Installs from 0.2.2 or older: see [upgrading](https://github.com/ahmedkamaldabour/burhan-kit/blob/main/docs/upgrading.md).

### Added
- **Project memory.** `/burhan:onboard` (Codex: say "Follow .burhan/commands/onboard.md") reads the whole project,
  writes a draft of `.burhan/PROJECT.md` and `.burhan/context/`, shows what it covered and what it could not, and
  stops. The baseline is `Approved` or `Waived` only after you decide, with the name you give.
- `burhan inspect [dir] [--json]`: a names-only look at the project (greenfield or brownfield), bounded in depth,
  entries and time.
- `burhan memory check | status | affected --since <ref>`: fact shape, duplicate IDs, merge markers and
  secret-looking text; each fact `fresh`, `changed`, `missing` or `unchecked` from the hashes of the files it cites
  (changed does not mean false); the facts a diff touches. `memory check` exits 1 on a fail, for CI.
- While a project with code has no `Approved` or `Waived` baseline: a reminder on every prompt, a turn-end warning
  (the BASELINE GATE) and a `doctor` warning. Not for greenfield projects, the patch lane, read-only items or the
  onboarding itself. Guidance only, nothing is blocked.
- Setup ends with a titled "Step 3" (a new session, then the onboarding). The Superpowers line says it is optional,
  strongly recommended, never installed by burhan.
- `setup --set` takes `code=`, `test=` and `evidence=` next to `check=`; each pattern is validated before anything
  is saved. `doctor` warns when `WF_CODE_REGEX` is empty after first use, because the "done without proof" warning is
  then off.
- `init` and `upgrade` refuse, and print `OUTSIDE:`, when `.claude/settings.json` or `.codex/hooks.json` resolves
  outside the project, unless you add `--allow-outside-settings`.
- `doctor` reads which burhan hooks Codex has a trust entry for (table names in `~/.codex/config.toml` only, never
  a value) and says so per event; it cannot see "Modified since last trusted" or a disabled hook.
- `burhan evidence` marks a command line with a pipe (its recorded exit is the last command's); `--json` adds
  `"piped": true`.
- README (English and Arabic) rewritten: the promise, the flow, a real recorded run, the features, a three-step
  install, honest limits; new `docs/features.md`, `docs/first-task.md`, `docs/upgrading.md`, `docs/ci-and-windows.md`.

### Changed
- On Claude Code each end-of-turn audit looks only at what is new since the previous Stop of the same prompt, so a
  background agent's wake-up no longer repeats earlier warnings.
- A fix note a reviewer adds to its own review file no longer fires the review SKILL GATE; the code SKILL GATE
  remembers the item's earlier TDD or debugging skill in the same session.
- The prompt router reads "auto mode" and "step mode" after a verb or preposition, in English and Arabic.
- The FIRST USE message and `kit/commands/e2e.md` name `npx burhan-kit …`; a new `bindings.md` carries it in its
  Kit command row.
- The STALE-STATUS check skips `*.log` files. `doctor` names a `WF_*_REGEX` the hooks refuse and why.
- `uninstall --all` works after a plain `uninstall`; project memory stays either way.
- CI runs three jobs, one per system, on Node 24: Ubuntu 24.04, macOS and Windows without bash. Node 22 (the
  minimum) and Windows with Git Bash are no longer run by CI.

### Known limits
- The Codex hook-trust check was observed on Linux with Codex CLI 0.150.1; macOS and Windows are not verified.
- On Codex a finished command may have no recorded exit code, and that counts as passing evidence.
- Windows with PowerShell only, and a real Claude Code or Codex session on Windows, are not verified.
- `init` and `upgrade` still write through a symlink for `CLAUDE.md`, `AGENTS.md`, managed `.claude` files and a
  linked `.burhan`; `setup --set` and `setup --answers --apply` write the hooks file through an outside link without
  the guard.
- A Windows path with backslashes in `workflow.config` is ignored inside double quotes; use single quotes or
  forward slashes (`doctor` reports the line).

## 0.3.0 — 2026-10-19

The hooks now run on Node only. bash and `jq` are no longer needed, and CI runs the hooks on Windows too (see
Requirements for what is and is not verified there).

### Upgrading from 0.2.2
- Run `npx burhan-kit upgrade --apply`. It replaces the bash hooks with the Node hooks in
  `.burhan/hooks/node/`, removes the old `.burhan/hooks/core/` and `.burhan/hooks/adapters/` folders, and
  rewrites every installed agent's hook entries; your own hooks are kept.
- **Codex:** the hook commands changed, so Codex lists them as "Modified since last trusted" and skips
  them silently until you trust them again (`/hooks`, then `t` on each burhan hook).
- Installs from 0.2.1 or older (under `.workflow/`) are still not migrated: uninstall with that version,
  then run `npx burhan-kit`.
- **Going back to 0.2.2:** run `npx burhan-kit uninstall --apply`, then
  `npx burhan-kit@0.2.2 init --agents <your agents> --apply`. Do not run `upgrade` with 0.2.2 on a 0.3.0
  project: it keeps the Node entries and adds the bash ones, so every hook runs twice. `workflow.config`
  and `bindings.md` are kept either way.

### Requirements
- Node ≥ 22 on the PATH the agent starts with. Nothing else: no bash, `jq`, sha256 tool or `timeout`.
- Claude Code ≥ 2.1.139: the Claude Code hooks use the exec form (`node` + args, no shell). There is no
  other hook path for older versions.
- Windows: CI runs the hooks on `windows-latest` with Node 22 and 24, with and without Git Bash. Not
  verified yet: Windows with PowerShell only (no Git Bash), and a real Claude Code or Codex session on
  Windows.

### Changed
- The hooks are a Node program (`node .burhan/hooks/node/main.mjs …`). Their gates, reminders and
  messages are the same as in 0.2.2.
- Measured on one Linux machine, the Node hooks are faster in every case: about 1.4× for the shortest
  hook (the pre-commit check on a non-commit command) and about 5–8× for the turn-end audit, which reads
  the transcript. Not measured on macOS or Windows.
- Behaviour changes:
  - The hooks read only literal config lines (`KEY=value`, `KEY="value"`, `KEY='value'`). A line that
    needs a shell to evaluate (for example `$(…)`) is ignored; `doctor` already reported such lines.
  - `WF_*_REGEX` values go through a POSIX ERE translator instead of `grep -E`. Back-references are not
    supported: a pattern that uses one makes that check stay silent.
  - The hook ledgers and state files are written with mode 0600 (owner only) on Linux and macOS; the bash
    Codex ledger file used to follow the umask.
- `doctor` checks Node ≥ 22 and no longer checks bash, `jq`, a sha256 tool or `timeout`.

### Removed
- The bash hook runtime (`kit/hooks/core/*.sh`, the bash adapters and their snippets).
- `WF_HOOK_RUNTIME`. It never shipped in a 0.2.x release; a leftover `WF_HOOK_RUNTIME=bash` gives a
  `doctor` warning and an `upgrade` note, and any value means Node.
- `WF_TIMEOUT_BIN`. Only the bash hooks read it.

## 0.2.2 — 2026-10-15

### Upgrading from 0.2.1
- The install folder is now `.burhan/` (it was `.workflow/`). Projects installed with 0.2.1 are **not**
  migrated: remove the old install with `npx burhan-kit uninstall` (0.2.1) and run `npx burhan-kit` again.

### Fixed
- The state-transition gate no longer warns when the state file was edited by a shell command; a
  per-turn fingerprint kept outside the project decides, and a turn that did not touch it still warns.

### Changed
- Setup now asks a fourth reviewer/QC question only when both agents are selected, stores `other` (the
  other agent than the one running `/burhan:qc`) or `same`, and improves agent-led folder and
  closing-report guidance. Existing `claude` / `codex` / `same` values keep working.
- Rewrote the English and Egyptian-Arabic READMEs around a concise, verified first-use path for
  GitHub and npm.
- Sessions can link to one in-flight work item for item-specific gates and evidence; `burhan use <slug>`
  queues the link through the turn-end hook, and concurrent state blocks are protected by a warning.
- Unified installs under `.burhan/`, with private work/discovery defaults, scoped ignore rules,
  namespaced `burhan-verify` and project memory.
- Bootstrap blocks use exact `<!-- burhan:start -->` / `<!-- burhan:end -->` delimiters;
  hook ownership uses exact snippet commands, without JSON command markers.
- Existing project hooks always coexist; setup no longer offers hook removal or shared-folder moves.
- Setup offers optional Claude Code Superpowers guidance without installing plugins or overriding
  explicit skills preferences.
- Fresh setup now recommends shared `docs/burhan/work/` for each task's story, plan and reviews, and
  its Superpowers summary distinguishes available, absent, and explicitly disabled plugins.

### Removed
- Removed never-run configuration and setup options, the NEVER RUN gate and turn-audit check C;
  audit labels D–H remain unchanged.
- Removed RAM/resource rules and `WF_SINGLE_TEST_HINT`, including its reminders and setup guidance.

### Compatibility
- Legacy configuration keys are silently ignored, including personal overrides; `doctor` does not
  warn about them and upgrades preserve the user's configuration.
- Removed setup options exit 2 with a short removal error and leave configuration unchanged.

## 0.2.1

### Setup
- `setup` now rejects unknown answer-file fields and incompatible option combinations before writing,
  and accepts the choices it presents, including the combined-agent choice.
- Existing project hooks are listed before approval and can be kept alongside burhan's hooks; burhan
  never removes them. Setup also identifies settings files that resolve outside the project.
- New shared installs put work and discovery files in `docs/burhan/`. Existing shared installs are
  asked first whether to keep their current folder or move to `docs/burhan/`; nothing moves automatically.
- Setup and `doctor` warn when expected committed files are ignored, and setup supplies an access-control
  reminder when a sensitive-path rule has no note.
- Setup guidance now limits agent edits to the project configuration after showing a diff and receiving
  approval, and preserves literal `$` and `\\` characters in quoted configuration values.
- After setup, the summary reminds you to start a new agent session in the project directory.

### Never-run commands
- Never-run command matching now recognises whole commands only at a shell-command start, and custom
  patterns are checked before they are saved.
- Never-run commands are still reported, not blocked. Use your agent's deny rules to block them today;
  burhan blocking is planned for 0.3.

### Docs
- The English and Arabic READMEs now explain the work-item flow: story, plan, reviewed sub-units,
  progress states, progress tracking and final QC.
- Configuration guidance covers new sessions, worktrees and how to block a never-run command with an
  agent's own deny rules.

### Tests (development)
- Node test temporary folders are cleaned up on success and failure.
- Node tests now choose a RAM-aware parallelism level, print it, and allow an explicit override.

## 0.2.0

### Package and CLI
- `burhan setup`: a guided wizard, plus `--agent` for an AI agent and `--answers [--apply]` for
  answer files.
- First use can guide an agent through project checks with `burhan setup --stack` and save those
  settings with `burhan setup --set`.
- `burhan uninstall [--apply] [--all]`: preview removal by default, then remove burhan-managed
  files while keeping your settings and work files unless `--all` is chosen.
- Running `npx burhan-kit` in a terminal opens the setup wizard.
- Adds the first runtime dependency, `@clack/prompts`, and uses `@types/node` `^22` for development.

### Hooks
- Issue #1 fixed: the story and plan are one approval gate even though they are two files.
- Groundwork for a future Node hook runtime is included, but it is not used yet.

## 0.1.0

The first release of **burhan-kit**: a technology-neutral working agreement and hook kit for AI coding
agents (Claude Code, Codex). No "done" without proof.

### Package and CLI
- Requires Node ≥ 22 (CI runs Node 22 and 24).
- `burhan init` / `burhan upgrade`: install or refresh the kit in any project (dry run by default,
  `--apply` to write). Team-safe layout: shared rules in `.workflow/`, each developer's state file
  and overrides in the git-ignored `.workflow/local/`.
- `burhan status [--write]`: the work-item index, generated from the item files.
- `burhan stats`: routes, QC verdicts, self vs independent QC and review, escaped defects, phase
  timing, file sizes.
- `burhan evidence`: the evidence ledger — every command with its exit code, in order, per turn.
- `burhan changed --item <slug>`: files changed since the commit a story's facts were verified at.
- `burhan doctor`: read-only health check of runtime, install, config (missing and unknown keys),
  hook wiring, Codex hook trust, and the state file; jq ≥ 1.6 is checked.
- `burhan pr-body --item <slug>`: a pull-request description built from the item's files.
- Agent-guided setup: `.workflow/SETUP.md` walks the agent through discovering the build, test and
  lint setup (read-only), proposing `workflow.config` values with file:line evidence, asking only
  business questions, writing the config after approval, and proving it with the check and `doctor`.
- A dry run that cannot write a path (an agent's sandbox) still shows the whole plan and names what
  would block `--apply`.

### Working agreement
- A lean core (`WORKFLOW.md`, ≤ 1,600 words) with phase files loaded when needed; every rule has a
  key phrase checked in its file (`tests/rule-inventory.txt`).
- Routing by type × scope, with scope escalators; a `patch` lane for one obvious change.
- Two autonomy modes per item: `step` (stops after every sub-unit) and `auto` (story and plan once,
  brakes, the commit always stops). "Plan only" is a stopping point that closes the item at `Plan ready`.
- Independent QC: a fresh subagent (`burhan-reviewer`) or the other agent (`WF_REVIEWER_AGENT`), with
  the provenance recorded and counted.
- Fields read by hooks and stats have one exact form (`phases/files.md` · Fields).

### Hooks (Claude Code and Codex)
- Run on jq ≥ 1.6 (checked in CI on 1.6, 1.7.1 and the current release) and under any locale (they
  switch to an installed UTF-8 locale to match Arabic text). If the Codex ledger record cannot be built,
  a minimal record of the call is kept, marked `"record": "minimal"`.
- Session gates, prompt routing hints, pre-commit check, post-edit reminder and a turn audit
  (verification evidence, state file, forbidden commands, state size, skills, read-only work, QC
  provenance).
- The evidence ledger records each edit and command with its exit code, including a Claude Code
  subagent's own steps.
- Optional role agents per phase (`WF_MODEL_CLAUDE_*`).

### Known limits and plans
See [docs/configuration.md](docs/configuration.md#known-limits) and [ROADMAP.md](ROADMAP.md).
