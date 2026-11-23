# Stage — plan
> Part of the burhan working agreement (core: `.burhan/WORKFLOW.md`). **Read this when:** the story is approved (or the route has none) and you write the plan and the build spec.

## The plan step
- **Story approved (or no story on this route), no plan** → investigate the real code (cite file:line), re-verify the story's
  facts, then write `<slug>-implementation-plan.md` from `templates/plan.md` and `<slug>-build-spec.md` from
  `templates/build-spec.md` (read the real files and base every code block on them; list what you could not verify). An open *material*
  question blocks approval. **Present it and STOP for approval.**

```
  ③  PLAN   (P)  templates/plan.md and templates/build-spec.md — re-verify the story's facts against the CURRENT code
                 (what the story got wrong, with file:line), options + recommendation, rulings, the AC → test coverage, the
                 executor rules; the build spec holds, per sub-unit, the files, the complete test, the RED and GREEN commands
                 with their expected output, the complete code and the interfaces. An open material question blocks approval. A template placeholder left in the story, the plan or the build spec blocks it too (`approve` names it).
```

## The commands own the item files
Make and change an item's files with burhan's commands (the kit command in `.burhan/bindings.md`), so their shape is always the one the checks read:

| Step | Command |
|------|---------|
| start an item | `item new <slug> --type <t> --scope <s>`: the story, plan or findings from the templates with `**Contract:** 1`, and the item's block in Now |
| where am I, what next, may I edit code | `guide [slug]` |
| the owner approved a story, plan or QC | `approve story\|plan\|qc <slug> --by <owner's name>` (a plan is approved together with its build spec): only after the owner said yes in this conversation, never with your own name |
| a sub-unit moves on | `item set <slug> unit <N> in-progress\|implemented\|reviewed`: one rung at a time; Reviewed needs its review section |
| a gate is met | `gate tick <slug> <gate> [--evidence "…"]` |
| a review, QC or verification | `review add <slug> --kind review\|qc\|verification --by "<agent · model · context>"` (a review needs `--unit <N>`, a QC needs `--verdict`) |
| a step deviated from the plan | `deviation add <slug> --unit N --what … --where … --output …`: an open row in the plan's Deviations; the executor STOPS. The owner's decision: `deviation resolve <slug> <n> --approved\|--rejected --by <owner's name>` |
| the plan is done | `item finish <slug>`: every sub-unit Reviewed, the gates before Completed ticked, a passing proof after the last code edit (record it with `burhan verify <slug> -- <command>`) |
| anything looks off | `item check <slug>` names every fault |

Writing the prose of a story or plan by hand is normal. Creating a file by hand, or editing a status or a gate line by hand, is the fallback: with `WF_ITEM_CONTRACT=on` the turn-end audit flags a file you wrote directly that breaks the contract or was created by hand without `**Contract:** 1`, and code edited while `guide` says "NOT authorized". The commands refuse a wrong step and say why; they never replace the owner's decisions.

Findings: `burhan finding add <slug> --in review:<N>|qc[:<round>] --severity <S> --text "…"` (or `--none`) writes a finding's row; `burhan finding list <slug>` shows the open ones as one question; the owner's decision is `burhan finding decide <slug> <n> --fixed unit:N|deviation:N | --discovery <file> | --accepted "<reason>" --by <owner's name>`, and a Critical decided as a discovery also needs `--outside "<why this code is outside the item>"`; `burhan finding discover <slug> --by <owner's name>` opens a discovery for each finding without a decision (a Critical is never included). `burhan item finish` also needs every finding of the sub-unit reviews decided, and `approve qc` the findings of the QC report. The owner's answer on several findings is one command: `burhan finding decide <slug> --said "<the owner's words>" --by <owner name> --entry "<n> fixed unit:<N>"`, one `--entry` per finding (`"<n> discovery <file>"`, `"<n> accepted <reason>"`); it writes nothing when one entry is refused.

Deviations: `burhan deviation add <slug> --unit N --what … --where … --output …` records an open row (class B: the owner decides it with `deviation resolve`); with `--apply "<why no decision is needed>"` it records an `applied` row at once (class A: the agent fixes the problem and reports it; a reason of at least three words, no owner's name; `guide` and `item finish` list the row). The two classes are in `.burhan/phases/stage-build.md` · A problem found while building.

Traces: once a sub-unit has carried out an approved row, `burhan deviation done <slug> <n> --in unit:<N>` writes the sub-unit that carried it out in the row's `Carried out in` cell; only an approved row takes it, it carries no owner's name, and it is not overwritten. `burhan item finish` refuses a plan that has an approved row with no trace, and `burhan item check` reports one (`deviation-untraced`) once every sub-unit is Reviewed. The check reads only the form of the trace, `unit:<N>` with N a sub-unit of the plan: whether the change was really carried out is judged by the sub-unit reviewer and by the owner.

To see how a command is used, run `<command> --help`, or `<command> <sub> --help` for one subcommand: it only prints. To see every item with its state, run `item list`: one line per item (id, route, state), read-only. The owner closes an item the code already satisfies with `item close <slug> --already-satisfied "<reason>" --by <owner's name>`: the owner decides, so never your own name.

**The plan's card in the owner's shape.** The card asks its decisions as phases/stage-story.md · Owner messages says: numbered, with lettered options, the recommendation marked and a closing "reply like: 1a 2b" line. A design choice the owner does not need to make is a ruling in the plan, not a question.

## Sub-units

Plan the fewest sub-units that leave each one inside one scope: when two pieces cause no problem together they are one sub-unit, and a sub-unit never covers more than one scope. A piece is its own sub-unit only when at least one of the reasons below holds, and the plan says which in the sub-unit's line `- **Why separate:** A1`, `A2`, `A3` or a list such as `A1, A3`.

| Reason | The piece |
|--------|-----------|
| A1 | touches a path matching `WF_SENSITIVE_REGEX` or a scope escalator, so it needs its own full review |
| A2 | writes the owner's decision or a gate state (approve, finish, a gate) |
| A3 | has behaviour that its own RED and GREEN test proves, without a later sub-unit |

Everything else merges into its neighbour: docs, text, wiring and rules that follow code go into the last sub-unit that touches the same area. An item has at most 6 sub-units. A plan with more has the line `- **More than 6 because:** <reason>` in its Sub-unit breakdown, naming the A-reason of each sub-unit past the sixth, or the item is split into a parent and children (`phases/stage-story.md` · Decomposition). `burhan item check` reads these lines for their form only; whether a reason is true is for the owner to judge when approving the plan. A review group (`phases/review.md` · Review groups) shares one review, and each of its sub-units still needs its own reason.

## Re-validation by diff

The story's *Codebase verification* records **Verified at commit** (the sha at which its facts were
checked). Before the plan, and again before the first sub-unit, run `burhan changed --item <slug>`:
re-check only the facts whose files it lists, and write the list — or "no change since <sha>" — in the
plan. No sha, or a sha that is not a commit here → re-check every fact.
