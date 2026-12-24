#!/usr/bin/env bash
# docs/configuration.md and the kit docs keep saying what the code does. The README contract lives in tests/readme.test.sh.
. "$(dirname "$0")/lib.sh"
cd "$T_ROOT" || exit 1

check "configuration documents the process skills and that WF_SKILLS is gone" "$(cat docs/configuration.md)" has '## Process skills'
check "configuration: no WF_SKILLS row" "$(cat docs/configuration.md)" lacks '| `WF_SKILLS` |'
check "configuration: no Superpowers install route" "$(cat docs/configuration.md)" lacks '/plugin install superpowers'
check "README: no Superpowers install step" "$(cat README.md)" lacks '/plugin install superpowers'
check "skills: the table names the six skills" "$(cat kit/phases/skills.md)" has '`burhan-story`'
check "skills: the kit's rules win over any other skill" "$(cat kit/phases/skills.md)" has "the kit's rules win over any other skill"
check "upgrading: the first section says WF_SKILLS is gone" "$(cat docs/upgrading.md)" has '`WF_SKILLS` is gone'

echo "project memory docs (project-scan-and-memory SU7)"
cfgdoc="$(cat docs/configuration.md)"
for phrase in '## Project memory' '`burhan inspect' '`burhan memory check' '`burhan memory status' '`burhan memory affected' \
  'npx burhan-kit memory check' 'Baseline: Approved — <name> · YYYY-MM-DD' '/burhan:onboard' '.burhan/commands/onboard.md' \
  'guidance, never a block' 'the hash covers the whole file' 'changed does not mean false' 'CRLF line endings count as LF' \
  'checks the shape of the Baseline line, not who wrote it' 'operational questions also see the reminder' \
  'more than 1,000 entries' 'never use `merge=union`' \
  'at most 5,000 entries and 1 second per turn' 'depth 12, 20,000 entries, 1,000 per folder, 10 s' \
  '`Memory status: Approved <date>` counts as Approved' 'renames list the old path too; untracked files are not included' \
  'Exempt: greenfield projects, the patch lane, read-only items' 'A fact without a hash is `unchecked`' \
  'resolve it by keeping each row' 'with the name the person gives' 'files over 64 MiB are `unchecked`' \
  'the project-memory warnings'; do
  check "configuration.md states: $phrase" "$cfgdoc" has "$phrase"
done

echo "first-use-fixes SU4: setup keys, doctor line, piped limit, ledger cleanup wording"
check "configuration: setup --set lists the three pattern keys" "$cfgdoc" has '[code=<re>] [test=<re>] [evidence=<re>]'
check "configuration: an empty value does not clear a pattern" "$cfgdoc" has 'an empty value does not clear'
check "configuration: doctor says when the code pattern is empty" "$cfgdoc" has 'WF_CODE_REGEX is empty'
check "configuration: a piped run records the last command's exit" "$cfgdoc" has "records the exit of its last command"
check "configuration: the Kit command row" "$cfgdoc" has 'Kit command'
check "enforcement: the ledger cleanup rule is the real one" "$(cat kit/phases/enforcement.md)" has 'holds only ledger files'
check "ledger cleanup: folders with session files stay until you delete them (enforcement, configuration, features, config example)" "$(cat kit/phases/enforcement.md docs/configuration.md docs/features.md kit/workflow.config.example | grep -c 'until you delete')" has '4'
echo "memory-refresh-noise: release files are tagged, and cited only when nothing else proves a fact"
check "memory phase: cite a release file only when nothing else proves the fact" "$(cat kit/phases/memory.md)" has 'only when nothing else proves the fact'
check "area template: cite a release file only when nothing else proves the fact" "$(cat kit/templates/context-area.md)" has 'only when nothing else proves the fact'
check "configuration: memory status tags a change through release files only" "$cfgdoc" has '(release file only)'
check "configuration: memory affected adds a line before the summary for release-file-only facts" "$cfgdoc" has 'an extra `of these, …` line before the summary'
check "configuration: the release files are matched by root path only" "$cfgdoc" has 'root path only'
check "features: memory status tags a change through release files only" "$(cat docs/features.md)" has '(release file only)'
check "enforcement: no blanket 30-day claim" "$(cat kit/phases/enforcement.md)" lacks 'pruned after 30 days'
check "enforcement: a piped run records the last command's exit" "$(cat kit/phases/enforcement.md)" has "exit of its last command"

echo "docs-catch-up-baseline: the docs list what the hooks flag and install"
enfdoc="$(cat kit/phases/enforcement.md)"
check "enforcement: turn-audit lists the BASELINE GATE" "$enfdoc" has 'BASELINE GATE'
check "configuration: turn-audit lists the BASELINE GATE" "$cfgdoc" has 'BASELINE GATE'
check "enforcement: the baseline reminder is outside the router's two lines" "$enfdoc" has 'separate baseline reminder'
check "configuration: the baseline reminder is outside the router's two lines" "$cfgdoc" has 'separate baseline reminder'
check "configuration: the file tree lists the onboard command" "$cfgdoc" has '{e2e,qc,onboard}.md'
check "configuration: the Claude commands bullet lists onboard" "$cfgdoc" has '`/burhan:qc`, `/burhan:onboard`'
check "configuration: a Claude Stop audits only what is new" "$cfgdoc" has 'only what is new since the previous Stop'

