/** Shared library for the core checks — ported from the 0.2 bash lib.sh.
 *  Contract (the black-box suites, tests/impl.sh): stdin is a normalized event; stdout is {"message":"…"} or nothing.
 *  Fail open: a check returns its findings; the entry prints them only at the very end, exit 0 always. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rawText, shellText } from './jq.mjs';
import { linkTarget } from './item-id.mjs';
const at = (root, path) => {
    let v = root;
    for (const k of path.split('.').filter(Boolean)) {
        if (v === null || typeof v !== 'object' || Array.isArray(v))
            return undefined;
        v = v[k];
    }
    return v;
};
/** $(…) drops trailing newlines. */
export const chomp = (s) => s.replace(/\n+$/, '');
/** The event on stdin, or null when it is empty or not a JSON object (the check then stays silent). */
export function parseEvent(stdin) {
    if (stdin === '')
        return null;
    let v;
    try {
        v = JSON.parse(stdin);
    }
    catch {
        return null;
    }
    if (v === null || typeof v !== 'object' || Array.isArray(v))
        return null;
    const raw = v;
    return {
        raw,
        get: (path) => shellText(at(raw, path)),
        list: (path) => { const x = at(raw, path); return Array.isArray(x) ? x.filter((i) => i !== null).map((i) => (i === false ? 'false' : rawText(i)).replaceAll('\u0000', '')) : []; },
    };
}
/** Windows (W3): backslashes are separators and the drive letter's case does not matter, so a payload path and the
 *  project path compare as plain `/` strings. */
function windowsForm(p, project) {
    p = p.replace(/\\/g, '/');
    project = project.replace(/\\/g, '/');
    const drive = /^[A-Za-z]:/;
    if (drive.test(p) && drive.test(project) && p[0].toLowerCase() === project[0].toLowerCase())
        p = project[0] + p.slice(1);
    return [p, project];
}
/** The ledger's file name: `file` without the project prefix, otherwise as sent (no normalisation, like the Bash
 *  ledger). On Windows both are first put in `/` form (W3) — so an edit inside the project is recorded relative to it,
 *  and a path outside it comes back with `/` separators. */
export function stripProject(file, project, win = process.platform === 'win32') {
    if (win)
        [file, project] = windowsForm(file, project);
    return file.startsWith(project + '/') ? file.slice(project.length + 1) : file;
}
/** wf_rel_stream: a project-relative, lexically normalised path. "." and empty segments go, ".." pops a real
 *  directory, a leading ".." stays (outside never looks inside). On Windows (W3) backslashes are separators
 *  and the drive letter's case does not matter. */
export function relPath(p, project, win = process.platform === 'win32') {
    if (win)
        [p, project] = windowsForm(p, project);
    if (project !== '' && p.startsWith(project + '/'))
        p = p.slice(project.length + 1);
    const abs = p.startsWith('/');
    const st = [];
    for (const s of p.split('/')) {
        if (s === '' || s === '.')
            continue;
        if (s === '..' && st.length > 0 && st[st.length - 1] !== '..') {
            st.pop();
            continue;
        }
        if (s === '..' && abs)
            continue;
        st.push(s);
    }
    return (abs ? '/' : '') + st.join('/');
}
/** The "## Now" section of a state file's text ('' if absent). */
export function nowSection(text) {
    const lines = text.split('\n');
    if (lines[lines.length - 1] === '')
        lines.pop();
    const out = [];
    let on = false;
    for (const l of lines) {
        if (l.startsWith('## ')) {
            if (on)
                break;
            if (/^## Now[ \t\r\v\f]*$/.test(l)) {
                on = true;
                continue;
            }
        }
        if (on)
            out.push(l);
    }
    return chomp(out.join('\n'));
}
/** wf_state_now: the "## Now" section of the state file ('' if absent). */
export function stateNow(project, cfg) {
    let text;
    try {
        text = readFileSync(join(project, cfg.WF_STATE_FILE ?? ''), 'utf8');
    }
    catch {
        return '';
    }
    return nowSection(text);
}
// glibc [[:space:]] under a UTF-8 locale (not JS \s: NBSP and U+FEFF are no space there).
const SP = '\\t\\n\\v\\f\\r \\u1680\\u2000-\\u2006\\u2008-\\u200a\\u2028\\u2029\\u205f\\u3000';
const SLUG_HEADING = new RegExp(`^###[${SP}]+[^<${SP}#]`, 'u');
/** Every real item heading in Now, in order. */
export function itemSlugs(now) {
    const out = [];
    for (const l of now.split('\n')) {
        const m = new RegExp(`^###[${SP}]+([^${SP}#<][^${SP}]*)`, 'u').exec(l);
        if (m)
            out.push(m[1]);
    }
    return out;
}
/** Select a live per-session link, else the only item; multi-item unlinked sessions have no item. */
export function itemResolved(now, linked) {
    const slugs = itemSlugs(now);
    if (slugs.includes(linked))
        return linked;
    return slugs.length === 1 ? slugs[0] : '';
}
/** Where one turn's record (the evidence ledger, the skill memory) is filed. A live per-session link always wins and several blocks with
 *  no link have no item, exactly as in `itemResolved`. With exactly one block and no live link `itemResolved` falls back to that block;
 *  this keeps that fallback except for a turn whose written files are ALL under `<docs>/<folder>/` with no folder naming the block: that
 *  turn worked on an item that has no block, so it is filed under no item. A file outside `<docs>/`, a file directly in `<docs>/`
 *  (the index) and a file of the block's own folder keep the fallback. A folder names the block as `burhan use` does (`linkTarget`):
 *  the full id, the number or the plain slug. `files` are project-relative; `docs` is `WF_DOCS_DIR` ('' = unknown: the fallback stays). */
