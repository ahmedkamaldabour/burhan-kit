import { emitClaude } from './emit.mjs';
import { saveAuditMark } from '../../core/store.mjs';
import { plainProject, prepareClaude, storeEnv } from './normalize.mjs';
/** Runs normalize -> core -> emit in-process, preserving the adapter's fail-open contract. */
export async function hookClaude(check, stdin, env, runCore) {
    try {
        if (!check)
            return '';
        const { event, mark, project, session } = prepareClaude(stdin, env);
        if (event === '')
            return '';
        const output = await runCore(check, event, env);
        // Audited now: the next Stop of this prompt starts after this one. Saved when the core returned; a gate that threw inside the core is
        // swallowed there (each gate fails open), so that part's audit for that gate is lost rather than repeated.
        if (mark !== null && check === 'turn-audit')
            saveAuditMark(plainProject(project), session, mark, storeEnv(plainProject(project), env));
        if (output === '')
            return '';
        const parsed = JSON.parse(event);
        const name = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed.event : '';
        return typeof name === 'string' ? emitClaude(name, output) : '';
    }
    catch {
        return '';
    }
}