echo "ci-matrix-slim: the docs describe the three-job CI and what it no longer runs"
cidoc="$(cat docs/ci-and-windows.md)"
check "ci doc: one job per system on Node 24" "$cidoc" has 'one job per system, on Node 24'
check "ci doc: Node 22 is not run by CI" "$cidoc" has 'does not run Node 22'
check "ci doc: Windows with Git Bash is not run by CI" "$cidoc" has 'does not run Windows with Git Bash'
check "ci doc: no stale Windows Node 22 claim" "$cidoc" lacks 'with Node 22 and 24'
check "configuration: CI runs Node 24" "$cfgdoc" has 'CI runs Node 24'
check "configuration: no stale CI Node 22 and 24 claim" "$cfgdoc" lacks 'CI runs Node 22 and 24'

echo "v04-release: the upgrade from 0.3.0 is documented"
check "upgrading: a section for 0.3.0 installs" "$(cat docs/upgrading.md)" has '## Upgrading from 0.3.0'
check "upgrading: upgrade creates the empty state file when it is missing" "$(cat docs/upgrading.md)" has 'creates the empty state file'
check "upgrading: the hook entries are unchanged since 0.3.0" "$(cat docs/upgrading.md)" has 'byte-identical'
check "changelog: a 0.4.1 section" "$(cat CHANGELOG.md)" has '## 0.4.1 — 2026-10-23'
check "changelog: 0.4.1 says how to upgrade from 0.4.0" "$(cat CHANGELOG.md)" has '### Upgrading from 0.4.0'
check "changelog: 0.4.1 names the state file it creates" "$(cat CHANGELOG.md)" has 'creates the empty state file'
check "changelog: 0.4.1 says the first-use start was measured once" "$(cat CHANGELOG.md)" has 'measured once'
check "upgrading: a section for 0.4.0 installs" "$(cat docs/upgrading.md)" has '## Upgrading from 0.4.0'
check "roadmap: Done lists the 0.4.1 fixes" "$(cat ROADMAP.md)" has '(0.4.1)'
check "changelog: 0.4.0 says how to upgrade from 0.3.0" "$(cat CHANGELOG.md)" has '### Upgrading from 0.3.0'

echo "v050-release: the 0.5.0 notes"
check "changelog: a 0.5.0 section" "$(cat CHANGELOG.md)" has '## 0.5.0 — 2026-10-24'
check "changelog: 0.5.0 says how to upgrade from 0.4.1" "$(cat CHANGELOG.md)" has '### Upgrading from 0.4.1'
check "changelog: 0.5.0 names the sixth hook entry" "$(cat CHANGELOG.md)" has 'sixth hook entry'
check "changelog: 0.5.0 says what was not measured about the agent" "$(cat CHANGELOG.md)" has 'whether an agent in a real session follows'
check "changelog: 0.5.0 says saved sources raise no warning" "$(cat CHANGELOG.md)" has 'raises no state or status warning'
check "upgrading: a section for 0.4.1 installs" "$(cat docs/upgrading.md)" has '## Upgrading from 0.4.1'
check "upgrading: the 0.4.1 section names the sixth hook entry" "$(cat docs/upgrading.md)" has 'sixth hook entry'
check "roadmap: Done lists the 0.5.0 items" "$(cat ROADMAP.md)" has '(0.5.0)'

echo "v060-release: the 0.6.0 notes"
check "changelog: a 0.6.0 section" "$(cat CHANGELOG.md)" has '## 0.6.0 — 2026-10-27'
check "changelog: 0.6.0 says how to upgrade from 0.5.0" "$(cat CHANGELOG.md)" has '### Upgrading from 0.5.0'
check "changelog: 0.6.0 names the flag that lets a write through an outside link" "$(cat CHANGELOG.md)" has '`--allow-outside-links`'
check "changelog: 0.6.0 says the old flag name still works" "$(cat CHANGELOG.md)" has '`--allow-outside-settings` flag of 0.5.0 still works'
check "changelog: 0.6.0 says an echoed test command is no longer proof" "$(cat CHANGELOG.md)" has 'no longer passes as a test run'
check "changelog: 0.6.0 states the Windows limit of the outside-writes guard" "$(cat CHANGELOG.md)" has 'Windows reads `..` after a folder link'
check "changelog: 0.6.0 says what was not measured" "$(cat CHANGELOG.md)" has 'a live agent session on 0.6.0'
check "changelog: 0.6.0 says the upgrade adds no hook entry and leaves the hook files unchanged" "$(cat CHANGELOG.md)" has '`.claude/settings.json`, `.codex/hooks.json`, `workflow.config` and `bindings.md` byte-identical'
check "changelog: 0.6.0 says a second upgrade changes no file" "$(cat CHANGELOG.md)" has 'upgrade changes no file; `uninstall` removes only burhan'"'"'s entries'
check "changelog: 0.6.0 says what init does with an outside link" "$(cat CHANGELOG.md)" has 'refused by `init` (exit 2, nothing created, the outside file untouched)'
check "upgrading: a section for 0.5.0 installs" "$(cat docs/upgrading.md)" has '## Upgrading from 0.5.0'
check "upgrading: the 0.5.0 section names the outside-link refusal" "$(cat docs/upgrading.md)" has '`--allow-outside-links`'
check "roadmap: Done lists the 0.6.0 items" "$(cat ROADMAP.md)" has '(0.6.0)'