export function itemForTurn(now, linked, files, docs) {
    const slugs = itemSlugs(now);
    const chosen = itemResolved(now, linked);
    if (slugs.length !== 1 || slugs.includes(linked) || docs === '' || files.length === 0)
        return chosen;
    const block = slugs[0];
    for (const file of files) {
        if (!file.startsWith(`${docs}/`))
            return chosen;
        const parts = file.slice(docs.length + 1).split('/', 2);
        if (parts.length < 2 || parts[0] === '')
            return chosen;
        if (linkTarget(parts[0], slugs) === block)
            return chosen;
    }
    return '';
}
/** The project-relative files a turn edited: its `edit` steps (the ledger's own source); a turn with no steps at all falls back to its
 *  created and edited files, as the turn-end link does. Shell writes are not read. */
export function turnEditFiles(ctx) {
    const turn = ctx.ev.raw.turn;
    const t = turn !== null && typeof turn === 'object' && !Array.isArray(turn) ? turn : {};
    const steps = Array.isArray(t.steps) ? t.steps : [];
    if (steps.length === 0)
        return [...ctx.ev.list('.turn.files_created'), ...ctx.ev.list('.turn.files_edited')].map((file) => relPath(file, ctx.project)).filter(Boolean);
    const out = [];
    for (const raw of steps) {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
            continue;
        const step = raw;
        if (step.kind === 'edit' && typeof step.file === 'string' && step.file !== '') {
            const file = relPath(step.file, ctx.project);
            if (file !== '')
                out.push(file);
        }
    }
    return out;
}
/** wf_item_now without a session link: retained for callers that inspect a bare Now block. */
export function itemNow(now) {
    return itemResolved(now, '');
}
/** wf_item_block: the item in flight — its heading up to the next item or template heading ("####" stays
 *  inside); with no slug heading, the whole Now. */
export function itemBlock(now, selected = itemNow(now)) {
    if (selected === '')
        return itemSlugs(now).length === 0 ? now : '';
    let n = 0;
    const out = [];
    for (const l of now.split('\n')) {
        if (SLUG_HEADING.test(l)) {
            const slug = new RegExp(`^###[${SP}]+([^${SP}#<][^${SP}]*)`, 'u').exec(l)?.[1] ?? '';
            n = slug === selected ? 1 : 2;
        }
        else if (new RegExp(`^###([${SP}]|$)`, 'u').test(l) && n >= 1)
            n = 2;
        if (n === 1)
            out.push(l);
    }
    return out.join('\n');
}
/** wf_item_field: the value of the item's "**Label:**" field — it opens a list line or follows " · ", and
 *  runs to the next " · " or the end of the line (trimmed). Only the first occurrence counts; a "<…>"
 *  placeholder is no value. */
export function itemField(now, label) {
    const L = `**${label}:**`;
    for (const raw of itemBlock(now).split('\n')) {
        const line = raw.replace(/^[ \t\r\v\f]*[-*][ \t\r\v\f]+/, '');
        for (let p of line.split(' · ')) {
            p = p.replace(/^[ \t\r\v\f]+/, '');
            if (p.startsWith(L)) {
                const v = p.slice(L.length).replace(/^[ \t\r\v\f]+|[ \t\r\v\f]+$/g, '');
                return v.startsWith('<') ? '' : v;
            }
        }
    }
    return '';
}
const ROUTE_RE = /^(feature|bug|investigation|change|refactor|release) \/ (spike|bounded|architectural|patch)$/;
/** wf_item_route: "<type> / <scope>" from **Route:** (or the legacy **Type / scope:**), only an exact value. */
export function itemRoute(now) {
    const r = itemField(now, 'Route') || itemField(now, 'Type / scope');
    return ROUTE_RE.test(r) ? r : '';
}
/** wf_emit: findings joined by a blank line, as `jq -c '{message: $m}'` prints them — JSON.stringify
 *  escapes the same way except DEL, which jq writes as \u007f. Nothing to say -> nothing at all. */
export function emit(findings) {
    if (findings.length === 0)
        return '';
    return JSON.stringify({ message: findings.join('\n\n') }).replace(/\x7f/g, '\\u007f') + '\n';
}
