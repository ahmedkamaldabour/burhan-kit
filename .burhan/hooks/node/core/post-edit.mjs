/** The after-edit hook entry (`post-edit-reminder`): the phase reminder, and the state-file list after the write. Two independent steps;
 *  each fails open on its own. */
import { postEditReminder } from './post-edit-reminder.mjs';
import { postStateWrite } from './state-write.mjs';
export const postEdit = async (ctx) => {
    const out = [];
    try {
        out.push(...(await postEditReminder(ctx)));
    }
    catch { /* fail open */ }
    try {
        out.push(...(await postStateWrite(ctx)));
    }
    catch { /* fail open */ }
    return out;
};