echo "docs-windows-paths: a Windows path with backslashes goes in single quotes"
check "configuration: a Windows path goes in single quotes" "$cfgdoc" has 'a path with backslashes goes in single quotes'
check "configuration: the single-quoted example" "$cfgdoc" has "WF_EVIDENCE_DIR='C:\\Users\\me\\ev'"
check "configuration: a double-quoted one is refused and ignored" "$cfgdoc" has 'in double quotes the line is refused and ignored'
check "ci and windows: a Windows path goes in single quotes" "$(cat docs/ci-and-windows.md)" has 'with backslashes in single quotes'

echo "multi-session-safety: two sessions on one state file, and when to run which tests"
check "stage-build: run the tests that relate to the part you changed" "$(cat kit/phases/stage-build.md)" has 'the tests that relate to the part you changed'
check "stage-build (modes and ④): run the tests that relate to the part you changed" "$(cat kit/phases/stage-build.md)" has 'the tests that relate to the part you changed'
check "plan template: run the tests that relate to the part you changed" "$(cat kit/templates/plan.md)" has 'the tests that relate to the part you changed'
check "stage-build: never the whole suite by default" "$(cat kit/phases/stage-build.md)" has 'never the whole suite'
check "enforcement: the removed-block check compares with the list before this session's own write" "$(cat kit/phases/enforcement.md)" has 'is not blamed on this session'
check "enforcement: the warning before a whole-file write" "$(cat kit/phases/enforcement.md)" has 'drops a block of another session'
check "enforcement: the list right after the last edit-tool write" "$(cat kit/phases/enforcement.md)" has 'right after its last write through an edit tool'
check "enforcement: a shell write in the turn reads the file at the turn end" "$(cat kit/phases/enforcement.md)" has 'the file at the turn end is used instead'
check "enforcement: a printf or echo redirection is seen" "$(cat kit/phases/enforcement.md)" has 'A `printf`/`echo`/`cat` redirection is seen like any `>` write'
check "configuration: the removal window" "$cfgdoc" has 'is not blamed on this one'
check "enforcement: the post-edit row says it saves the list" "$(cat kit/phases/enforcement.md)" has 'after a write of the state file, saves its `Now` list'
check "configuration: the post-edit row says it saves the list" "$cfgdoc" has 'after a write of the state file it also saves the Now list'
check "enforcement: a failed write or a shell redirection reads the file at the turn end" "$(cat kit/phases/enforcement.md)" has 'a write failed or was denied (no list is saved then)'
check "configuration: the shell caveat" "$cfgdoc" has 'the check reads the file at the turn end instead'
check "enforcement: 1>, &> and a pipeline heredoc are seen like any redirection" "$(cat kit/phases/enforcement.md)" has '`1>`, `&>`, `>|` and a heredoc in a pipeline are seen like any redirection'
check "enforcement: the gap before the post-edit hook reads the file" "$(cat kit/phases/enforcement.md)" has 'tens of milliseconds between this session'
check "enforcement: what is not seen" "$(cat kit/phases/enforcement.md)" has 'no baseline and no check'
check "configuration: the pre-write hook warns before a whole-file write of the state file" "$cfgdoc" has 'drops a block of another session'
check "configuration: what it does not see" "$cfgdoc" has '`cp`, `sed -i` or a script writing the state file is not seen'
check "configuration: an Edit gets the baseline and no warning before it" "$cfgdoc" has 'an `Edit` gets the Now list and the turn-end check but no warning before it'
check "enforcement: an Edit gets the baseline and no warning before it" "$(cat kit/phases/enforcement.md)" has 'takes the baseline and is checked at the turn end, but gets no warning'
check "stage-build (modes and ④): never the whole suite by default" "$(cat kit/phases/stage-build.md)" has 'never the whole suite'
check "plan template: never the whole suite by default" "$(cat kit/templates/plan.md)" has 'never the whole suite'
check "stage-build: the review step re-runs the tests of the part it fixed" "$(cat kit/phases/stage-build.md)" has 'the tests that relate to the part you fixed'

echo "evidence-honesty: what counts as evidence"
check "enforcement: an evidence pattern is tested on the commands a line runs, not on words that only appear in it" "$(cat kit/phases/enforcement.md)" has 'tested on the commands the line runs'
check "enforcement: echo, grep and a comment do not count" "$(cat kit/phases/enforcement.md)" has '`echo "npm test"`'
check "enforcement: a run with no recorded result is not a pass" "$(cat kit/phases/enforcement.md)" has 'run with no recorded result is not a pass'
check "configuration: WF_EVIDENCE_REGEX is matched per command with quoted text masked" "$cfgdoc" has 'quoted text is masked'
check "features: the ledger limit no longer says unknown counts as passing" "$(cat docs/features.md)" lacks 'an unknown result counts as passing evidence'
check "features: a Codex patch path is resolved against the session folder" "$(cat docs/features.md)" has 'resolved against the folder the session runs in'
check "roadmap: the Codex exit codes candidate is gone" "$(cat ROADMAP.md)" lacks 'Codex exit codes'

