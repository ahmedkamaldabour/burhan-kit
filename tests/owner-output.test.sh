#!/usr/bin/env bash
# The owner-facing output (item 025): the bulk record of findings is described, the owner-message standard is written once and every part points at it.
. "$(dirname "$0")/lib.sh"
cd "$T_ROOT" || exit 1
norm() { tr -s '[:space:]' ' '; }

echo "bulk record of findings — described in the docs and in the usage"
feat="$(norm < docs/features.md)"; cfg="$(norm < docs/configuration.md)"
check "features: several findings are answered with one finding decide" "$feat" has 'finding decide <slug> --said "<your words>" --by <your name> --entry'
check "features: a refused entry writes nothing and is named" "$feat" has 'a refused entry (an unknown or decided finding, a missing pointer, a Critical to be accepted) writes nothing and is named'
check "features: each row keeps your words" "$feat" has 'Each row keeps your words after its pointer'
check "configuration: the findings gate has three limits" "$cfg" has 'has three limits that were left on purpose'
check "configuration: --said stores the words the agent quotes" "$cfg" has 'stores the words the agent quotes as your answer in every row it writes'
check "configuration: the removed report is not described" "$cfg" lacks 'decision-wording memory'
check "usage: finding decide has the bulk form" "$(node dist/cli.js --help)" has 'finding decide <slug> --said'

echo "owner messages — the standard is written once and every part points at it"
core="$(norm < kit/WORKFLOW.md)"; story="$(norm < kit/phases/stage-story.md)"
check "AC-15: core has the checkpoint E" "$core" has '**E · Owner-facing output.** Questions are numbered, with lettered options, a marked recommendation and "reply like: 1a 2b"'
check "AC-15: core points at the standard" "$core" has 'The shapes: phases/stage-story.md · Owner messages.'
check "AC-15: the standard is a section of stage-story" "$story" has '## Owner messages'
for needle in 'in the chat language of the bindings' '"2 questions need you"' 'the recommended option marked with one line of why' 'End with the line "reply like: 1a 2b"' 'Counts first (fixed already, need the owner' 'Between sub-units, three to five lines' 'The final summary has four parts: done, measured, not measured' 'never the bare label' 'It never pastes the report, or the text a command printed, as its own message'; do
  check "AC-15: stage-story says: $needle" "$story" has "$needle"
done
echo "owner messages — no cap on the number of questions (item 028, owner 2026-11-26)"
check "AC-06: the cap sentence is gone from the question bullet" "$story" lacks 'About four to a message at most'
check "AC-06: ...and so is its reason" "$story" lacks 'more means the work is too big'
check "AC-06: the question bullet keeps discover-before-asking" "$story" has 'Ask every question the repository cannot answer, however many there are: what the repository can answer is settled from it first (core principle 1).'
check "AC-06: the question bullet keeps the second closing line" "$story" has 'and then "or: all recommendations"'
check_eq "AC-06: no kit, docs, README or source line states a cap of four questions to a message" "$(grep -rlE 'four to a message|about four questions|four questions to a message' kit docs README.md README.ar.md src 2>/dev/null)" ''
for f in kit/phases/stage-build.md kit/phases/stage-plan.md kit/templates/story.md kit/templates/plan.md kit/templates/review.md kit/templates/qc.md kit/templates/findings.md kit/agents/claude/burhan-planner.md; do
  check "AC-15: $f points at Owner messages" "$(norm < "$f")" has 'Owner messages'
done
for f in kit/phases/review.md kit/agents/claude/burhan-reviewer.md kit/skills/shared/burhan-review/SKILL.md; do
  check "AC-15: $f points at How the findings reach the owner" "$(norm < "$f")" has 'How the findings reach the owner'
done
check "AC-15: the review phase has the section" "$(norm < kit/phases/review.md)" has '## How the findings reach the owner'
for f in kit/phases/stage-finish.md kit/phases/close-out.md; do
  check "AC-15: $f has the final summary" "$(norm < "$f")" has 'The final summary to the owner'
done
check "AC-15: burhan-story states its part" "$(norm < kit/skills/shared/burhan-story/SKILL.md)" has 'Ask in the owner'"'"'s shape'
check "AC-15: burhan-plan states its part" "$(norm < kit/skills/shared/burhan-plan/SKILL.md)" has '"reply like: 1a 2b"'
check "AC-15: burhan-build states its part" "$(norm < kit/skills/shared/burhan-build/SKILL.md)" has 'Report between sub-units in three to five lines'
check "AC-15: burhan-debug states its part" "$(norm < kit/skills/shared/burhan-debug/SKILL.md)" has 'their chat language'
check "AC-15: burhan-done states its part" "$(norm < kit/skills/shared/burhan-done/SKILL.md)" has 'final summary in four parts'
gates="$(cat kit/hooks/core/gates.txt)"
check "AC-13: gates.txt has the owner-message rule" "$gates" has '• TALK TO THE OWNER:'
check "AC-13: gates.txt names the language only through the placeholder" "$gates" has '• CHAT LANGUAGE: talk to the owner in {{CHAT_LANGUAGE}};'
check "AC-13: gates.txt has the one reply line" "$gates" has 'a closing "reply like: 1a 2b" line'
bnd="$(cat kit/templates/bindings.md)"
check "AC-14: the bindings template has a docs-language row" "$bnd" has '| **Docs language** |'
check "AC-14: the bindings template has a chat-language row" "$bnd" has '| **Chat language** |'
check "AC-14: the chat-language row names its key" "$bnd" has '`WF_CHAT_LANGUAGE`'
check "AC-14: the old single row is gone" "$bnd" lacks 'Docs / content language'
check "AC-14: the config example has the key" "$(grep -E '^WF_CHAT_LANGUAGE=' kit/workflow.config.example)" has 'WF_CHAT_LANGUAGE='
check "AC-14: configuration.md describes the key" "$cfg" has '| `WF_CHAT_LANGUAGE` |'
check "AC-15: features has the section about how the agent talks" "$feat" has '### How the agent talks to you'
check "AC-15: features says the one shape" "$feat" has 'one shape for everything the agent says to you'
bad="$(grep -rhoE 'reply like: [^ ]+ [^ ]+' kit docs src/lib/finding.ts | grep -vE '^reply like: (1a 2b|1 fixed,)' | sort -u)"
check_eq "AC-16: every 'reply like' line has the one shape" "$bad" ''
n_reply="$(grep -rhoE 'reply like: ' kit docs src/lib/finding.ts | wc -l | tr -d ' ')"
check "AC-16: the shape appears in at least 10 places (now $n_reply)" "$([ "$n_reply" -ge 10 ] && echo yes)" has yes
text="$(cat kit/phases/*.md docs/features.md docs/upgrading.md | norm)"
check "2026-11-23: no kit or docs text promises a turn-end report of an agent-run decision" "$text" lacks 'as agent-run'
check "2026-11-23: no kit or docs text speaks of approval wording" "$text" lacks 'approval wording'
check "QC 2: the review phase says the agent records only the answer the owner gave" "$(norm < kit/phases/review.md)" has 'it records only the answer the owner gave'

t_summary
