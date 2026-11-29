---
name: burhan-verify
description: Run this project's fast pre-commit check (burhan · WF_CHECK_CMD) and show its output. Use right before every commit.
---
<!-- managed by burhan — run `burhan upgrade` to update; copy under another name to customise -->

Run exactly this command from the project root. Show the command and its full output:

    npm run lint

- Exit status 0: report "verify: passed" with the output.
- Anything else: do not commit. Report the failure with its output, then fix it or ask.

This is the same check burhan's pre-commit hook runs (`WF_CHECK_CMD` in `.burhan/workflow.config`).