echo "outside-writes-guard: links that lead outside the project"
check "configuration: the rule covers every file the install writes" "$cfgdoc" has 'every file and folder the install writes'
check "configuration: the new flag name" "$cfgdoc" has '--allow-outside-links'
check "configuration: the old flag name still works" "$cfgdoc" has '`--allow-outside-settings` still works'
check "configuration: setup refuses the same way" "$cfgdoc" has 'setup` (the wizard, `--answers --apply` and `--set`) refuses the same way'
check "configuration: a link that stays inside the project needs nothing" "$cfgdoc" has 'a link whose real file stays inside the project'
check_eq "help: init, upgrade and the three setup forms list the new flag (exactly 5 lines)" "$(node dist/cli.js --help 2>&1 | grep -c -- '--allow-outside-links')" 5
check "upgrading: the new flag name" "$(cat docs/upgrading.md)" has '--allow-outside-links'
check "upgrading: the old hooks-only limit is gone" "$(cat docs/upgrading.md)" lacks 'still write through an outside link'
check "configuration: an apply refusal is an error, the dry run prints the OUTSIDE lines and exits 1" "$cfgdoc" has 'the dry run prints'

echo "release docs (release-pipeline SU4)"
reldoc="$(cat docs/releasing.md 2>/dev/null)"
check "releasing: the environment that holds the approval" "$reldoc" has '`npm-release`'
check "releasing: the workflow file npm trusted publishing is bound to" "$reldoc" has '`release.yml`'
check "releasing: what stays yours, the tag push" "$reldoc" has 'You push the tag'
check "releasing: no token is stored" "$reldoc" has 'No npm token is stored'
check "releasing: the environment is limited to v* tags" "$reldoc" has 'only `v*` tags'
check "releasing: Dependabot proposes the pin updates" "$reldoc" has 'Dependabot proposes the pin updates'
check "releasing: the trusted publisher must allow npm publish" "$reldoc" has 'Allow npm publish'
check "releasing: the first publish must happen before npm's validation deadline" "$reldoc" has 'Pending validation'
check "releasing: without the required reviewer the publish job runs with no pause" "$reldoc" has 'with no pause'
check "roadmap: Dependabot is no longer a candidate" "$(cat ROADMAP.md)" lacks 'a bot such as Dependabot could do it'
check "roadmap: the old pin candidate is gone" "$(cat ROADMAP.md)" lacks 'Pin GitHub Actions by commit SHA'

echo "release-hygiene: prereleases, the GitHub Release, the token rights, Dependabot, SECURITY.md"
check "releasing: the guard refuses a release without its CHANGELOG section" "$reldoc" has 'must have a section for it that is not empty'
check "releasing: a prerelease goes to next" "$reldoc" has 'goes to the npm dist-tag `next`'
check "releasing: latest is left as it is for a prerelease" "$reldoc" has '`latest` (what `npx burhan-kit` installs) is left as it is'
check "releasing: moving latest is a manual step" "$reldoc" has 'npm dist-tag add burhan-kit@<version> latest'
check "releasing: the old prerelease sentence is gone" "$reldoc" lacks 'is not supported yet'
check "releasing: the workflow writes the GitHub Release" "$reldoc" has 'The `github-release` job writes the GitHub Release'
check "releasing: the old by-hand Release step is gone" "$reldoc" lacks 'by hand as before (the workflow does not)'
check "releasing: an existing Release is never changed" "$reldoc" has 'a Release that already exists for the tag is never changed'
check "releasing: each job's token rights" "$reldoc" has '## Token rights'
check "releasing: the workflow ran for 0.8.0 and 0.8.1" "$reldoc" has 'v0.8.0 and v0.8.1'
check "releasing: the stale one-run claim is gone" "$reldoc" lacks 'It has not been run for any other tag yet'
check "releasing: the dist-tag script refuses a tarball holding package.json twice" "$reldoc" has 'a tarball holding `package/package.json` twice'
check "releasing: the dist-tag script refuses a tar size that is not an octal number" "$reldoc" has 'a tar header whose size is not an octal number'
sec="$(cat SECURITY.md 2>/dev/null)"
check "SECURITY.md: the private channel" "$sec" has 'private vulnerability reporting'
check "SECURITY.md: the advisory form" "$sec" has 'https://github.com/ahmedkamaldabour/burhan-kit/security/advisories/new'
check "SECURITY.md: no public issue" "$sec" has 'Do not open a public issue'
check "SECURITY.md: supported versions" "$sec" has 'the latest published minor version only'
check "SECURITY.md: the supported line is named by the dist-tag, not by a number" "$sec" has 'the minor of the version on the npm dist-tag `latest`'
check_eq "SECURITY.md: no version number that goes stale at the next minor" "$(grep -cE '[0-9]+\.[0-9]+\.(x|[0-9]+)' SECURITY.md 2>/dev/null)" "0"
check "SECURITY.md: next gets no fixes" "$sec" has 'published under the npm dist-tag `next`'
check "SECURITY.md: acknowledge within 7 days" "$sec" has 'within 7 days'
check "SECURITY.md: disclosure after the fix is on npm" "$sec" has 'after the fixed version is on npm'
check "SECURITY.md: stays out of the npm package" "$(cat package.json)" lacks '"SECURITY.md"'

