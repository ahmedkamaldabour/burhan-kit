/** Session start (also after compaction): re-inject the gates, filled from the config, and surface the
 *  state file's "Now" section (port of session-gates.sh). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { itemBlock, itemField, itemResolved, itemRoute, itemSlugs, stateNow } from './lib.mjs';
import { kitCommand, kitMissing, privateLauncher, realKitProbe } from './kit-command.mjs';
import { clearStateSnapshot, fingerprintSnapshot, forgetSkillMemory, linkedItem, safeId } from './store.mjs';
import { itemStage } from './item-read.mjs';
import { AUTOPILOT_DIR, liveRuns, OWNER_NAME, RUN_FILE } from './autopilot-run.mjs';
const STATE_LINES_MAX = 30;
const STATE_LINE_CHARS = 300;
// gates.txt is copied next to the entry at build time (dist/hooks/gates.txt).
const GATES = fileURLToPath(new URL('../gates.txt', import.meta.url));
/** fill(): every gate line, with {{KEY}} filled from WF_KEY; a line whose value is empty is dropped. */
function fill(v) {
    const lines = readFileSync(GATES, 'utf8').split('\n');
    lines.pop(); // `read` sees only complete lines
    const out = [];
    next: for (let line of lines) {
        for (const key of ['DOCS_DIR', 'STATE_FILE', 'CHECK_CMD', 'MODE', 'CHAT_LANGUAGE']) {
            if (line.includes(`{{${key}}}`)) {
                const val = v[key] ?? '';
                if (val === '')
                    continue next;
                line = line.split(`{{${key}}}`).join(val);
            }
        }
        out.push(line);
    }
    return out.join('\n');
}
/** One line when the kit command is not found without the network ('' when it is, and '' on any error: the hook fails open). The version comes from the
 *  stamp `init` wrote and goes into the line only when it looks like a version, so no file text is echoed. */
function kitLine(project, env) {
    try {
        let version = null;
        try {
            version = readFileSync(join(project, '.burhan/VERSION'), 'utf8').trim();
        }
        catch { /* no stamp: the command carries no version */ }
        if (version !== null && !/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(version))
            version = null;
        const cmd = kitMissing(project, realKitProbe(env), version);
        if (cmd === null)
            return '';
        const after = cmd.startsWith('npm i --prefix') ? `\`${privateLauncher(project, process.platform, true)}\` runs the private copy` : '`npx burhan-kit` runs the copy installed in the project';
        return `⚑ KIT COMMAND NOT FOUND: burhan is not installed in this project and is not on the PATH, so \`npx burhan-kit\` would download the package. That needs the network and may be blocked (a sandbox, an auto-mode check). This holds for every burhan command, the first-use setup too: do not install it yourself without the person's yes. Ask them to run \`${cmd}\` once in the project; after that ${after}.`;
    }
    catch {
        return '';
    }
}
/** One line for each of the first three live autopilot runs, made only of what the record's own checks passed: the id, the owner's plain name, the branch and a story id. Session start also runs after a compaction, so an agent that lost its context
 *  reads here that a run is live and where its record is, and continues from the files and not from memory. */
function autopilotLines(runs) {
    return runs.slice(0, 3).map((run) => {
        const done = run.stories.filter((s) => s.state !== 'pending').length;
        const current = run.stories.find((s) => s.state === 'pending')?.id ?? '';
        const by = OWNER_NAME.test(run.by) ? run.by : 'the owner';
        return `⚑ AUTOPILOT RUN ${run.id} is live: authorized by ${by}, branch ${run.branch}, ${done} of ${run.stories.length} stories finished, on ${current}. The record is ${AUTOPILOT_DIR}/${run.id}/${RUN_FILE}: read it (burhan autopilot resume ${run.id}) and continue the queue from it, not from memory. Approve only with --under autopilot:${run.id}; never merge, tag, publish or touch main (phases/autopilot.md).`;
    });
}
/** The first lines of `burhan guide <slug>` for the session's item (its stage, whether code edits are authorized, the next step), read from the item's files,
 *  so an agent that starts or lost its context in a compaction starts from them. [] when the item has no files or they cannot be read. */
