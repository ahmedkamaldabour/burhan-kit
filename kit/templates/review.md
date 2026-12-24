# Review — <slug>
- **Contract:** 1
One file per item; one section per sub-unit, added as each sub-unit is reviewed. Size each section by
risk (phases/review.md): **short** when the sub-unit touches nothing matching `WF_SENSITIVE_REGEX` and
no scope escalator, **full** otherwise.

> Delete any section that does not apply — an absent section is never a violation.
> **For the owner:** your report opens with its counts, fixed already and need the owner's decision, in one plain line each; the main agent turns that into the owner's message (phases/stage-story.md · Owner messages).

## Sub-unit 1 — <name> · short | full
(a review group covers several sub-units: `## Sub-units 1–2 — <name> · short (group A)`; phases/review.md · Review groups)
- **Date:** YYYY-MM-DD · **Performed by:** <agent> · <model> · <exactly one: fresh subagent | other agent | human | same session>
- **Diff:** <commit range or "working tree">

**Short checklist** (delete for a full review):
- [ ] The diff matches the plan's sub-unit — nothing more
- [ ] Test written first; it failed, then passed — check the evidence ledger (`burhan evidence --item <slug>`), not memory; if it cannot show the sub-unit yet, leave this box open and write the stated order under **Limitations** (phases/review.md)
- [ ] Failure paths and edge cases of the change are handled
- [ ] No unrequested behaviour (or it is listed and accepted)
- [ ] No secrets, tokens or internal identifiers logged, returned or committed

**Full review** (sensitive or escalated): every item of `phases/review.md`; its findings go in the Findings table below, as a short review's do.

**Re-review after findings** (phases/review.md; delete when this is a first review):

| Finding (from the earlier review) | Closed / still open / replaced | Evidence (fix diff hunk, test) |
|---|---|---|

Every section, short or full, ends with its findings (phases/review.md · Findings are decided before the finish). Write one row each with `burhan finding add <slug> --in review:<N> --severity <Critical|Important|Minor> --text "<finding, file:line>"`; with none, write `burhan finding add <slug> --in review:<N> --none`, which puts the single line `No findings.` under the Findings heading below instead of the table. A section with neither is refused at the finish. You propose and recommend; the owner decides each row (`burhan finding decide`, with their name): never decide one yourself.

### Findings

| # | Severity | Finding (file:line) | Decision | Pointer or reason | Decided by |
|---|----------|---------------------|----------|-------------------|------------|

**Checks run:** exact commands and results (long output: a file under `reviews/evidence/`, phases/review.md). **Limitations:** what this review did not cover, and why.
