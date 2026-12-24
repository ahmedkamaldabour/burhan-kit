# burhan — configuration and reference

[README](../README.md) · [العربية](../README.ar.md)

## What `init --apply` writes

```
.burhan/  WORKFLOW.md SETUP.md VERSION phases/ templates/ commands/ hooks/   kit-owned, refreshed on upgrade
            bindings.md workflow.config                        team-owned: created once, committed
            .gitignore  ("/local/", "/work/", "/discovery/", "/kit/")
            kit/        node_modules/ package.json              private copy of the kit, only when the project has no package.json; git-ignored
            local/      PROGRESS.md workflow.config            per developer, git-ignored
            work/ discovery/                                  private work and discoveries, when created
            PROJECT.md context/                               project memory, only when the memory workflow creates it
.claude/settings.json · .claude/commands/burhan/{e2e,qc,onboard}.md · CLAUDE.md block    (claude)
.claude/agents/burhan-reviewer.md · .claude/skills/burhan-verify/SKILL.md (if WF_CHECK_CMD is set)   (claude)
.claude/skills/burhan-{story,plan,build,debug,review,done}/SKILL.md · .burhan/skills/        (claude; the second for every agent)
.claude/agents/burhan-{planner,builder,explorer}.md (if WF_MODEL_CLAUDE_* is set)                (claude)
.codex/hooks.json · AGENTS.md block                                           (codex)
docs/burhan/work/ docs/burhan/discovery/                        optional shared work and discoveries
```

- `.burhan/bindings.md` (WORKFLOW §1) and `.burhan/workflow.config` are created **only if
  absent**, never overwritten by init/upgrade. A new `bindings.md` has its **Kit command** row set to
  `npx burhan-kit`, or to `node .burhan/kit/node_modules/burhan-kit/dist/cli.js` when the kit is the private copy (the agent runs the kit with it); `setup` fills that row, and the two work-file rows, in an
  existing file only while they are still the template's placeholders — a value you wrote is never replaced. Only the listed kit-owned files are refreshed on
  upgrade — to customise a template, copy it elsewhere. Memory, work and unknown files are not kit-owned.
- The installer appends missing `/local/`, `/work/`, `/discovery/` and `/kit/` rules to `.burhan/.gitignore`
  without changing existing text. Kit, team config and memory remain trackable.
- When the project's root `.gitignore` makes git ignore files burhan installs (the owner's case: `.claude/*` with only `commands/`, `hooks/` and `settings.json` re-included, so the skills and agents were never committed),
  `init --apply`, `setup` and `upgrade --apply` add the exact lines that keep them to one block between `# burhan:start` and `# burhan:end` at the end of that file; the dry run shows the block, the rest of your file is
  never changed or reordered (a CRLF file keeps its line ends), a second run adds nothing, and `uninstall --apply` removes the block. burhan never creates a root `.gitignore`, and writes nothing outside a git work tree or when
  nothing is ignored. The block is worked out from the `.gitignore` files the project commits (the root one and those in folders), with the block itself taken out. A rule that lives on one machine
  (`.git/info/exclude`, the global excludes file, a `core.excludesFile` in `.git/config`) never reaches it: `doctor` and the output of `init`, `setup` and `upgrade` name such a rule with its file, line and pattern, and only you change it.
  The block only un-hides inside `.burhan/`, so `PROJECT.md` and `context/` stay committable; in a folder burhan does not own (`.claude/skills/`, for example) it hides the rest of the folder again, as your rule did.
  `upgrade --apply` rewrites a block that is not the one these files call for (one that 0.10.0 wrote from a rule of one machine, for example), and removes it when none is needed.
  A rule of yours after the block, or a `.gitignore` in a folder below, that ignores the files again is yours to change: `doctor` reports it.
  Private defaults are `.burhan/work/` and `.burhan/discovery/`; shared paths are
  `docs/burhan/work/` and `docs/burhan/discovery/`. Custom paths need no burhan namespace.
- Agent hook config is merged: your existing settings and hooks stay active; only exact command
  matches from shipped/installed burhan snippets are replaced. Merely mentioning an adapter path
  does not make a command owned. Hook JSON has no ownership comments in command strings. The pre-commit hook's
  timeout is `WF_CHECK_TIMEOUT + 10` (run `burhan upgrade` after changing it).
- A versioned, hashed **bootstrap block** in `CLAUDE.md` / `AGENTS.md` points the agent at
  `.burhan/WORKFLOW.md`, between exact `<!-- burhan:start -->` and `<!-- burhan:end -->` lines;
  version/hash metadata stays inside the pair. Text outside the block is never touched (CRLF files and symlinks
  included). If you edited text *inside* the block, the file is backed up to `<file>.burhan-backup`
  before the block is refreshed. A file with a broken marker pair is refused, not repaired.
  `--no-bootstrap` skips it.
- Any file the install writes may be a symlink — the hooks files (`.claude/settings.json`, `.codex/hooks.json`),
  `CLAUDE.md` / `AGENTS.md`, the Claude commands and managed files, `.burhan/` and the folders in it, `.gitignore`.
  The rule looks at where the write **lands**: a link whose real file stays inside the project is written as before
  (so `CLAUDE.md` ↔ `AGENTS.md` inside the project needs nothing). If the write would land **outside** the project (a
  link to the file, to a folder above it, or a dangling link), the dry run prints `OUTSIDE: <file> → <real path>` and
  exits 1, and `--apply` refuses with an error that names the first such file and changes nothing unless you pass
  `--allow-outside-links` (`--allow-outside-settings` still works, as an alias).
  `setup` (the wizard, `--answers --apply` and `--set`) refuses the same way, before it writes its first file, and takes
  the same flag; its summary names every such file and no longer says that nothing outside the project changes. The rule
  covers every file and folder the install writes; `uninstall` is not changed by it.
