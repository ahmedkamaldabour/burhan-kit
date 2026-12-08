#!/usr/bin/env bash
# Contract for the autopilot text (item 027, slice 1): the exception to control D, the phase file, the places that point at it, and the feature docs.
# The READMEs and the handbook are kept in step by tests/autopilot-docs.test.sh.
# The code of the commands is tested under test/; this file keeps the words in step with it.
. "$(dirname "$0")/lib.sh"
cd "$T_ROOT" || exit 1
norm() { tr -s '[:space:]' ' '; }

core="$(norm < kit/WORKFLOW.md)"
phase="$(norm < kit/phases/autopilot.md 2>/dev/null)"

echo "core — control D has one recorded exception, and the core stays within its cap"
check "D keeps its rule" "$core" has "**D · Never approve on the human's behalf** — not a story, a plan, a baseline (phases/memory.md) or a QC verdict"
check "D names the exception: an advance authorization recorded by the human" "$core" has "except by an advance authorization recorded by the human: the human alone runs \`burhan autopilot start\`, once, by name, for named stories, one branch and set limits"
check "D says how the agent approves inside it, and what it never does" "$core" has "the agent then approves only with \`--under autopilot:<run id>\`, and never merges, tags, publishes or touches \`main\` (phases/autopilot.md)"
check "the lead of section 4 still says controls A–D remain, and names the one exception" "$core" has "except under control D's advance authorization. Known answers applied; controls A–D remain."
check "the commit checkpoint is answered in advance for the run's branch only" "$core" has "A live autopilot run's authorization answers it for that run's branch only."
check "the mode sentence says autopilot is no setting" "$core" has "\`autopilot\` is no setting: it exists only inside a run the owner authorized in advance (control D)."
check "the read-on-demand table names the phase file" "$core" has "| A queue of stories the owner authorized in advance (autopilot) | \`phases/autopilot.md\` |"
w="$(sed '/^## الخلاصة/,$d' kit/WORKFLOW.md | wc -w | tr -d ' ')"
check "the core is at most 2,000 words (now $w)" "$([ "$w" -le 2000 ] && echo yes)" has yes

echo "phase file — the owner starts it, the rules inside it, the fences, the report"
check "the phase file exists" "$([ -f kit/phases/autopilot.md ] && echo yes)" has yes
for needle in '## The owner starts it; the agent never does' '**The agent does not run it, ever.**' 'A sentence such as "go autopilot" never starts a run' '## Inside a run' '**Nothing is relaxed.**' '`accepted` is never the agent'"'"'s' '`autopilot-decided`' \
  '## Where the run stops' '## Fences — what the kit refuses and what it only reports' '**What neither can do.**' 'a plain `git push origin main` typed by the agent is not a burhan command' 'a git pre-push hook' '**Never, in a run:**' \
  '## What the owner reads at the end' 'what was **not** measured' 'session start names the live run and its record' 'pre-authorized by <owner> in run <id>' 'parked: <story>' '--outcome Paused' 'The kit also cannot check that the agent applies only the decision it recommended' 'when even that cannot be written the log may list a decision the item files do not hold' 'does not see a command wrapped in `bash -c` or a script' 'Autopilot is not a setup choice and never a project default'; do
  check "phase file has: $needle" "$phase" has "$needle"
done
echo "phase file — after a kill switch or the deadline nothing ships; the refusals of push and pr; a turn's start is a plain fact (review sub-unit 5, findings 19-21)"
check "after the kill switch or the deadline the agent does not push or open the pull request" "$phase" has 'After the kill switch or the deadline the agent writes the final report and does **not** push or open the pull request'
check "the commands that refuse after a stop are named with their refusal" "$phase" has '`may not ship: stopped`'
check "what the run already pushed stays pushed, the owner ships the rest by hand" "$phase" has 'what the run already pushed stays pushed, and the owner ships the rest by hand'
check "the old instruction to push after the stop is gone" "$phase" lacks 'Then `--under` is refused: write the final report'
check "push refuses a working tree with uncommitted changes" "$phase" has 'a working tree with uncommitted changes'
check "push and pr refuse a run with no story done (QC PASS)" "$phase" has 'no story done (QC PASS)'
check "push and pr refuse a branch with no commit after its base" "$phase" has 'no commit after its base'
check "the fence table names a turn that ran start, as a plain fact" "$phase" has 'a turn that ran `autopilot start`, reported as a plain fact'
check "the fence table no longer says start is run by the agent" "$phase" lacks '`autopilot start` run by the agent'

echo "phase file — names every autopilot command of the usage, and --under on every command that takes it"
forms="$(node dist/cli.js --help 2>&1 | sed -n 's/^  \(autopilot [a-z]*\).*$/\1/p' | sort -u)"
n=0
while IFS= read -r form; do
  [ -n "$form" ] || continue
  n=$((n + 1))
  check "phase file names \`burhan $form\`" "$phase" has "burhan $form"