function guideLines(project, docs, item, blockRoute) {
    try {
        if (docs === '' || !safeId(item))
            return []; // a slug that is not one plain path part names no folder to read
        const st = itemStage(project, docs, item, blockRoute);
        if (st === null)
            return [];
        const cut = (line) => Array.from(line).slice(0, STATE_LINE_CHARS).join('');
        return [`⚑ GUIDE for ${item} (the first lines of burhan guide ${item}; run it for the rest):\n${[`stage: ${st.stage}`, `code edits: ${st.authorized ? 'AUTHORIZED' : 'NOT authorized'} — ${st.why}`, `next: ${st.next}`].map(cut).join('\n')}`];
    }
    catch {
        return [];
    }
}
const isPlanOnly = (s) => /^[ \t\n\v\f\r]*plan[-_ ]?only[ \t\n\v\f\r]*$/i.test(s.replace(/[`*]/g, ''));
/** The chat language the bindings name (WF_CHAT_LANGUAGE), or '' when it is empty or is not a plain language name. The value reaches the agent's context every session, so only letters, spaces, hyphens and parentheses, 40 characters or fewer, pass. */
const chatLanguage = (value) => {
    const v = (value ?? '').trim();
    return /^[\p{L}][\p{L}\p{M} ()-]{0,39}$/u.test(v) ? v : '';
};
/** Session start (also after compaction): the session's private markers are reset, then the start text is returned. */
export const sessionGates = (ctx) => {
    const { cfg, project, ev, env } = ctx;
    const storeEnv = { ...env, ...cfg };
    clearStateSnapshot(project, ev.get('.session'), storeEnv);
    fingerprintSnapshot(project, ev.get('.session'), cfg.WF_STATE_FILE ?? '', storeEnv);
    if (ev.get('.source') === 'compact')
        forgetSkillMemory(project, ev.get('.session'), storeEnv);
    return sessionStartLines(ctx);
};
/** The session-start text for the project's state, read only: no marker is written, so `burhan footprint` measures the same text a session gets.
 *  The same state always gives the same bytes (no time, counter or random order), and the gates, which depend on the config only, come first. */
export function sessionStartLines({ cfg, project, ev, env }) {
    const out = [];
    const now = stateNow(project, cfg).split('\n').map((line) => Array.from(line).slice(0, STATE_LINE_CHARS).join('')).join('\n');
    const slugs = itemSlugs(now);
    const storeEnv = { ...env, ...cfg };
    const item = itemResolved(now, linkedItem(project, ev.get('.session'), slugs, storeEnv));
    const active = item ? itemBlock(now, item) : now;
    // Autonomy mode: the item's **Mode:**, else WF_MODE_<TYPE>_<SCOPE> for its route, else WF_MODE_DEFAULT,
    // else step — exactly step | auto, anything else is step.
    const route = itemRoute(active);
    const routeKey = route ? 'WF_MODE_' + route.replace(' / ', '_').toUpperCase() : '';
    const routeMode = routeKey ? cfg[routeKey] ?? '' : '';
    const modeVal = itemField(active, 'Mode');
    const dflt = cfg.WF_MODE_DEFAULT ?? '';
    let live = [];
    try {
        live = liveRuns(project);
    }
    catch { /* fail open: no run is read */ }
    let mode = modeVal || routeMode || dflt || 'step';
    // `autopilot` counts only as the item's own Mode while a live run names that item (phases/autopilot.md); any other place it is written, or no such run, reads as step and says so.
    let autopilotNote = '';
    if (mode === 'autopilot') {
        const named = item !== '' && modeVal === 'autopilot' && live.some((r) => r.stories.some((s) => s.id === item && s.state === 'pending'));
        if (!named) {
            mode = 'step';
            autopilotNote = '⚑ MODE autopilot is read as step: no live autopilot run names this item, or it is not written as this item\'s own Mode. Only the owner starts a run (burhan autopilot start); this session runs as step.';
        }
    }
    if (mode !== 'step' && mode !== 'auto' && mode !== 'autopilot')
        mode = 'step';
    let oldPlanOnly = '';
    for (const [name, val] of [["the item's Mode", modeVal], [routeKey, routeMode], ['WF_MODE_DEFAULT', dflt]]) {
        if (isPlanOnly(val)) {
            oldPlanOnly = `⚑ plan-only is no longer a mode (step | auto): the old value in ${name} is ignored; this session runs as ${mode}. To stop after the plan, say so — the item closes at Plan ready (.burhan/phases/stage-build.md · Modes).`;
            break;
        }
    }
    out.push(fill({ DOCS_DIR: cfg.WF_DOCS_DIR ?? '', STATE_FILE: cfg.WF_STATE_FILE ?? '', CHECK_CMD: cfg.WF_CHECK_CMD ?? '', MODE: mode, CHAT_LANGUAGE: chatLanguage(cfg.WF_CHAT_LANGUAGE) }));
    const kit = kitLine(project, env);
    if (kit !== '')
        out.push(kit);
    if (autopilotNote !== '')
        out.push(autopilotNote);
    out.push(...autopilotLines(live));
    if (cfg.WF_STACK_SETUP === 'pending')
        out.push("⚑ FIRST USE: burhan's project checks are not set up yet. Do this FIRST, whatever the person's first message says (a greeting too): run `" + kitCommand(project, realKitProbe(env), { absolute: true }) + " setup --stack` and follow it. That command only prints instructions and writes no file, so run it without asking and show the person the block it describes at once. Do not ask what they want to work on before it. When it finishes, go on to the project onboarding in this same session without stopping to ask (Claude Code: /burhan:onboard · Codex: follow .burhan/commands/onboard.md), then go on with their request.");
    if (oldPlanOnly)
        out.push(oldPlanOnly);
    if (slugs.length > 1 && item === '') {
        out.push(`⚑ ITEMS IN FLIGHT: ${slugs.join(', ')} — this session isn't linked to one yet — say which, or run /burhan:e2e <slug>.`);
    }
    else if (slugs.length > 1) {
        const shown = itemBlock(now, item).split('\n').map((l) => Array.from(l).slice(0, STATE_LINE_CHARS).join('')).join('\n');
        out.push(`⚑ CURRENT STATE (${cfg.WF_STATE_FILE} · Now · linked: ${item}):\n${shown}\n⚑ OTHER ITEMS: ${slugs.filter((s) => s !== item).join(', ')}`);
    }
    else if (now !== '') {
        const lines = now.split('\n').map((l) => Array.from(l).slice(0, STATE_LINE_CHARS).join(''));
        let shown = lines.slice(0, STATE_LINES_MAX).join('\n');
        if (lines.length > STATE_LINES_MAX)
            shown += `\n… truncated (${lines.length} lines) — read ${cfg.WF_STATE_FILE}`;
        out.push(`⚑ CURRENT STATE (${cfg.WF_STATE_FILE} · Now):\n${shown}`);
    }
    out.push(...guideLines(project, cfg.WF_DOCS_DIR ?? '', item, route));
    return out;
}