- Claude commands go to `.claude/commands/burhan/` (`/burhan:e2e`, `/burhan:qc`, `/burhan:onboard`). A command file you
  wrote yourself is never overwritten. Codex reads them from `.burhan/commands/` via `AGENTS.md`.
- **Safety:** everything is validated before the first write — any problem (invalid agent config,
  broken markers, unwritable file) exits non-zero and writes nothing. A dry run that meets an
  unwritable path (an agent's sandbox — Codex protects `.codex/`) still prints the whole plan, marks
  the path `BLOCKED`, and exits 1. Files are rewritten in place, so symlinks and file modes survive.

## Commands

Every command except `init` works on the project that holds the folder it runs in (or the `[dir]` it is given): it walks up, as git does, to the nearest folder with `.burhan/WORKFLOW.md`, and prints `project: <path>` on stderr when that is not the folder itself. A `.burhan/` folder without `WORKFLOW.md` is not a project. With no install there or above, the command uses the folder as given. A `[dir]` that does not exist, or a file, is not walked up from: the command refuses it as before. `setup` walks up too, so a nested install inside an installed project is made with `init <dir>`, never with `setup`. `--docs` is read from the project folder, and `verify` runs its command there.

In this table and in the rest of the docs, `burhan` means the project's kit command: the one named in `.burhan/bindings.md`. `npx burhan-kit` runs the copy installed in the project (`npm i -D burhan-kit`), `node .burhan/kit/node_modules/burhan-kit/dist/cli.js` runs the private copy in `.burhan/kit/` (a project with no `package.json`), and a plain `burhan` works only where it is on the PATH. With none of them, `npx` downloads the package, which needs the network and may be blocked in a sandbox. `init --apply` and `setup` install the kit once, before they write any file (`npm i -D burhan-kit@<version>`, or the package manager the lockfile names; `npm i --prefix .burhan/kit burhan-kit@<version>` when there is no `package.json`), and stop with the command, its exit code and the end of its output when that fails; `upgrade` never changes `package.json` and only updates a private copy that is older than this CLI (a newer one is left as it is); `doctor` prints the command when no kit command is found. A burhan found in an `_npx` folder of the PATH is npx's own temporary copy, so it does not count as an install. The requirements (Node, Claude Code, Codex) are in the README's Quick start.

Every command answers `--help` (and `-h`) with its own lines of the usage, and a command with subcommands answers `<command> <sub> --help` with the lines of that one: it prints, and writes nothing. What follows a `--` on a `verify` line is the proof command's own.

| Command | What it does |
|---|---|
| `burhan init --agents claude,codex [--apply]` | Install the kit (dry run without `--apply`) |
| `burhan setup [dir] [--lang en\|ar]` | Guided setup in a terminal (also bare `npx burhan-kit` in a terminal); shows a summary and writes nothing until you confirm |
| `burhan setup [dir] --agent [--lang en\|ar]` | Prints the questions and rules for an AI agent to ask, with the recommended answers |
| `burhan setup [dir] --answers <file> [--apply]` | Shows, or with `--apply` writes, the setup for the answers in a JSON file |
| `burhan setup [dir] --stack` | Prints the first-use instructions for an AI agent  |
| `burhan setup [dir] --set check=<cmd\|none> [code=<re>] [test=<re>] [evidence=<re>] [full=<re>] [sensitive=<p;q>] [--force]` | Sets the check, what counts as code, tests and proof, and the sensitive paths directly. Each pattern is checked before anything runs or is written (a back-reference or an oversized pattern is refused). A key you leave out keeps its saved value, and an empty value does not clear one — edit `.burhan/workflow.config` for that · `sensitive=` takes paths, not patterns: a value that starts with `^`, ends with `$` or contains `.*` is refused · after it writes, setup says how many project files each pattern matches (a zero means the pattern never fires); the counts need a git checkout and are left out without one |
| `burhan uninstall [dir] [--apply] [--all]` | Removes burhan from the project; a dry run without `--apply`. Keeps `workflow.config`, `bindings.md`, `.burhan/local/` and private work/discovery files; `--all` removes them too. Work outside `.burhan/`, project memory and unknown files always stay. Removes the kit files and folders under `.burhan/` whole (`WORKFLOW.md`, `SETUP.md`, `VERSION`, `phases`, `templates`, `commands`, `hooks`: keep your own files outside them), blocks, exact hook commands and marked Claude files; keeps user ignore rules and protection for retained private data. Validates before the first change and never follows a symlink out of the project |
| `burhan upgrade [--apply]` | Refresh kit-owned files; agents default to the installed ones; idempotent. Never rewrites `workflow.config` — `doctor` lists keys a newer version added |
| `burhan doctor` | Read-only: `node` ≥ 22 on PATH (the hooks need nothing else — no bash, `jq`, sha256 tool or `timeout`); a leftover `WF_HOOK_RUNTIME=bash` is a warning (the bash hooks were removed in 0.3.0); Claude Code ≥ 2.1.139 for the exec-form hooks; kit version against the CLI; config lines the hooks cannot read, unknown and missing keys, a `WF_*_REGEX` the hooks refuse (back-reference, too large, invalid); every hook wired per agent; Codex hook trust per event (table names only, from `~/.codex/config.toml`, never written); the state file's size; once first-use setup is done, a warning that `WF_CODE_REGEX is empty` (the "done without proof" warning and the test-first reminder are off); the project-memory warnings (no decided baseline on a project with code, a Draft, `memory check` fails, changed or missing facts — warnings only). `ok` · `warn` · `fail` · `skip`; exit 1 only on a `fail` · it also warns when `WF_CODE_REGEX`, `WF_TEST_REGEX` or `WF_SENSITIVE_REGEX` is set but matches no file of the project (needs a git checkout; an escaped `\^` is named) |
| `burhan footprint [dir]` | Read-only: each text burhan puts in an agent's context in this project, grouped by when it is paid (every request, once per session, per prompt, per edit, at a turn end, on demand): the `CLAUDE.md` block and the files it imports, the session-start text with this project's state, the prompt and edit lines, examples of the turn-end reports, and each skill, phase file, command and agent definition. Each size is measured in bytes; the tokens beside it are an estimate (bytes ÷ 4), not a count from a model. It runs no hook and writes nothing; the session start is shown as for a session with no item linked |
| `burhan inspect [dir] [--json]` | Read-only, bounded look at the tree (names only, no file content, no LLM): brownfield or greenfield, why, the files a newcomer opens first, and what was cut (depth 12, 20,000 entries, 1,000 per folder, 10 s). Symlinks are counted, never followed. A path that is not a folder is exit 2 |
| `burhan memory check [dir]` | Read-only check of the project memory: the Baseline line, fact rows, duplicate IDs, one state per ID, leftover merge markers (fail); secret-looking text (warn, the value never printed). Exit 1 on a fail — usable in CI |
| `burhan memory status [dir]` | Each current fact `fresh`, `changed`, `missing` or `unchecked`, from the hashes in its evidence; no Git needed. A fact changed only through release files (`package.json`, `CHANGELOG.md`, `ROADMAP.md`; root path only) ends with `(release file only)` and is counted apart in the last line; it is a hint, the fact is still `changed` |
| `burhan memory affected [dir] --since <ref>` | The facts whose evidence files changed since `<ref>` (renames list the old path too; untracked files are not included; an extra `of these, …` line before the summary names the facts reached only through release files); needs Git |
| `burhan status [--write]` | The work-item index, derived from the item files (a folder without a story, plan or findings file is not an item; `Legacy` items fold under an "N old items" block); `--write` regenerates `<docs>/README.md` (a hand-written index is never overwritten without `--force`, which keeps a backup) |
| `burhan item list [dir] [--docs <path>]` | One line per work item: its full id, route and state, the rows of `status` in the same order; read-only, no index is written. With no item it says so |
| `burhan item close <slug> --already-satisfied <reason> --by <owner name>` | Closes an item whose story the code already satisfies: the owner's decision (an agent's name is refused), with a written reason kept in `<slug>-already-satisfied.md`; refused for an empty reason, for an item with no story and for a plan that is In progress, Completed, Paused or Superseded. The index state is `Already satisfied` and the item's block in the state file becomes its closed line (commit `uncommitted`); the plan is not touched |
| `burhan stats [--json] [--docs <path>]` | Items (the same folders as `status`) per route, QC PASS / FAIL, QC by the implementing agent vs independently, escaped defects, per-phase timing. Reports written before these fields existed are read heuristically; anything unclear is `unknown` / `unrecorded`, never guessed |
| `burhan evidence [--item <slug>] [--session <id>] [--last N] [--json]` | The evidence ledger: each edit and command with its exit code, in order. With `--item` (text), it also prints the item's `burhan verify` records and the `full run:` line |
| `burhan changed --item <slug>` | Files changed since the story's **Verified at commit** (committed, uncommitted and new); it compares files only and cannot tell whether a fact was right when it was written |
| `burhan pr-body --item <slug>` | A pull-request description from the item's files: title, route, acceptance criteria with verified outcomes, review and QC (who performed, who accepted), verification, limitations. Missing parts are said to be missing |
| `burhan verify <slug> [--docs <path>] -- <command> [args]` | Runs a proof command in the project without a shell and writes its whole output (stdout and stderr) to `.burhan/local/verify/<slug>.log`, which git ignores and the code state leaves out (the file is emptied at each run; a log path that leads outside the project through a link is refused before the command runs). It prints the number of output lines and the last 20 of them after a pass (a shown line over 500 characters is cut; the log keeps it whole), and the whole output, every line uncut, after a failure or a command that could not start, then appends one line to `<slug>-verify.jsonl` in the item's folder: the command line (an argument that holds whitespace in double quotes), the exit code, the time and the code state it ran on (a hash of the bytes of every file git lists, tracked plus untracked and not ignored, except the docs location, the state file and `.burhan/local/`). On Windows a `.cmd` or `.bat` file runs through `cmd.exe`, and an argument holding `&`, `\|`, `<`, `>`, `^`, `%`, `"`, `(`, `)`, `!` or a line break is refused. Exit 0 on a pass, 1 on a failure or a command that could not start (both recorded), 2 on a refusal; an item that is before build (its story has no plan yet, or its plan is Draft or Approved) is refused with the stage named and nothing recorded, so run it once the first sub-unit is In progress. `item finish` counts the latest record of a proof command (`WF_EVIDENCE_REGEX`) on the current code state: a pass proves, a failure stops the finish; with no hook ledger and no such record it asks for one or for `--evidence` (stated, not proven). A record shows that a command ran and how it ended, not that it tests the right thing; it is not signed, and the command runs with your rights (not a sandbox). Outside a git checkout there is no code state, and a passing record is only stated |

