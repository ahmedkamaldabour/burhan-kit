<!-- burhan:start -->
<!-- burhan:metadata version=0.10.0 sha256=2cecd365eac2a77dc82bf93fd0d7e579ccb81cfa5c7d0bba70e56c03b0746979 — managed by burhan; keep your own instructions outside this block; run `burhan upgrade` to update -->
## Working agreement (burhan)

This repository follows the burhan working agreement. This block only points to it;
it does not restate it. Project values live in `.burhan/bindings.md` (WORKFLOW §1) and
`.burhan/workflow.config`; personal overrides in `.burhan/local/` (git-ignored).

@.burhan/WORKFLOW.md
@.burhan/bindings.md

Before the first edit of code, tests or config, and before saying a task is done:

1. Run `burhan guide` (with the item's slug when Now holds several). It says the stage, whether code edits are allowed, and the next step. In every command here `burhan` stands for the kit command that `.burhan/bindings.md` names: `npx burhan-kit` runs the copy installed in the project, and a plain `burhan` works only where it is on the PATH.
2. When it names a process skill, run that skill before writing the file it names.
3. Edit code, tests or config only when it says AUTHORIZED. With no item, route one with `burhan item new`; for one obvious change with no escalator, state the routing line `patch — <reason>` and make it.
4. Change statuses, gates and approvals only through burhan commands, never by editing their lines. An approval is the owner's to give. Change your own block of the state file with `burhan state set` or `burhan state close`, not by editing the file. A hand edit is still possible and nothing stops it; the turn-end report may name some of them, not all.
5. Before you say a task is done, run its proof through `burhan verify <slug> -- <command>` (the command records the result), then `burhan item finish <slug>`.

At the start of every session, read the state file named in `.burhan/bindings.md` first.
<!-- burhan:end -->