done <<< "$forms"
check "the usage lists the 11 autopilot commands (never a pass on an empty list)" "$n" has 11
for needle in 'approve story|plan|qc' 'deviation resolve' 'finding decide' 'finding discover'; do
  check "phase file names --under for $needle" "$phase" has "$needle"
done

echo "the places that point at it"
check "session start's MODE line says what autopilot is" "$(cat kit/hooks/core/gates.txt)" has "autopilot: only inside a live advance authorization the owner recorded (phases/autopilot.md)."
check "stage-build: the modes say autopilot is not set like the others" "$(norm < kit/phases/stage-build.md)" has "**\`autopilot\` is not set like \`step\` and \`auto\`:** only the owner's \`burhan autopilot start\` makes it exist, and only for the stories it names"
check "stage-build: the checkpoint is answered in advance for the run's branch" "$(norm < kit/phases/stage-build.md)" has "A live autopilot run answers the checkpoint in advance, for its own branch only"
check "close-out: the push and the pull request of a run go through the guarded commands" "$(norm < kit/phases/close-out.md)" has '**Inside a live autopilot run** the owner'"'"'s authorization covers the push of the run'"'"'s own branch and one draft pull request'
check "enforcement: the hooks' autopilot reports are listed, as reports" "$(norm < kit/phases/enforcement.md)" has 'reported, never refused'
check "the config example says autopilot is never a value" "$(cat kit/workflow.config.example)" has '`autopilot` is never a value here'
check "the story skill tells the agent to print the start command for the owner" "$(norm < kit/skills/shared/burhan-story/SKILL.md)" has "print the exact \`burhan autopilot start\` command with the owner's name, for the owner to run, and stop"
check "the plan skill says no agent runs autopilot start" "$(norm < kit/skills/shared/burhan-plan/SKILL.md)" has 'no agent runs `burhan autopilot start`'

echo "docs"
feat="$(norm < docs/features.md)"
check "features: a section for autopilot" "$feat" has '### Autopilot — a queue you authorize once'
check "features: it says the agent approves with --under and what the row says" "$feat" has 'approving with `--under autopilot:<run id>`: the rows say `pre-authorized by <you> in run <id>`'
check "features: nothing here is tamper-proof, and a typed push is only reported" "$feat" has 'is not a burhan command, so it is only reported at the turn end (`AUTOPILOT FENCE`), never refused'
check "features: names the compaction variable and only recommends it" "$feat" has 'burhan only recommends it and never writes it into a settings file'
check "features: says what was not measured" "$feat" has "Not measured: whether the variable works from the \`env\` of \`settings.json\`"
check "configuration: autopilot is not a setting" "$(norm < docs/configuration.md)" has '`autopilot` too (it exists only inside a run the owner starts with `burhan autopilot start`)'
echo "phase file — a choice is recorded before the run ends (real verification, point 3)"
check "autopilot decided is refused once the run ended, so a choice goes in before the last done or park" "$phase" has 'Record each choice before the last `done` or `park`: `autopilot decided` is refused once the run has ended.'
echo "phase file — bulk discover and the fence limits (QC findings 24 and 25)"
check "bulk discover is only for a finding out of scope or too big" "$phase" has 'Bulk `finding discover --under` turns every open non-Critical finding into a discovery, so use it only for a finding that is fully out of the item'"'"'s scope or too big for it (its own story); a finding inside the item'"'"'s scope is fixed, not discovered.'
check "the fence report does not name branch -f, update-ref or gh api merges" "$phase" has 'The fence report also does not name `git branch -f main`, a reset or rebase of main, `git update-ref` or a `gh api` merge call: they share the limit of scripts and `bash -c`, and the permission rules with a pre-push hook are the wall.'

echo "slice 2 (item 028) — plan and resume, the push after each story, no waiting for CI, the batch intake"
tpl="$(norm < kit/templates/autopilot-batch.md 2>/dev/null)"
check "the batch template exists" "$([ -f kit/templates/autopilot-batch.md ] && echo yes)" has yes
for needle in '**<n> questions need you, across <m> stories**' 'WARNING <id>:' '**(material)**' 'recommended, because <one line of why>' 'If you do not answer:' 'The numbers run on from one story to the next and never start again.' 'reply like: 1a 2b 3a …' 'or: all recommendations' 'Delete any section that does not apply'; do
  check "batch template has: $needle" "$tpl" has "$needle"
