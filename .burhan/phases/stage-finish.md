# Stage — verification, QC and close-out
> Part of the burhan working agreement (core: `.burhan/WORKFLOW.md`). **Read this when:** every sub-unit is reviewed and the item is complete.

## 6) Item-complete verification (when the route includes V)

Release routes verify **before** their review; every other route verifies after the sub-units are
reviewed. When the work is ready: **first ask whether the human performs the verification or wants the
agent to** (in `auto`, use the answer given at the start). If the agent does it, use the verification identity from WORKFLOW §1, check every acceptance
criterion, and record every run — failed ones included — in `reviews/<slug>-verification.md` from
`templates/verification.md`. Point the state file at the report (pointer only). Set the plan to
**Completed**. Then:
- Route includes **Q** → suggest `burhan:qc <slug>` (it runs the knowledge review and the
  close-out).
- No **Q** → if the route includes **K**, run the knowledge review now (.burhan/phases/memory.md: propose with evidence;
  the human promotes or rejects; or record "none"). Then the close-out (.burhan/phases/close-out.md) with state
  `Done (no QC)`.

**Reusing a full run.** One passing run of the full suite (`WF_FULL_TEST_REGEX`) after the last code edit is enough for verification, QC and the commit: run it again only if code or tests changed since (docs, CHANGELOG, ROADMAP and comments do not count). A QC confirmation round runs the tests of the changed areas, unless the fix lands outside the findings. `burhan guide` and `burhan evidence --item <slug>` print a `full run:` line that says whether such a run exists after the last code edit, and when; the ledger counts every edit of a code or test file (a comment too), so after a comment-only edit the line says no and the run may still be reused; the ledger cannot see a shell edit (`sed -i`, a script) or the current turn, so after one of those run the suite again through `burhan verify <slug> -- <command>` with a command `WF_FULL_TEST_REGEX` matches: its record is taken against the files as they are now, the line then says `yes` by that record (with the key empty it says `cannot tell`), and it still shows what the ledger said.

**A proof is recorded from the first sub-unit on.** `burhan verify` refuses an item before build (its story has no plan yet, or its plan is Draft or Approved): it records nothing and exits 2, because a pass then proves nothing was built. Move the plan to In progress with `burhan item set <slug> unit 1 in-progress` first.

Record any small unrequested tweak in the plan under "Out-of-scope changes".

**The final summary to the owner** has four parts and fits on one screen: done (what now works, in plain words), measured (each command and its result), not measured (what was assumed or could not be run), and what is wanted from the owner (the next decision, as a numbered question when it has options). A failure is stated in the first line, never left to the last.

**Escaped defects (counted by `burhan stats`).** A bug whose cause is an item that already passed QC
names it in the bug story's **Escapes** line. An item reopened after its QC PASS gets the date and the
reason in its plan's **Reopened after PASS** line.
