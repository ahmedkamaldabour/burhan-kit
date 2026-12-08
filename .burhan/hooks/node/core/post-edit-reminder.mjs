/** After a file write/edit: a phase-specific nudge (port of post-edit-reminder.sh). Worded differently from
 *  the session-start and pre-commit gates on purpose. Silent for files that match no configured pattern. The test-first reminder comes with
 *  the first code edit of the session and item (a subagent gets its own first one), and again once after a compaction; the sensitive-path note comes every time. */
import { ereTest } from './ere.mjs';
import { relPath } from './lib.mjs';
import { sayOnce } from './skill-line.mjs';
/** The reminder after a code edit (not a test file); `burhan footprint` measures it. */
export const TEST_FIRST_REMINDER = 'Code changed — was the failing test written FIRST? If not, test-first was skipped: say so. Then run only the affected test file and the fast check.';
export const postEditReminder = (ctx) => {
    const { ev, cfg, project } = ctx;
    const out = [];
    const raw = ev.get('.file');
    if (raw === '')
        return out;
    const f = relPath(raw, project);
    const agent = ev.get('.agent_id');
    if (!ereTest(cfg.WF_TEST_REGEX ?? '', f) && ereTest(cfg.WF_CODE_REGEX ?? '', f) && sayOnce(ctx, `edit:test-first${agent === '' ? '' : `@${agent}`}`)) {
        out.push(TEST_FIRST_REMINDER);
    }
    if (ereTest(cfg.WF_SENSITIVE_REGEX ?? '', f) && (cfg.WF_SENSITIVE_NOTE ?? '') !== '')
        out.push(cfg.WF_SENSITIVE_NOTE);
    return out;
};