echo "workflow-engine: the 0.7.0 notes, the upgrading page and the commands"
cl="$(cat CHANGELOG.md)"
check "changelog: a 0.7.0 section" "$cl" has '## 0.7.0 — 2026-10-27'
check "changelog: 0.7.0 says how to upgrade from 0.6.0" "$cl" has '### Upgrading from 0.6.0'
check "changelog: 0.7.0 says the checks stay off without the key" "$cl" has 'Without it the contract check, the stage check and the deviation check stay off'
check "changelog: 0.7.0 says init starts with the key on" "$cl" has 'a project made by `burhan init` starts with it on'
check "changelog: 0.7.0 says an old task is advice until it carries the marker" "$cl" has 'keeps working: its files are checked as advice only'
check "changelog: 0.7.0 says the stash advice is gone" "$cl" has 'no longer tells the agent to `git stash`'
check "changelog: 0.7.0 says when a Completed plan reopens" "$cl" has 'a Completed plan reopens only after a'
check "changelog: 0.7.0 says stated evidence is not proof" "$cl" has 'states what shows it, and the plan then says the evidence was stated, not proven'
check "changelog: 0.7.0 gives the Haiku trial and its size" "$cl" has 'Six trials with Haiku on one small task'
check "changelog: 0.7.0 says the gain is not a rescue" "$cl" has 'Not a rescue: the 0.6.0 kit did not reproduce the'
check "changelog: 0.7.0 says a command can be skipped and hooks only warn" "$cl" has 'A command can be skipped, and the hooks only warn'
check "changelog: 0.7.0 says the approval author cannot be known" "$cl" has 'The author of an approval cannot be known'
check "changelog: 0.7.0 says the trials are one small task with Haiku and Sonnet only" "$cl" has 'The trials are one small task, run with Haiku and Sonnet only'
check "changelog: 0.7.0 says the desktop PATH was not measured" "$cl" has 'a desktop app that starts with a short PATH was not'
check "upgrading: a section for 0.6.0 installs" "$(cat docs/upgrading.md)" has '## Upgrading from 0.6.0'
check "upgrading: the 0.6.0 section names the key that switches the checks on" "$(cat docs/upgrading.md)" has 'add `WF_ITEM_CONTRACT="on"` to `.burhan/workflow.config`'
check "changelog: 0.7.0 says placeholders are refused" "$cl" has "template word for word"

echo "artifact-diet: the notes, the features page, the upgrade note and the READMEs"
check "changelog: 0.7.0 holds the artifact-diet notes" "$cl" has '### A session reads fewer words of burhan'
check "changelog: 0.7.0 names the state compact command" "$cl" has 'burhan state compact'
check "changelog: 0.7.0 names the generated gate checklist" "$cl" has 'gate checklist is written from the route'
check "changelog: 0.7.0 names the stage files" "$cl" has 'stage-build.md'
check "changelog: 0.7.0 names the review evidence folder" "$cl" has 'reviews/evidence/'
check "package.json says 0.11.0 (the 0.11.0 release)" "$(cat package.json)" has '"version": "0.11.0"'
check "changelog: 0.11.0 has its dated section above 0.10.0" "$cl" has '## 0.11.0 — 2026-12-24'
check "changelog: 0.11.0 says item files are read strictly" "$cl" has '### Item files are read strictly'
check "changelog: 0.11.0 names the deviation link to a finding" "$cl" has '... --finding <n>` names the review finding'
check "changelog: 0.11.0 says a piped test run is result unknown" "$cl" has 'recorded in the evidence ledger as result unknown'
check "changelog: 0.11.0 names the closed agent bypasses" "$cl" has '### Fewer ways for an agent to act for you unseen'
check "changelog: 0.11.0 names burhan footprint" "$cl" has '### Fewer tokens, and `burhan footprint` to see them'
check "changelog: 0.11.0 names the autopilot run name and report" "$cl" has '### Autopilot runs get a readable name and a structured report'
check "changelog: 0.11.0 says the .gitignore block comes from shared files" "$cl" has '### The root `.gitignore` block comes from the files the team shares'
check "changelog: 0.11.0 says how to upgrade from 0.10.0" "$cl" has '### Upgrading from 0.10.0'
check "changelog: 0.11.0 says to run item check on open items" "$cl" has 'run `burhan item check <slug>`'
check "changelog: 0.10.0 has its dated section above 0.9.1" "$cl" has '## 0.10.0 — 2026-11-29'
check "changelog: 0.10.0 names the autopilot mode" "$cl" has '### Autopilot mode'
check "changelog: 0.10.0 says CI was not measured" "$cl" has 'CI was not measured'
check "changelog: 0.10.0 names the one standard for what the agent says" "$cl" has '### One standard for what the agent says to you'
check "changelog: 0.10.0 names the chat language key" "$cl" has '`WF_CHAT_LANGUAGE`'
check "changelog: 0.10.0 says the turn-end report is removed" "$cl" has '### The turn-end report of an agent-run decision is removed'
check "changelog: 0.10.0 names the install step" "$cl" has '### Installing the kit'
check "changelog: 0.10.0 says how to upgrade from 0.9.1" "$cl" has '### Upgrading from 0.9.1'
check "changelog: 0.9.1 has its dated section above 0.9.0" "$cl" has '## 0.9.1 — 2026-11-21'
check "changelog: 0.9.1 says the kit runs with no network" "$cl" has '### The kit runs with no network'
check "changelog: 0.9.1 says WF_SKILLS is removed" "$cl" has '`WF_SKILLS` is removed'
check "changelog: 0.9.1 says how to upgrade from 0.9.0" "$cl" has '### Upgrading from 0.9.0'
check "changelog: 0.9.1 says a block-less item's turn is recorded under no item" "$cl" has 'is recorded under no item'
check "changelog: 0.9.0 has its dated section above 0.8.1" "$cl" has '## 0.9.0 — 2026-11-11'
check "changelog: 0.9.0 says the findings gate covers every item" "$cl" has '### Review findings need your decision'
check "changelog: 0.9.0 says installed projects need upgrade --apply" "$cl" has 'Installed projects need `upgrade --apply`'
check "changelog: 0.8.0 has its dated section above 0.7.1" "$cl" has '## 0.8.0 — 2026-11-03'
check "changelog: 0.8.0 names burhan verify" "$cl" has '### `burhan verify` runs the proof and records it'
check "changelog: 0.8.0 says the new release jobs have not run on GitHub" "$cl" has 'have not run on GitHub yet'

