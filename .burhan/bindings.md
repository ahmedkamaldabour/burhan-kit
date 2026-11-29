# Project bindings
The project-specific half of the working agreement (`.burhan/WORKFLOW.md` §1). Created once by
`burhan init` and **never overwritten** — upgrades keep it. Keep it consistent with
`.burhan/workflow.config`, its machine-readable twin. Mark anything not applicable with `—`.

| Binding | Value in this project | Config key |
|---|---|---|
| **Work-item source** | conversation with the owner; plans in `.internal/` | — |
| **Work-item vocabulary** | phase / item | — |
| **Work-item docs location** | `.internal/work/<slug>/` (git-ignored) | `WF_DOCS_DIR` |
| **Discovery location** | `.internal/discovery/` (git-ignored) | `WF_DISCOVERY_DIR` |
| **Live state file** | `.burhan/local/PROGRESS.md` (default) | `WF_STATE_FILE`, `WF_STATE_BUDGET` |
| **Work-item index** | *(generated — `<docs>/README.md`, written by the kit's status command; never hand-edited)* | — |
| **Kit command** | `node dist/cli.js` (this repo builds the kit) | — |
| **Discovery index** | *(default `<discovery>/README.md` — one line per discovery)* | — |
| **Project memory location** | *(PROJECT.md + context/ — phases/memory.md)* | — |
| **Fast check command** | `npm run lint` | `WF_CHECK_CMD` |
| **Test command** (single file / full) | single: `bash tests/<file>.test.sh` · full: `npm test` | — |
| **Run / preview command** | — | — |
| **Verification identity** | — | — |
| **What counts as code / tests** | see `WF_CODE_REGEX`, `WF_TEST_REGEX` | `WF_CODE_REGEX`, `WF_TEST_REGEX` |
| **Verification evidence** | `npm test`, `npm run lint`, `bash tests/…`, `node --test` | `WF_EVIDENCE_REGEX` |
| **Sensitive paths** | — | `WF_SENSITIVE_REGEX`, `WF_SENSITIVE_NOTE` |
| **Docs language** | English (repo) | — |
| **Chat language** | Egyptian Arabic | `WF_CHAT_LANGUAGE` |
| **Branching rule** | commit only after the a/b/c checkpoint; push only when the owner asks | — |

**Detect, don't assume.** If a binding is blank, infer it from the repo (manifests, scripts, CI
config, existing docs) and **state the inference before relying on it**. Never invent a command.