done
for needle in '## The batch intake' '.burhan/templates/autopilot-batch.md' 'burhan autopilot plan --stories <id,id,…>' 'it only reads, writes nothing and takes no `--by`' 'The agent may run `plan` and `resume`; `start` is the owner'"'"'s alone.'   'numbered on from one story to the next' 'The batch holds as many questions as the stories need' 'copy the answers into each story'"'"'s Q-table before the `start` command is printed' 'The batch has no file of its own: the queue is `run.json`'   'then `burhan autopilot push <run id>`, so finished work is on the remote if the session ends' 'The draft pull request is opened once for the whole run, at its end or when the owner asks, never per story.' 'A push that fails (no remote, no network, a refusal) leaves the story done: say so, go on with the next story and push again after it'   '7. **CI.** The agent waits for nothing: it never reads a pull request'"'"'s checks, never waits for CI and never parks a story on CI, and no command does.' 'CI was not measured: the kit does not read checks, and the owner looks at the pull request.' 'so run `burhan autopilot resume <run id>`: it only reads' '`resume` revives nothing: a stopped run, one past its deadline or at a limit stays ended' 'prints the `start` command for the owner to run for the stories not reached'; do
  check "phase file has: $needle" "$phase" has "$needle"
done
check "the phase file no longer lists the checks as a thing the report says nothing of" "$phase" lacks "(the pull request's checks, tokens, other platforms, any manual check)"
check "the phase file has no command that waits for CI" "$phase" lacks 'autopilot ci'
check "the story skill points at the batch template and at plan" "$(norm < kit/skills/shared/burhan-story/SKILL.md)" has 'ask it as one list from `.burhan/templates/autopilot-batch.md`, numbered across all its stories, run `burhan autopilot plan --stories <ids>` (read-only) for the warnings'
check "features: plan shows the batch first, read-only, with the warnings" "$feat" has '`burhan autopilot plan --stories <ids>` shows them first, read-only, with a WARNING on each architectural story or one that names a scope escalator'
check "features: the push after each finished story, the pull request at the end or when asked" "$feat" has 'after each finished story, so finished work is on the remote if the session ends, and opens one draft pull request with `burhan autopilot pr` at the end of the run or when you ask'
check "features: resume reads and revives nothing" "$feat" has '`burhan autopilot resume <run id>` reads an interrupted run, its item files and git'
check "features: CI is not measured and the agent waits for none" "$feat" has 'neither is CI: the kit does not read checks and the agent waits for none, so you look at the pull request and tell the agent'
check "features: the old line that nothing resumes is gone" "$feat" lacks 'does not resume an interrupted run by itself'
echo "item 035: the run id says what the run is, and the report has a structure in the chat language"
check "phase file: the run id is the date, the stories and the owner" "$phase" has "Without \`--id\` the run id says what the run is: the local date, each story's number with the first words of its name, and the owner's name"
check "phase file: the report is in the chat language with local times" "$phase" has 'writes `report.md` in the chat language of the bindings (Arabic or English; story ids, commands and states stay in English), every time in local time with its zone named once'
check "phase file: the pull request description is always English" "$phase" has 'The description of the draft pull request is that report in English, whatever the chat language:'
check "phase file: report writes pr-body.md and the by-hand command reads it" "$phase" has '`autopilot report` writes it beside `report.md` as `pr-body.md`, and the by-hand `gh pr create` it gives after the kill switch or the deadline reads that file'
check "phase file: the terminal line of report is English" "$phase" has 'The line the command prints in the terminal is English too.'
check "features: the pull request description is always English" "$feat" has 'the pull request description is always English'
check "phase file: one section per story, its state from its files and git" "$phase" has 'Then one section per story: its state read from its item files and git'
check "phase file: what is wanted comes with exact commands" "$phase" has 'Then what is wanted from the owner, each with its exact command'
check "stage-story: the report is the one file in the chat language" "$(norm < kit/phases/stage-story.md)" has 'the final report of an autopilot run is the one file the kit writes in the chat language (phases/autopilot.md)'
check "features: the run id example" "$feat" has 'for example `2026-12-07-032-fix-agent-bypasses-034-token-savings-dev-dabour`'
check "features: the report in your chat language with local times" "$feat" has 'writes the report you read first, in your chat language (Arabic or English; the pull request description is always English) with local times'
check "configuration: the chat language sets the report language" "$(norm < docs/configuration.md)" has 'the final report of an autopilot run is written in it when it names Arabic (in English otherwise)'
check "configuration: pr-body.md and the CLI output stay English" "$(norm < docs/configuration.md)" has "that run's pull request description \`pr-body.md\` and the CLI output stay English"
check "features: report also writes an English pr-body.md" "$feat" has 'plus `pr-body.md`, an English pull request description you can pass to `gh pr create` when you open the pull request yourself; the summary line it prints is in English'
t_summary