## `workflow.config`

`.burhan/workflow.config` holds literal `KEY=value` lines (`KEY=word`, `KEY='text'`, or `KEY="text"`
without `$` `` ` `` `\`). Inside single quotes, $, backticks and \ are literal; a single-quoted value cannot contain a single quote. `init`/`upgrade` and `doctor` report any other line. On Windows, a path with backslashes goes in single quotes, for example `WF_EVIDENCE_DIR='C:\Users\me\ev'`; in double quotes the line is refused and ignored (`doctor` names it). Forward slashes (`C:/Users/me/ev`) are also accepted by the hooks; CI runs only the single-quote form on Windows. Regexes are POSIX
extended (`grep -E`). Every check whose key is empty stays silent. A pattern the hooks refuse (a
back-reference, or one too large) also leaves its check silent; `doctor` names it. `.burhan/local/workflow.config`
holds personal overrides, read after the team file, key by key.

| Key | Purpose |
|---|---|
| `WF_DOCS_DIR`, `WF_DISCOVERY_DIR`, `WF_STATE_FILE`, `WF_STATE_BUDGET` | where work items, discoveries and the live state file live; setup asks for the discovery folder (recommending a `discovery` folder already next to the work files) and creates the state file empty when it is missing, never overwriting one |
| `WF_CHECK_CMD`, `WF_CHECK_TIMEOUT` | the fast, non-mutating check run before every commit |
| `WF_CODE_REGEX`, `WF_TEST_REGEX` | which paths are code / tests; with `WF_CODE_REGEX` empty the "done without proof" warning stays off |
| `WF_EVIDENCE_REGEX` | which commands count as verification evidence; it is matched against each command the line runs, not against words that only appear in it (quoted text is masked, so `echo "npm test"` does not count), and a run with no recorded result is not a pass. Empty: `item finish` takes any command a `burhan verify` record names, and the plan then says the proof was stated, not proven |
| `WF_FULL_TEST_REGEX` | the command that runs the whole test suite: a regular expression tested on each command a line runs; `burhan guide` and `burhan evidence --item` use it to say whether a passing full run exists after the last code edit (`WF_CODE_REGEX` or `WF_TEST_REGEX`). A piped run never counts, and a run started in the background never counts (its result is not in the ledger). With an item, a passing `burhan verify` run of a command this pattern matches, on the current code state, counts too (see Evidence ledger). Empty: they say they cannot tell |
| `WF_SENSITIVE_REGEX`, `WF_SENSITIVE_NOTE` | access-control paths and the reminder after editing one |
| `WF_STACK_SETUP` | `pending` = the agent sets up the project checks on first use (`setup --stack`); empty or `done` = nothing to do |
| `WF_ITEM_CONTRACT` | `on` to check the item files the agent writes against the written contract and to warn when code is edited before the plan is approved; `off` (also when the key is absent) leaves existing projects unchanged |
| `WF_MODE_DEFAULT`, `WF_MODE_<TYPE>_<SCOPE>` | the mode when an item does not set one: `step` when the key is absent, `auto` for a new project from the setup (its recommended and default answer), or the choice already made; any other value = `step`, `autopilot` too (it exists only inside a run the owner starts with `burhan autopilot start`); the setup never offers it as a choice. E.g. `WF_MODE_BUG_BOUNDED=auto` |
| `WF_CHAT_LANGUAGE` | the language the agent talks to you in: letters, spaces, hyphens and parentheses, at most 40 characters (anything else is ignored); empty = the language you write in. Session start names it to the agent, and the final report of an autopilot run is written in it when it names Arabic (in English otherwise); that run's pull request description `pr-body.md` and the CLI output stay English |
| `WF_MODEL_CLAUDE_REVIEWER` | model for the generated `burhan-reviewer` subagent (team-only); empty = the session's model |
| `WF_MODEL_CLAUDE_PLANNER`, `…_BUILDER`, `…_EXPLORER` | generate the `burhan-planner` / `-builder` / `-explorer` subagent on that model (team-only); empty = not generated |
| `WF_REVIEWER_AGENT` | `same` (default), `other` (resolve the other CLI when QC runs), or `codex` / `claude` (legacy explicit choices) |
| `WF_EVIDENCE_LEDGER` | `on` (default) or `off` |
| `WF_EVIDENCE_DIR` | where the ledger lives: an **absolute literal** path (no `$HOME`, no `~`); empty or relative = `${XDG_STATE_HOME:-~/.local/state}/burhan/evidence` |

[`kit/workflow.config.example`](../kit/workflow.config.example) documents each key with examples for
several stacks.

## New sessions

After setup, start a new agent session in the project directory. Do the same after switching to a
worktree or when setup changes hooks during a session, so the new session reads the project hooks.

## Hooks

| Hook | Moment | Behaviour |
|---|---|---|
| `session-gates` | session start | Re-injects the short gates (about 1.3 KB: this session's values, the item files, skills, mode, discoveries and how to talk to you; every other rule is in `WORKFLOW.md`, which stays loaded); shows the state file's `Now` section and the item's mode |
| `prompt-router` | your prompt | Suggests the phase for the request (English and Arabic phrases, max 2 lines; a separate baseline reminder is printed outside that cap) — a suggestion only. It adds one more line, outside the cap, naming the burhan skill to invoke before the item's next phase, once per session for each item and skill (and once again after a compaction) |
| `pre-commit-check` | before `git commit` | **Runs** your fast check and reports the measured result, plus the commit checkpoint. It counts `git … commit` only where it starts a command (after `;`, `&&`, `|`, `(`, `$(`, a backtick, `then`/`do`/`else`/`{`/`!`, `sudo`/`env`/`nice`-style prefixes with their options or `NAME=value`, with or without a path, and inside `bash -c "…"` or `bash -lc '…'`); a command that only mentions the words, such as `grep "git commit"`, does not run it, while a quoted text holding `; git commit` still does. A commit hidden behind an alias, a function, `xargs` or `ssh … "git commit"` is not seen |
| `pre-edit-skill` | before a write | Before a new story, plan or review, or a code file, is written without its skill, says so once per session and item. A skill run earlier in the session, or before any item existed, counts here and in the turn-end story, plan and review checks; the completion check still needs burhan-done in the same turn. A story, plan or review written through the shell (`>`, `>>`, `tee`) is covered too, by the Bash hook that is already installed (the turn-end check words it "written through the shell", and raises it only for a story or plan the command created: an append to, or an overwrite of, one that already existed is not flagged); `sed -i`, generators and moves are not seen. A write of the state file takes the Now list the turn-end "You removed the … block" check compares with (so a removal by another session before this session's first write, or after its last, is not blamed on this one), and a whole-file write (the Write tool, or a shell `>`/`tee` with a heredoc) that drops a block of another session active in the last 24 h is warned about first; an `Edit` gets the Now list and the turn-end check but no warning before it; a `printf`/`echo` redirection is seen like any `>` write; `cp`, `sed -i` or a script writing the state file is not seen. The post-edit hook saves the list after each such write (the entry that already exists); when the turn wrote the state file through a shell redirection, or a write failed, the check reads the file at the turn end instead. Never blocks |
| `post-edit-reminder` | after an edit | Test-first nudge with the first code edit per session and item (a subagent gets its own; once again after a compaction), sensitive-path note on every such edit; after a write of the state file it also saves the Now list for the turn-end removed-block check (never prints that part) |
| `turn-audit` | end of turn | Flags unverified "done" (no passing evidence after the last code edit), state not updated, state file over budget, contradictory status, skipped process skills, code written during read-only work, QC provenance, the BASELINE GATE (a story or code written while a project with code has no Approved or Waived baseline) |

The pre-write hook has two limits on Codex: Codex gives it the patch but not your message, so a `patch —` turn is not recognised there; and it cannot tell a subagent's write from yours. Every hook **fails open** and **reports** — none blocks. "The turn" means the current turn — from
your last real message (compaction summaries, tool results and skill expansions don't count) — never
a window of recent lines, so an earlier turn's edit can't trigger a false alarm. On Claude Code each Stop of a prompt audits only what is new since the previous Stop of that prompt.

### Known limits

The end-of-turn audit reads the agent's tool calls, not the disk:
- shell edits are seen only through `>`, `>>` and `tee` targets — `sed -i`, generators and moves are
  not;
- on Claude Code, a subagent's edit and command calls are read from its own transcript and placed in
  the turn's order (a background agent by timestamp). They count for the "done" check (a failure
  from any agent counts; a subagent's blocked or background run is dropped, since it never ran), for
  the state-file, read-only and QC-provenance checks, and in the ledger tagged
  with the subagent's name. A subagent's shell redirections are not seen;
- failed edit calls are not counted, and the final message is taken from the Stop payload.

The findings gate (`burhan finding …`) has three limits that were left on purpose:
- `finding decide --fixed deviation:<n>` checks that the Deviations row exists and is approved, not that it relates to the finding: the owner chooses the pointer, and a fix may live under another sub-unit;
- `--by` of a decision is refused when the name starts with a model or tool word (`Claude Monet`, `Cursor Hassan`) or has a model name as any word (`Ahmed Claude`): write the name another way, for example with an initial;
- `finding decide --said` stores the words the agent quotes as your answer in every row it writes: nothing proves you wrote them, so the row is where you check them.

## Evidence ledger

At the end of every turn the hooks record each edit and each command with its **exit code and its
order** — the same shape on Claude Code and Codex — under `~/.local/state/burhan/evidence/` (never
inside the project, never command output). A "done" counts only with a passing evidence command
after the last code edit. `burhan evidence --item <slug>` lists what was really run, for verification
and QC reports to cite. It is written when a turn ends, so the steps of the current turn are not in it yet, and each record carries the time the turn ended, not the time of the step: in a project with no git checkout, an edit made before a `burhan verify` run, in a turn that ended after it, reads as later, and `item finish` then refuses that record (the safe side; `--evidence` or another `burhan verify` clears it).

A command line with a pipe (`npm test | head`) records the exit of its last command, so a failing first
command can show as `exit 0`: the ledger keeps that exit, records the result as unknown (never a pass or a failure), and `burhan evidence` marks those lines (`--json` adds `"piped": true`). A session
folder older than 30 days that holds only ledger files is removed; one that also holds session files stays until you delete it
(in practice nearly every folder does, so the ledger grows until you do).

**Is there a passing full run?** `burhan guide` and `burhan evidence --item <slug>` end with a `full run:` line: `yes` when a command that matches `WF_FULL_TEST_REGEX` passed after the last edit of a path that matches `WF_CODE_REGEX` or `WF_TEST_REGEX` (docs, the CHANGELOG and the item's own files do not count; with both patterns empty or not usable every edit counts, and the line says so), `no` when a code edit came after it, `none` when no passing full run is recorded, and `cannot tell` when the key is empty or the ledger is. The ledger cannot see a shell edit (`sed -i`, a script), the current turn, or a run whose recorded exit hides a failure (`npm test || true`); a run started in the background has no result there, so the line names it and says to read its log. With the key empty, `setup --set full='^<command>$'` saves it (`check=` may be left out once a check is saved), and `doctor` warns while a test or evidence pattern is set and the key is empty.

With an item, the line also reads that item's `<slug>-verify.jsonl` and weighs the records the way `item finish` does: the records are weighed first and the ledger decides only when no record counts. One thing differs: this line picks the commands that count with `WF_FULL_TEST_REGEX`, and `item finish` picks them with `WF_EVIDENCE_REGEX`, so when the two patterns differ a record can make this line `yes` where `item finish` does not count it. A record that counts decides, the line says `by burhan verify record` and what the ledger said; a record that does not count (another code state, another command) is named and the ledger decides; a pass with no code state (no git checkout) counts only while the ledger shows no code edit after it and the line says `(stated)`, with what the ledger cannot see, or that it could not be read; a failed latest run on the current code state is `no`, even when the ledger shows a later passing full run (run `burhan verify` again to replace it). A record is read only from an item folder that is inside the project: one that is a link leading outside is not read (`burhan verify` does not write there either). A record is taken against the files as they are now, so it sees a shell edit and the current turn, which the ledger cannot. A record shows that a command ran and how it ended, not that it tests the right thing. `burhan evidence --item <slug>` prints a `verify records:` line before the `full run:` line, and `guide --json` adds `by`, `record` and `ledger` to `fullRun`. With `WF_FULL_TEST_REGEX` empty the `full run:` line is `cannot tell` and no record is read for it, yet `burhan evidence --item <slug>` still prints its `verify records:` line, and its first line says `no hook-ledger steps recorded` when the ledger has none of the item's steps. The line informs: nothing refuses and no hook warns because of it. The rule for when to run the suite again is `phases/stage-finish.md`, Reusing a full run. `item finish` treats a ledger folder that holds no step of the item, and none under no item, like no ledger: it asks for a `burhan verify` record or `--evidence`, while an item with any step in the ledger (a docs edit counts) and no code edit is not asked for a proof.

## Independent QC and model per phase

QC uses a fresh context: in Claude Code `/burhan:qc` delegates to the
generated `burhan-reviewer` subagent, which reads only the files; other agents run it in a new
session. Every QC and review records **Performed by** (`<agent> · <model> · <context>`); same-session
work is written down as a limitation and counted as self-review. With Claude Code ≥ 2.1.286, the
generated `burhan-verify` skill (your `WF_CHECK_CMD`) is available before commits; an existing `burhan-verify` skill
of yours is never overwritten.

In Claude Code, `WF_MODEL_CLAUDE_*` generates role subagents with a `model:`, and `/burhan:e2e`
delegates each phase to them in the foreground, handing over only paths: the plan is the hand-off.
Their limits (the explorer reads only, the planner writes only the item folder) are instructions in
the agent file, not a sandbox; the hooks still audit what they do. Codex has no per-subagent model
field: use Codex profiles in your own `~/.codex/config.toml` (`codex -p <profile>`); burhan never
writes it. With `WF_REVIEWER_AGENT=codex`, Claude Code runs the QC through `codex exec` (and the
reverse with `claude -p`), so the reviewer is a different agent altogether.

## Choosing a model for each role (optional)

You do not have to. Leave them empty and nothing changes: every phase runs on the model your terminal session already uses, with the settings you chose there. The only subagent that is always generated is `burhan-reviewer` (the independent QC needs one), and without a model it inherits the session's.

If you want a different model for a role, for the whole project, set these keys in `.burhan/workflow.config` (team-only: the file is committed):

| Key | Role | Example |
|---|---|---|
| `WF_MODEL_CLAUDE_PLANNER` | writes the story and the plan | a stronger model: the plan and the build spec are what the builder follows |
| `WF_MODEL_CLAUDE_BUILDER` | builds one sub-unit at a time | a cheaper model |
| `WF_MODEL_CLAUDE_EXPLORER` | reads the code, changes nothing | the cheapest |
| `WF_MODEL_CLAUDE_REVIEWER` | the independent review and QC | a different model from the builder's |

The easy way is to ask your agent to set them for the project: tell it which model you want for which role, it shows you the change to `.burhan/workflow.config` and writes it after you approve, then runs `burhan upgrade` (a dry run, then `--apply`), which generates the subagent files in `.claude/agents/` with a `model:` line. Emptying a key and upgrading again removes that role's file. Only the model is chosen this way: burhan has no effort setting, so for effort or anything beyond the model, tell your agent directly in the session; it stays outside burhan's workflow.

This is for Claude Code. Codex has no per-subagent model: use its own profiles in `~/.codex/config.toml`, which burhan never writes.

## What burhan costs in tokens

`burhan footprint` prints what burhan adds to an agent's context and when it is paid; run it before and after a change of the kit text to see the difference. burhan writes none of the settings below: they are yours to set, in your own environment or Claude Code settings.

- **Compaction point.** `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` (a percentage, 1-100) and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (a token count of 100000 or more) make Claude Code compact a long session earlier. burhan's session-start text comes back after each compaction, and the skill line and the test-first reminder are said once again.
- **Subagent model.** `CLAUDE_CODE_SUBAGENT_MODEL` sets the model of a subagent that has none of its own; a `model:` line in the agent file wins over it (see Choosing a model for each role).
- **Cache.** `/usage` in Claude Code shows the session's token use, and from Claude Code 2.1.251 a `Prompt cache (main)` line with the share of input tokens served from the cache. burhan's always-loaded text does not change during a session, so it stays in the cache.
- **Subagents.** The independent reviewer is a subagent for independence, not to save tokens: a subagent loads its own context, so the total grows.
- **Tests before a browser.** The project's tests run by a command (an exit code and a short summary) cost far fewer tokens than a browser step, whose page snapshots stay in the context.

## Codex: trust the hooks

Codex runs a project's hooks only after you trust them. **Until you do, burhan does nothing on Codex
— and you get no error**: Codex skips untrusted hooks silently (`codex exec` included). Trust is
yours to give, in Codex itself; burhan never grants it. Plan to do it in each project where you
install burhan. The screens below were captured on Codex CLI 0.150.1.

1. Open Codex in the project root: `codex`.
2. Codex shows **Hooks need review** ("N hooks are new or changed") with three choices:
   **1. Review hooks**, **2. Trust all and continue**, **3. Continue without trusting (hooks won't
   run)**. Choose **Review hooks** and press Enter. If you skipped this screen, type `/hooks` in a
   session to open the same list (that path was not captured on 0.150.1).
3. The list shows every event with its `Installed`, `Active` and `Review` counts. burhan adds one
   hook to each of **SessionStart, UserPromptSubmit, PreToolUse, PostToolUse and Stop**. Select an
   event with the arrow keys and press Enter.
4. With the arrow keys, move to the hook whose **Source** is
   `Project config - <your project>/.codex/hooks.json`; its command mentions `session-gates`,
   `prompt-router`, `pre-commit-check`, `pre-edit-skill`, `post-edit-reminder` or `turn-audit` — press `t` to trust it (`PreToolUse` has two hooks: trust both),
   then Esc to go back. Do the same for the other four events.
   - **Trust all and continue** (or `t` on the list) also works, but it trusts every listed hook,
     your Codex plugins' hooks included. Use it only if you want that.
5. Check: each burhan hook's **Trust** line now reads `Trusted`, and the list no longer says the
   burhan hooks need review. Then run `npx burhan-kit doctor`: it names each of the five events as
   `present` or `absent`. If it still warns after every burhan hook reads `Trusted`,
   the Trust line in Codex is what counts.

Trusting the project **folder** is a separate step and does not trust its hooks: on Linux with
Codex CLI 0.150.1, a folder trust alone left the burhan hooks not running in `codex exec`.

Codex keeps the trust in `~/.codex/config.toml`, one `[hooks.state."<absolute path of the
project>/.codex/hooks.json:<event>:<group>:<handler>"]` table per hook, holding its `trusted_hash`
(seen on Linux with Codex CLI 0.150.1; macOS and Windows not verified). The doctor's trust check:

- reads only the **names** of those tables, never a value, and prints only burhan's event names with
  `present` or `absent` — no other key, path or value;
- reads only `~/.codex/config.toml` (`CODEX_HOME` is not read), and skips it with the reason when it
  is not found or not a regular file, when it or `~/.codex` is a symbolic link (not followed), when it
  is larger than 1 MiB, or when it cannot be read;
- matches any group and handler number, and on Windows treats `\` and `/` alike and ignores case;
- cannot see whether a hook is `Modified since last trusted` or disabled, and reads only the
  `[hooks.state."…"]` header form (not dotted keys or inline tables).

In Codex, the AGENTS.md block also tells the agent that a session without the `⚑ WORKFLOW GATES` line
(the first line of burhan's session context) may mean the hooks are not running, and to ask you once
to trust them in `/hooks`. The agent never trusts anything itself.

**Trust again** whenever Codex shows a burhan hook as `Modified since last trusted - review
required`, or shows "Hooks need review" at startup. That can happen after `burhan upgrade` changes a
hook, or after a `WF_CHECK_TIMEOUT` change plus `burhan upgrade`, because the pre-commit hook's
timeout is part of its definition.

## Codex notes

- Codex runs project hooks only after you trust them: see [Codex: trust the hooks](#codex-trust-the-hooks).
- Codex's `workspace-write` sandbox cannot write `.codex/`: run `init`/`upgrade --apply` yourself,
  outside the sandbox (the dry run says `BLOCKED`).
- At the end of a turn Codex only accepts `decision: block` + `reason`, so an audit finding continues
  the turn once with the finding; the turn then ends normally.
- The Codex adapter keeps a small per-turn ledger of tool calls under `~/.local/state/burhan/codex/`
  (consumed at the end of each turn, pruned after 2 days) — never inside your project.
- `init` writes the bootstrap block to each agent's own file: `CLAUDE.md` for Claude Code,
  `AGENTS.md` for Codex.

## Process skills

burhan ships six process skills and installs them with the kit, so there is nothing to install or set: `burhan-story` before a story, `burhan-plan` before a plan, `burhan-build` while building (test first), `burhan-debug` for a bug or a failing test, `burhan-review` for a sub-unit's review and `burhan-done` before saying done. They live in `.burhan/skills/<skill>/SKILL.md` for every agent and, for Claude Code, also as managed project skills in `.claude/skills/<skill>/SKILL.md` (a skill of yours with that name is never overwritten; `burhan uninstall` removes only what burhan wrote). Codex reads the same `.burhan/skills/` file. `burhan-verify`, the fast check before a commit, is separate.

The hooks read one table, phase to skill (`.burhan/phases/skills.md`): the prompt router and `burhan guide` name the skill of the item's next phase, `pre-edit-skill` says so before a story, plan, review or code file is written without it, and the turn audit reports a skipped one as a `SKILL GATE` line. These are reports and none blocks. Other plugins' skills may run beside these, and the kit's rules win over any other skill.

`WF_SKILLS` is gone. A config that still has it works as before otherwise; `burhan doctor` and `burhan upgrade` name the line to delete.

## Project memory

burhan keeps one shared understanding of the project in the repository: `.burhan/PROJECT.md` (purpose, areas,
where to look first, coverage, discovery limitations) and one file per area in `.burhan/context/` (architecture,
stack, data, integrations, environments, conventions, business rules, decisions), one fact per row with its
confidence, evidence and verification point. Formats: `.burhan/templates/project.md` and
`.burhan/templates/context-area.md`; rules: `.burhan/phases/memory.md`.

- **Onboarding.** Once, in a new agent session: `/burhan:onboard` in Claude Code; in Codex, say
  "Follow .burhan/commands/onboard.md". The agent runs `burhan inspect`, scans the whole project, writes a
  draft, shows it with what it could not examine, and waits. A later run does not redo an approved
  baseline; it completes a Draft, or refreshes the facts `memory status` reports as changed or missing.
- **The Baseline line** in PROJECT.md is exactly one of `Baseline: Draft`,
  `Baseline: Approved — <name> · YYYY-MM-DD` or `Baseline: Waived — <name> · YYYY-MM-DD`. The agent writes
  Approved or Waived only after the person decides, with the name the person gives. burhan checks the shape of the Baseline line, not who wrote it:
  it is a record, not proof. Older projects: `Memory status: Approved <date>` counts as Approved; any other
  `Memory status:` value counts as Draft.
- **What burhan does while a project with code has no decided baseline** — guidance, never a block:
  a short reminder on every prompt (shorter for a Draft), a warning at the end of a turn that wrote a story
  or code, and a `doctor` warning. Exempt: greenfield projects, the patch lane, read-only items, and prompts
  that run the onboarding. The hooks cannot tell an operational question from work, so operational questions also see the reminder.
- **Brownfield** means at least 10 source files (`WF_CODE_REGEX` when set, else a built-in list of source
  extensions). The hooks look at most 5,000 entries and 1 second per turn and answer "greenfield" past that;
  `burhan inspect` says when it cut the walk. A folder with more than 1,000 entries is read only in part
  (the first 1,000 names), so code listed after them is not seen.
- **Freshness.** Evidence is a path and the first 16 hex characters of the file's SHA-256 — never content;
  the hash covers the whole file, so an edit anywhere in it marks every fact that cites it `changed`;
  changed does not mean false: re-check the fact, then reconfirm or supersede it. CRLF line endings count as LF, so
  a Windows checkout gives the same hash. A fact without a hash is `unchecked`, and files over 64 MiB are `unchecked` (not hashed).
- **CI.** Add `npx burhan-kit memory check` to fail a build on malformed or conflicting memory.
- **Team.** Different slugs never collide. Two people adding facts to the same area can get a text conflict:
  resolve it by keeping each row; `memory check` catches a duplicate ID or one fact in two states. On these files,
  never use `merge=union`: it merges silently and hides duplicates.

## Team use

- **Committed, changed through review:** `.burhan/bindings.md`, `.burhan/workflow.config`,
  work-item folders (one owner each), `.burhan/PROJECT.md` and `.burhan/context/` (project memory).
- **Per developer, git-ignored:** `.burhan/local/PROGRESS.md` (the state file) and
  `.burhan/local/workflow.config`.
- **Generated, never hand-edited:** the work-item index (`burhan status --write`); a merge conflict
  in it is resolved by re-running the command.
- **Project-memory fact IDs** are slugs (`DATA-email-unique`), never sequential numbers.

## Develop

The CLI needs Node ≥ 22; CI runs Node 24 only (one job each on Ubuntu, macOS and Windows).

```bash
npm ci
npm test             # node:test suites (CLI, hooks) + the shell suites in tests/ (hooks black-box, init)
npm run lint         # bash -n on the test scripts, GNU-only forms (macOS), tsc type check
```

The shell suites under `tests/` judge the hooks black-box through `tests/impl.sh` (the built Node hooks by default; its
header explains `WF_IMPL_*` for trying another implementation). They need `bash` and `jq` on the machine that runs the
repo's own tests; the product does not. Environment overrides (for tests and unusual setups): `WF_CONFIG` (config file
path), `WF_CODEX_LEDGER_DIR` (Codex ledger location).

The Node hooks are installed to `.burhan/hooks/node/` (a copy of the package's `dist/hooks`); Claude Code runs them in exec form
(`node` + args, no shell, Claude Code ≥ 2.1.139) and Codex through a one-line `node -e` launcher that finds that folder from the
session's directory upward (it runs the first `.burhan/hooks/node/main.mjs` it finds, so a nested copy of the kit would win — keep one install per project tree). Codex trusts hooks by their command's hash, so after the first Node `upgrade` Codex lists them as
"Modified since last trusted" until you trust them again.

Adding an agent = one adapter under `src/hooks/adapters/<agent>/` (normalize, emit, hook, and its entry in `main.mts`) and one
snippet under `kit/hooks/adapters/<agent>/`, plus fixtures captured from that agent's real payloads. The core never
changes.
