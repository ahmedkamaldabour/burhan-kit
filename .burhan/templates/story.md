# <Title>
> **Decision card** — approval is given on these lines; the rest of the file is the evidence behind them.
- **What changes:** <one or two lines, as the user will see it>
- **Route:** <feature|bug|investigation|change|refactor|release> / <spike|bounded|architectural|patch>
- **Files / areas:** <the main ones>
- **Risks:** <what could go wrong, and its cost>
- **Decisions needed from you:** <numbered one-line questions with lettered options and a marked recommendation, ending "reply like: 1a 2b"; or "none — approve as is">

- **Status:** Draft | Approved
- **Routing reason:** <one line — name any scope escalator that applies (WORKFLOW §3)>
- **Source:** <conversation / ticket / document>, <YYYY-MM-DD>
- **Parent:** <parent slug, or —> · **Answers for:** <parent AC IDs, or —> · **Depends on:** <sibling slugs, or —>
- **Escapes:** <slug of an item that passed QC whose defect this is (bugs), or —>
- **Baseline:** <Approved — <name> · YYYY-MM-DD | Waived — <name> · YYYY-MM-DD | n/a (greenfield)> — from `.burhan/PROJECT.md`; Approved or Waived only as the person decided, with the name they gave; `none (no PROJECT.md)` when the project has no PROJECT.md yet
- **Mode:** <step|auto — exactly one; default from WF_MODE_<TYPE>_<SCOPE>, else WF_MODE_DEFAULT; switch any time — phases/stage-build.md>

> Delete any section that does not apply — an absent section is never a violation.

## Job story
> As a <role>, I want to <action>, so that <benefit>.

## Acceptance criteria
Stable IDs — never renumbered or reused. Provenance: `request`, `source:<file>`, `Q-<n>`, or a section.

| ID | Criterion | Provenance |
|----|-----------|------------|
| AC-01 | | |

## Business rules

## Data dictionary
(only if the item introduces or changes fields or entities)

## Sources
Originals kept under `./sources/` (never edited). Inputs that could not be captured: what they
showed, and why they could not be kept.

## Open questions — one round
Ask them **all together, once**, numbered (Q-1, Q-2 …) — not spread across turns. A question
marked **material** blocks plan approval. In your message to the owner each one is a plain sentence with lettered options and a marked recommendation (phases/stage-story.md · Owner messages); this table is the record.

| ID | Category (business / architecture) | Material (yes / no) | Question | Answer |
|----|------|----|----------|--------|

## Decisions taken at approval
Ask these in the same round as the questions above, so the build does not stop to ask them later; the plan repeats the answers.

- **Who performs the real verification:** <the owner | the agent>
- **An out-of-scope finding becomes:** <a discovery the agent writes while the build goes on | a question to the owner at the end of the sub-unit>
- **An in-scope finding:** fixed at once, whatever its severity, without asking; the owner decides its row once, at the end.

## Codebase verification
Facts confirmed in the CURRENT code — cite file:line. Not assumptions.
- **Verified at commit:** <`git rev-parse --short HEAD` when these facts were checked>

## Proposed sub-units

| # | Area | Sub-unit |
|---|------|----------|
