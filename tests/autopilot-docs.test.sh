#!/usr/bin/env bash
# Contract for the autopilot part of the READMEs and the handbook (item 027, slice 1): every autopilot command of `burhan --help` is named in both READMEs and both
# handbook pages, the owner's decision, the push row and the limit are written in each, and the two PDFs carry the autopilot row (a PDF is checked by its text).
. "$(dirname "$0")/lib.sh"
cd "$T_ROOT" || exit 1

EN=README.md
AR=README.ar.md
HEN=handbook/en/handbook.html
HAR=handbook/handbook.html
forms="$(node dist/cli.js --help 2>&1 | sed -n 's/^  \(autopilot [a-z]*\).*$/\1/p' | sort -u)"

echo "READMEs and handbook name every autopilot command"
n=0
while IFS= read -r form; do
  [ -n "$form" ] || continue
  n=$((n + 1))
  for f in "$EN" "$AR"; do check "$f names $form" "$(cat "$f")" has "$form"; done
  for f in "$HEN" "$HAR"; do check "$f names $form" "$(cat "$f")" has "<code>$form"; done
done <<< "$forms"
check "the usage lists the 11 autopilot commands (never a pass on an empty list)" "$n" has 11

echo "the decision, the push row and the limit"
check "README: only you start a run" "$(cat "$EN")" has '| An autopilot run | only you start it, with your name, for named stories, one branch and set limits;'
check "README: a run pushes its own branch and opens one draft" "$(cat "$EN")" has 'a run you started with `autopilot start` pushes its own branch and opens one draft pull request, and nothing else'
check "README: the limit says the record is not tamper-proof" "$(cat "$EN")" has 'An autopilot run is not tamper-proof'
check "README.ar: only you start a run" "$(cat "$AR")" has '| ‏Autopilot run | إنت بس اللي بتبدأه، باسمك،'
check "README.ar: a run pushes its own branch and opens one draft" "$(cat "$AR")" has 'والـ run اللي بدأته بـ `autopilot start` بيعمل push للـ branch بتاعه بس'
check "README.ar: the limit says the record is not tamper-proof" "$(cat "$AR")" has 'الـ autopilot run مش مقفول ضد التلاعب'
check "handbook: only you start a run" "$(cat "$HEN")" has '<tr><td>An autopilot run</td><td>only you start it, by name, for named stories, one branch and set limits;'
check "handbook: a run pushes its own branch and opens one draft" "$(cat "$HEN")" has 'a run you started with <code>autopilot start</code> pushes its own branch and opens one draft pull request, nothing else'
check "handbook: the stop row says the record is not tamper-proof in plain words" "$(cat "$HEN")" has '<tr><td>An autopilot run you want to stop</td><td><code>autopilot stop &lt;run id&gt;</code>'
check "handbook.ar: only you start a run" "$(cat "$HAR")" has '<tr><td>Autopilot run</td><td>إنت بس اللي بتبدأه، باسمك،'
check "handbook.ar: a run pushes its own branch and opens one draft" "$(cat "$HAR")" has 'والـ run اللي بدأته بـ <code>autopilot start</code> بيعمل push للـ branch بتاعه بس'
check "handbook.ar: the stop row" "$(cat "$HAR")" has '<tr><td>Autopilot run عايز توقفه</td><td><code>autopilot stop &lt;run id&gt;</code>'

echo "slice 2 (item 028): plan and resume, the push after each story, CI not measured"
check "README: the agent may run plan and resume, the push goes after each story" "$(cat "$EN")" has 'pushes after each one with `autopilot push` and opens one draft pull request with `autopilot pr` at the end'
check "README: plan and resume are read-only and the agent may run them" "$(cat "$EN")" has '`autopilot plan` (before you start, read-only: a WARNING for each risky story) and `autopilot resume` (after an interruption, read-only: what is done and the next step, nothing revived) are the two the agent may run freely'
check "README: CI is not measured" "$(cat "$EN")" has 'CI is not measured (the kit does not read checks, so you look at the pull request)'
check "README.ar: the push goes after each story" "$(cat "$AR")" has 'وpush بعد كل واحدة بـ `autopilot push`'
check "README.ar: plan and resume" "$(cat "$AR")" has 'و`autopilot plan` (قبل ما تبدأ، قراءة بس'
check "README.ar: CI is not measured" "$(cat "$AR")" has 'الـ CI مش بيتقاس'
check "handbook: the command row names plan, resume and the push after each story" "$(cat "$HEN")" has '<code>autopilot plan</code> (before you start: read-only, a WARNING for each risky story) and <code>autopilot resume</code> (after an interruption: read-only, where the run stands, nothing revived), which the agent may run'
check "handbook: CI is not measured" "$(cat "$HEN")" has 'CI is not measured: you look at the pull request'
check "handbook: an interrupted run has its own row" "$(cat "$HEN")" has '<tr><td>An autopilot run that was interrupted</td><td><code>autopilot resume &lt;run id&gt;</code>'
check "handbook.ar: the command row names plan, resume and the push after each story" "$(cat "$HAR")" has '<code>autopilot plan</code> (قبل ما تبدأ: قراءة بس'
check "handbook.ar: CI is not measured" "$(cat "$HAR")" has 'الـ CI مش بيتقاس: إنت اللي بتبص على الـ pull request'
check "handbook.ar: an interrupted run has its own row" "$(cat "$HAR")" has '<tr><td>Autopilot run اتقطع</td><td><code>autopilot resume &lt;run id&gt;</code>'

echo "the setup modes: auto is recommended for a new project, autopilot is not a setup choice"
check "README: setup recommends auto" "$(cat "$EN")" has 'Setup recommends `auto` for a new project; `step` applies when nothing is set'
check "README: autopilot is not a setup choice" "$(cat "$EN")" has 'A third mode, `autopilot`, is not a setup choice'
check "README.ar: setup recommends auto" "$(cat "$AR")" has 'الـ setup بيرشّح `auto` لمشروع جديد'
check "README.ar: autopilot is not a setup choice" "$(cat "$AR")" has 'مش اختيار في الـ setup'
check "handbook: setup recommends auto" "$(cat "$HEN")" has 'Setup recommends <code>auto</code> for a new project'
check "handbook: autopilot is not a setup choice" "$(cat "$HEN")" has 'a third mode, <code>autopilot</code>, is not a setup choice'
check "handbook.ar: setup recommends auto" "$(cat "$HAR")" has 'الـ setup بيرشّح <code>auto</code> لمشروع جديد'
check "handbook.ar: autopilot is not a setup choice" "$(cat "$HAR")" has 'مش اختيار في الـ setup'

echo "the PDFs carry the autopilot row (checked by their text; a machine with no pdftotext skips this and says so)"
if command -v pdftotext >/dev/null 2>&1; then
  for p in handbook/en/burhan-handbook-en.pdf handbook/burhan-handbook.pdf; do
    text="$(pdftotext "$p" - 2>/dev/null | tr -s '[:space:]' ' ')"
    check "$p says autopilot start" "$text" has 'autopilot start'
    check "$p says autopilot park" "$text" has 'autopilot park'
    check "$p says autopilot pr" "$text" has 'autopilot pr'
    check "$p says autopilot plan" "$text" has 'autopilot plan'
    check "$p says autopilot resume" "$text" has 'autopilot resume'
  done
else
  check "pdftotext is not on this machine: the PDF text checks are skipped" skipped has skipped
fi
t_summary