echo "last-before-release: the guide names the skill, a full run is reused"
check "changelog: no Unreleased section is left" "$cl" lacks '## Unreleased'
check "changelog: 0.7.0 says the guide names the process skill" "$cl" has '`burhan guide` names the process skill'
check "changelog: 0.7.0 says nothing is printed without a skill set" "$cl" has 'prints nothing about skills when `WF_SKILLS` is empty or `none`'
check "changelog: 0.7.0 names the full run line" "$cl" has '`full run:` line'
check "changelog: 0.7.0 names the new key" "$cl" has '`WF_FULL_TEST_REGEX`'
check "changelog: 0.7.0 says a background run has no result" "$cl" has 'has no result in the ledger'
check "changelog: 0.7.0 says what the ledger cannot see" "$cl" has 'shell edit (`sed -i`, a script, a formatter)'
check "changelog: 0.7.0 says a hidden failure is not seen" "$cl" has 'npm test || true'
check "changelog: 0.7.0 says nothing blocks" "$cl" has 'Nothing blocks'
check "upgrading: no unreleased 0.7.0 section is left" "$(cat docs/upgrading.md)" lacks 'Upgrading from 0.7.0 (unreleased)'
check "upgrading: names the new key and the doctor warning" "$(cat docs/upgrading.md)" has 'WF_FULL_TEST_REGEX'
check "upgrading: says the skill line needs WF_SKILLS=superpowers" "$(cat docs/upgrading.md)" has 'WF_SKILLS=superpowers'
check "configuration: documents the key" "$(cat docs/configuration.md)" has '`WF_FULL_TEST_REGEX`'
check "configuration: says a background run never counts" "$(cat docs/configuration.md)" has 'a run started in the background never counts'
check "features: names burhan state compact and says it is a dry run unless --apply" "$(cat docs/features.md)" has 'burhan state compact'
check "features: says a dry run unless --apply" "$(cat docs/features.md)" has 'a dry run unless'
check "upgrading: says item new writes the Gate checklist from the route" "$(cat docs/upgrading.md)" has '`item new` writes the Gate checklist from the route'
check "features: the finding commands are described" "$(cat docs/features.md)" has '`finding decide` writes your decision on it'
check "features: a turn that wrote only the files of an item with no block is recorded under no item" "$(cat docs/features.md)" has 'except a turn that wrote only the files of an item with no block'
check "features: the findings gate applies to every task" "$(cat docs/features.md)" has 'The findings gate applies to every task: `item finish` refuses while a finding of its sub-unit reviews has no decision'
check "features: no task is exempt from the findings gate" "$(cat docs/features.md)" lacks 'an older task is not gated'
check "upgrading: no task is exempt from the findings gate" "$(cat docs/upgrading.md)" lacks 'is not gated'
check "features: deviation add --apply records an applied row, never an approved one" "$(cat docs/features.md)" has 'as `applied` and never as `approved`, and `guide` and `item finish` list it for you'
check "features: an applied deviation is the agent's own claim, and nothing checks it" "$(cat docs/features.md)" has "An \`applied\` deviation is the agent's own claim that no decision was needed: nothing checks it"
check "upgrading: a new task asks for the owner's decision on every review finding" "$(cat docs/upgrading.md)" has "so \`item finish\` asks for the owner's decision on every review finding"
check "README: the commands row names state compact" "$(cat README.md)" has 'state compact'
check "README.ar: the commands row names state compact" "$(cat README.ar.md)" has 'state compact'
check "changelog: 0.7.0 says item set does not complete a plan" "$cl" has "is refused: a plan is completed by"
check "changelog: 0.7.0 says the deviation check is a heuristic" "$cl" has "The deviation check is a heuristic"
check "releasing: the workflow ran for v0.6.0" "$(cat docs/releasing.md)" has "ran end to end for v0.6.0"
check "changelog: 0.7.0 says the size limits are gone" "$cl" has "The word and line limits are gone"
check "changelog: 0.7.0 says a failing step stops the work" "$cl" has "means stop"
check "changelog: 0.7.0 says burhan has no effort setting" "$cl" has "burhan has no effort setting"
check "roadmap: Done lists the 0.7.0 items" "$(cat ROADMAP.md)" has '(0.7.0)'
check "features: a section for the task-file commands" "$(cat docs/features.md)" has '### Commands that own the task files'
check "configuration: the item contract key is documented" "$cfgdoc" has '`WF_ITEM_CONTRACT`'
check "stage-plan: a section says the commands own the item files" "$(cat kit/phases/stage-plan.md)" has '## The commands own the item files'
check "configuration: a section on choosing a model per role" "$cfgdoc" has '## Choosing a model for each role (optional)'
check "configuration: leaving the model keys empty changes nothing" "$cfgdoc" has 'Leave them empty and nothing changes'
check "configuration: the user can ask their agent to set them for the project" "$cfgdoc" has 'ask your agent to set them for the project'
check "configuration: effort is not a burhan setting" "$cfgdoc" has 'burhan has no effort setting'
check "SETUP: the agent mentions the model choice once, as an option" "$(cat kit/SETUP.md)" has 'mention once that a model can be chosen for each role'

