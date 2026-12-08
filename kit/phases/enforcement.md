# Automated enforcement
> Part of the burhan working agreement (core: `.burhan/WORKFLOW.md`). **Read this when:** you read a hook's finding, change the hooks, or need to know how strong a rule is.

The kit's `hooks/` enforce the high-value parts of this document at the agent's own lifecycle, for
every supported agent, from one shared core. They are configured only through `workflow.config`.

| Hook | Moment | What it does |
|---|---|---|
| `session-gates` | session start (incl. after compaction) | Re-injects the short gates (this session's values and the few rules a session needs back after a compaction; every other rule is in the core, which stays loaded); prints the state file's `Now` section; names a live autopilot run and its record; prints the first lines of `burhan guide` for the session's item (its stage, whether code edits are authorized, the next step); after a compaction (Claude Code) it forgets which skills the session used and which skill lines it was told, so the reminders and the skill gates start again |
| `prompt-router` | user prompt | Suggests the phase/skill for the request (max 2 lines; matches English and Arabic keywords); a separate baseline reminder (project not understood yet / baseline is a draft) is printed outside that cap; one more line, also outside the cap, names the burhan skill to invoke before the item's next phase (read from the item's story and plan files, not from your words), said once per session for each item and skill and again after a compaction (Claude Code) |
| `pre-commit-check` | before `git commit` | **Runs** the fast check and reports the measured result + the a/b/c checkpoint |
| `pre-edit-skill` | before a file write (Claude Code, Codex `apply_patch`) | Before a new story or plan, a review file or a code file is written without its skill (burhan-story, burhan-plan, burhan-review, burhan-build), says so once per session and item; it never blocks and says nothing to a subagent. A write of the state file also takes the baseline below and, for a whole-file write, can warn (next paragraph) |
| `post-edit-reminder` | after a file edit | Test-first reminder with the first code edit per session and item (a subagent gets its own first one; again after a compaction); sensitive-path note on every edit of such a file; after a write of the state file, saves its `Now` list (see "Two sessions, one state file") |
| `turn-audit` | end of turn | Flags: unverified "done" (no passing evidence command after the last code edit), state file not updated, state file over budget, contradictory status in an item file, phase skill not used, code written during read-only work, a QC report without **Performed by** or written in the same turn as code, the BASELINE GATE (a story or code written while a project with code has no Approved or Waived baseline), the autopilot reports (a turn that ran `burhan autopilot start`, a run's record written by hand, and while a run is live a push of another ref, a force push, a merge, a tag, a publish or a checkout of a protected branch: reported, never refused), each `approve`, `finding decide` and `deviation resolve` the turn ran with `--by` (named with its item and the name, and the owner is asked "was this your word?"), and a turn with the patch routing line that changed more than one code file (tests not counted) or a file `WF_SENSITIVE_REGEX` names |

**Two sessions, one state file.** The turn-end warning "You removed the `<slug>` block — another session
(active … ago) is working on it" compares the state file's `Now` list just before this session's own first write
of the turn (taken by the pre-write hook; the Bash entry too, for a `>` or `tee` write of the state file) with the
list right after its last write through an edit tool (taken by the post-edit hook). So a block another session
removed or added before this session's first write, or removed after its last write, is not blamed on this session;
when the turn also wrote the state file through the shell, the file at the turn end is used instead. A session never
gets the warning for its own block, and with no baseline (the pre-write hook not installed) the warning stays
silent. "active … ago" is the newest ledger activity of the session that owns the block, and only a session active
in the last 24 hours counts. A whole-file write — the Write tool, or a shell `>`/`tee` whose new content is a heredoc
in the command — that drops a block of another session gets a warning *before* the write ("This write drops the
`<slug>` block — another session (active … ago) is working on it"); it never blocks. An `Edit`/`MultiEdit` (and a
Codex patch) takes the baseline and is checked at the turn end, but gets no warning before it: it carries no whole
content to compare. A `printf`/`echo`/`cat` redirection is seen like any `>` write (the baseline and the turn-end
check, no warning before it: its content is not in the command). Not seen at all: `cp`, `sed -i` or a script writing
the state file (no baseline and no check). `1>`, `&>`, `>|` and a heredoc in a pipeline are seen like any redirection;
only a heredoc that is the content of a `>`/`tee` write is compared before the write. A removal by
another session between this session's first and last write of one turn — or, when the turn wrote the state file
through a shell redirection, or a write failed or was denied (no list is saved then), until the turn end — is blamed
on this one, and so is one made in the tens of milliseconds between this session's write and the post-edit hook
reading the file. A very long slug is cut at 80 characters in the warning. A block of another live session is reported at the turn end only when it is sure: one edit-tool write of this session (Write, Edit, MultiEdit or a Codex patch) changed that block between its own pre-write and post-edit hooks, or a successful `burhan state set` or `burhan state close` run of the turn names it in the command text. The warning reads "You changed the `<slug>` block — another session (active … ago) is working on it". A shell write (a `>`, `tee` or heredoc into the state file) and a script are not judged, and the whole file is never compared at the turn end; a post-edit hook with no matching pre-write reports nothing. Both only report: the hooks never block, a direct edit with `sed -i` or a script is seen by nothing, and the lock of `burhan state` protects only the commands that take it. A no-op `burhan state set` ("already has that value") is reported too: the audit sees the command, not its output.

**Evidence ledger.** At the end of every turn, `turn-audit` writes the turn's steps — each edit and
each command with its exit code, in order, tagged with the item in flight — to
`~/.local/state/burhan/evidence/<project>/<session>/<turn>.jsonl` (outside the project; command lines
only, never their output). The same shape on every agent: Claude Code reports exit codes in its
transcript, Codex in its rollout. On Claude Code a subagent's steps (a delegated build or review) are
recorded in place of its call (a background one by time, or after the turn), marked with the
subagent's name. `burhan evidence` reads it. The item is the one the session is linked to; with no link and exactly one block in `Now` it is that block's item, but a turn that wrote only files under `<docs>/<id>/` of an item with no block is recorded under no item, and so are the skills it used (files written only by a shell command are not read, so such a turn keeps the block's item). It is written when a turn ends, so the steps of the current turn are not in it yet, and each record carries the time the turn ended, not the time of the step. The ledger is private to the user
(directories 700) and turned off with `WF_EVIDENCE_LEDGER=off`. A session folder older than 30 days
that holds only ledger files is removed; one that also holds session files stays until you delete it
(in practice that is nearly every folder, so the ledger grows until you do). It stores
command **lines** — never output — so a secret typed on a command line would be stored too. A command
line with a pipe (`cmd | head`) records the exit of its last command, so a failing first command can show
as `exit 0`; `burhan evidence` marks such lines.

**What counts as evidence.** `WF_EVIDENCE_REGEX` is tested on the commands the line runs: the line is split into its simple commands (at `;`, `&&`, `||`, `|`, a single `&`, parentheses, backticks and a newline), text in quotes is masked (so `python -c "…"` and `node -e "…"` are matched on their own words, not on the quoted program text; an unquoted word still counts like any argument), a `bash -c '…'` string is read as a line of its own, and a comment, a heredoc body and a command that only prints or searches (`echo`, `printf`, `grep`, `cat`…) are left out. So, e.g., `npm test`, `cd app && npm test` and `npx jest "a b"` count, and `echo "npm test"` or `grep -n npm test README.md` do not. A run with no recorded result is not a pass (Codex: no item or no exit code in the session record; Claude Code: no result in the transcript): the "done" check says its result is unknown and asks for a run with shown output, unless another evidence run after the last code edit passed (one passing run is enough); a turn with no recorded steps passes on a command match alone. It is a heuristic: a tool that only mentions the words (`git grep`, `xargs echo`) can still count, a run hidden in a variable or `eval` is not seen, and a pattern that spans an operator (`cd web && npm test`) no longer matches.

**Design principles for the hooks** (keep them when adding a check):
- **Fail open.** A broken check never breaks the agent.
- **Report facts, don't ask nicely.** Where a check can be *run*, run it and state the real result.
- **Different wording per moment.** Identical reminders in several places train the reader to skip them.
- **Silent unless relevant.** Fire only when the exact condition holds; an empty config key means off.
- **Consolidate.** A new check at the same moment as an existing one goes *inside* it.
- **Opt-in, per project.** Installed into a project, never globally.

**How strong each rule is — stated honestly:**

| Strength | Meaning | Rules |
|---|---|---|
| **Blocked** | Technically prevented | none by default — every hook fails open and reports (on agents whose end-of-turn hook can only reach the model by continuing the turn, a finding continues the turn **once**; it never blocks an action) |
| **Measured** | The check is run; the real result is reported | fast check before commit |
| **Detected** | Caught and challenged before the turn ends | unverified claims (no passing evidence after the last edit), state not written, read-only violations, QC without provenance |
| **Commitment** | Behavioural rule, stated in the always-loaded core | spec approval, test-first, asking who verifies |

Only what is *blocked* and what the tooling *does itself* is guaranteed. Everything else is a strong
nudge — claiming more would be exactly the kind of unverified claim this agreement exists to catch.

**What holds an agent that never reads a hook.** The block in `CLAUDE.md` and `AGENTS.md` carries a short start-up list: run `burhan guide`, run the skill it names, edit only when it says AUTHORIZED, record state and approvals through burhan commands, run `burhan item finish` before saying done. `guide` answers even when no item exists, and `item set`, `approve` and `item finish` refuse a wrong step. None of this stops a direct file edit, a shell write, or an approval typed by the agent: the turn-end reports (with hooks) notice the edits and the shell writes after the fact, and name each approval or decision the turn ran with `--by`; the CLI itself refuses only a name that looks like an agent's. That report and the `AUTOPILOT START` report read the command text only. They name a plain launch of burhan or one through a package runner, and one inside `bash -c`, a here-document or here-string a shell is fed (also `cat <<EOF | sh`), or `script -c`. A run launched another way (a script file, `echo … | sh`, `sudo -u`, an alias, a language's pseudo-terminal library such as Python's `pty.spawn`) is not named. Five forms are still not read: a here-document inside a `bash -c` string, a `$(…)` inside an unquoted here-document body, a here-document inside backticks, a `$(` opened on a line before the `<<`, and a quoted `)` before the `<<` inside a `$(`. `burhan autopilot start` refuses to run when stdin or stdout is not a terminal. This check is no wall. A pseudo-terminal such as `script -c` gets an agent past it. The `AUTOPILOT START` report then names that start at the turn end, when it is one of the forms above. The owner's wall is still the agent's permission rules. `burhan verify <slug> -- <command>` runs the proof itself and records its exit code with a hash of the code state; it shows the last 20 lines of the output after a pass and all of it after a failure, and keeps all of it in `.burhan/local/verify/<slug>.log`; `item finish` takes the latest such record of a proof command on the current code state (a pass proves, a failure stops it), and in a project with no hook ledger it no longer finishes without one unless `--evidence` text is given, which stays "stated, not proven". A record says a command ran and how it ended, not that it tests the right thing.