check "SETUP: sensitive= takes plain paths, not patterns" "$(cat kit/SETUP.md)" has 'takes plain paths'
check "SETUP: the anchors sentence names the three pattern keys" "$(cat kit/SETUP.md)" has 'keep the anchors of `WF_CODE_REGEX`, `WF_TEST_REGEX` and `WF_EVIDENCE_REGEX`'
check "configuration: setup refuses a sensitive path written as a pattern" "$cfgdoc" has 'a value that starts with `^`, ends with `$` or contains `.*` is refused'
check "configuration: setup says how many files each pattern matches" "$cfgdoc" has 'how many project files each pattern matches'
check "enforcement: the start-up list and the commands' refusals, and what they do not stop" "$(cat kit/phases/enforcement.md)" has 'What holds an agent that never reads a hook'
check "configuration: the match counts need a git checkout" "$cfgdoc" has 'the counts need a git checkout and are left out without one'
check "configuration: doctor warns when a pattern matches no file" "$cfgdoc" has 'it also warns when `WF_CODE_REGEX`, `WF_TEST_REGEX` or `WF_SENSITIVE_REGEX` is set but matches no file'
check "configuration: burhan verify row says what a record proves and what it does not" "$cfgdoc" has 'A record shows that a command ran and how it ended, not that it tests the right thing'
check "enforcement: burhan verify and what a record does not prove" "$(cat kit/phases/enforcement.md)" has '`burhan verify <slug> -- <command>` runs the proof itself'
check "README: burhan verify in Proof" "$(cat README.md)" has '`burhan verify <slug> -- <command>` runs a proof command itself'
check "README.ar: burhan verify in Proof" "$(cat README.ar.md)" has '`burhan verify <slug> -- <command>` بيشغّل أمر الإثبات بنفسه'
check "configuration: commands find the project from a subfolder" "$cfgdoc" has 'Every command except `init` works on the project that holds the folder it runs in'
check "README: commands find the project from any subfolder" "$(cat README.md)" has 'Every command except `init` finds the project from any subfolder, as git does'
check "README: the old run-doctor-from-the-root advice is gone" "$(cat README.md)" lacks 'from a subfolder it says burhan is not installed'
check "README.ar: commands find the project from any subfolder" "$(cat README.ar.md)" has 'كل command ما عدا `init` بيلاقي المشروع من أي مجلد فرعي زي git'
check "configuration: a missing or file [dir] is refused, not walked up from" "$cfgdoc" has 'A `[dir]` that does not exist, or a file, is not walked up from'
check "configuration: a nested install is made with init, not setup" "$cfgdoc" has '`setup` walks up too, so a nested install inside an installed project is made with `init <dir>`'

echo "evidence-honesty-verify-records"
check "configuration: the full run line reads the item records, a record that counts decides" "$cfgdoc" has 'ecord that counts decides, the line says `by burhan verify record`'
check "configuration: an empty WF_EVIDENCE_REGEX makes the proof stated, not proven" "$cfgdoc" has 'the plan then says the proof was stated, not proven'

check "configuration: a ledger time is the end of the turn" "$cfgdoc" has 'each record carries the time the turn ended, not the time of the step'
check "README: a project without hooks states a proof with --evidence" "$(cat README.md)" has 'or states one with `--evidence`'
check "README.ar: a project without hooks states a proof with --evidence" "$(cat README.ar.md)" has 'بياخد إثبات مسجّل'
check "README.ar: a project without hooks says it states a proof with --evidence" "$(cat README.ar.md)" has 'أو يذكر إثبات بـ `--evidence`'
check "configuration: a failed record decides no even when a later ledger run passed" "$cfgdoc" has 'even when the ledger shows a later passing full run'
check "configuration: a record in an item folder that leads outside the project is not read" "$cfgdoc" has 'one that is a link leading outside is not read'
check "configuration: the finding limits left on purpose are named" "$cfgdoc" has 'has three limits that were left on purpose'
check "configuration: the --by name filter limit is named" "$cfgdoc" has 'starts with a model or tool word'
check "features: item new numbers the folder <docs>/NNN-slug/ and a command takes the id, the number or the plain slug" "$(cat docs/features.md)" has '<docs>/NNN-slug/'
check "features: every command takes the id, the number or the plain slug and refuses a shared number" "$(cat docs/features.md)" has 'every command takes the id, the number or the plain slug, and refuses one that two items share'
check "features: the index example shows the number as #003 · slugify" "$(cat docs/features.md)" has '[#003 · slugify](003-slugify/)'

echo "kit-command-and-full-run: the kit command, the requirements and the full= key"
check "configuration: burhan means the project's kit command" "$cfgdoc" has "\`burhan\` means the project's kit command"
check "configuration: the install commands" "$cfgdoc" has 'npm i -D burhan-kit'
check "configuration: init and setup install the kit once, before any file" "$cfgdoc" has 'install the kit once, before they write any file'
check "configuration: setup --set lists full=" "$cfgdoc" has '[evidence=<re>] [full=<re>]'
check "configuration: setup --set full= saves the whole-suite pattern" "$cfgdoc" has "setup --set full='^<command>\$'"

echo "close-out-gate-tick: state close ticks the plan's Close-out box"
check "features: state close ticks the Close-out box of the task's plan" "$(cat docs/features.md)" has 'then ticks the Close-out box of the task'

echo "cli-agent-guesses: --help for every command, item list"
check "configuration: every command answers --help" "$cfgdoc" has 'Every command answers `--help`'
check "configuration: the item list row" "$cfgdoc" has '| `burhan item list [dir] [--docs <path>]` |'
check "features: item list and --help are described" "$(cat docs/features.md)" has '`item list` prints one line per task'

echo "old-items-legacy-state: the index lists items only, and Legacy is folded"
check "features: Legacy is folded under an N old items block" "$(cat docs/features.md)" has 'shows `Legacy` and is folded with the other old items under one "N old items" block'
check "configuration: a folder with no item file is not an item" "$cfgdoc" has 'a folder without a story, plan or findings file is not an item'
check "configuration: stats reads the same folders as status" "$cfgdoc" has 'Items (the same folders as `status`) per route'
check "configuration: verify refuses an item before build and records nothing" "$cfgdoc" has 'is refused with the stage named and nothing recorded'

check "features: approve story retires the intake line" "$(cat docs/features.md)" has '`approve story` also replaces the intake line of the task'"'"'s block'

echo "cli-agent-guesses: item close, the Already satisfied outcome, the changed wording"
check "configuration: the item close row" "$cfgdoc" has '| `burhan item close <slug> --already-satisfied <reason> --by <owner name>` |'
check "configuration: changed says it compares files only" "$cfgdoc" has 'it compares files only and cannot tell whether a fact was right when it was written'
check "features: item close is described" "$(cat docs/features.md)" has '`item close <slug> --already-satisfied "<reason>" --by <your name>` closes a task'
check "features: the outcome list names Already satisfied" "$(cat docs/features.md)" has '`Superseded` or `Already satisfied`'
check "the docs index template lists the new state" "$(cat kit/templates/docs-index.md)" has '· Superseded · Already satisfied'

echo "token cost (034 AC-07): text only, no setting written"
for phrase in '## What burhan costs in tokens' '`burhan footprint`' 'CLAUDE_AUTOCOMPACT_PCT_OVERRIDE' 'CLAUDE_CODE_AUTO_COMPACT_WINDOW' 'CLAUDE_CODE_SUBAGENT_MODEL' \
  '`/usage`' 'Prompt cache (main)' 'for independence, not to save tokens' 'run by a command' 'burhan writes none of the settings below'; do
  check "configuration.md states: $phrase" "$cfgdoc" has "$phrase"
done
check_eq "no kit or CLI file sets a Claude Code variable for compaction or the subagent model" "$(grep -rlE 'CLAUDE_AUTOCOMPACT_PCT_OVERRIDE|CLAUDE_CODE_AUTO_COMPACT_WINDOW|CLAUDE_CODE_SUBAGENT_MODEL' src kit 2>/dev/null)" ""

t_summary
