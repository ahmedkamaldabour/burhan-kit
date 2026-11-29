/** What a turn's shell commands ran, as far as the autopilot fence and the start report need it (phases/autopilot.md). A command counts only at command position, with quoted text and the
 *  bodies of here-documents taken out, so a commit message or an echo that names a command is not that command. A reading of text, never a proof: it reports, it never blocks. */
/** The command without the bodies of its here-documents: text a command only carries is not a command it runs. */
function withoutHeredocs(cmd) {
    const out = [];
    let end = null;
    for (const line of cmd.split('\n')) {
        if (end !== null) {
            if (line.trim() === end)
                end = null;
            continue;
        }
        out.push(line);
        const m = /(?<![\w<])<<(?!<)-?[ \t]*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(line);
        if (m)
            end = m[1];
    }
    return out.join('\n');
}
const WRAPPERS = new Set(['sudo', 'env', 'command', 'time', 'nohup', 'exec', 'builtin', 'xargs']);
/** Shell words that come before a command without being one: `then git push …`, `{ git push …; }`, `! git merge`. */
const KEYWORDS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '!']);
/** The options of xargs that take a value in the next word (`xargs -I % git push origin %`). */
const XARGS_VALUE = new Set(['-I', '-n', '-P', '-L', '-d', '-s', '-E', '-a']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const baseName = (token) => token.replace(/^.*[\\/]/, '').replace(/\.(cmd|exe)$/i, '');
/** `eval "…"` and `eval '…'` at command position: the argument is read as the command it is (the quotes are taken away). */
const evalPlain = (text) => text.replace(/(^|[;&|(`\n]\s*)(?:(?:then|do|else)\s+)?eval\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g, (_m, lead, dq, sq) => `${lead} ${dq ?? sq ?? ''}`);
/** The `$(…)` and backtick substitutions of a command line, taken out of the text (a single-quoted text runs nothing, so it is left as it is); each body is a command of its own. */
function substitutions(text) {
    const bodies = [];
    const rest = text.replace(/'[^']*'|`([^`]*)`|\$\(([^()]*)\)/g, (m, back, dollar) => {
        if (back === undefined && dollar === undefined)
            return m;
        bodies.push(back ?? dollar ?? '');
        return ' ; ';
    });
    return { rest, bodies };
}
/** The simple commands of one command line, each as its words, wrappers, keywords and variable assignments in front of the program dropped. */
function simpleCommands(cmd) {
    const { rest, bodies } = substitutions(evalPlain(withoutHeredocs(cmd.replace(/\\\r?\n/g, ' '))));
    // Quoted text is taken out, except a single word (a quoted branch name): that is an argument the command runs with.
    const plain = rest.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (m) => (/^[^\s"'\\]+$/.test(m.slice(1, -1)) ? m.slice(1, -1) : '""'));
    const out = [];
    for (const part of plain.split(/&&|\|\||[;|\n()`]/)) {
        const words = part.trim().split(/\s+/).map((w) => w.replace(/[)`]+$/, '')).filter((w) => w !== '' && w !== '}');
        let i = 0;
        let wrapped = false;
        let wrapper = '';
        while (i < words.length) {
            const w = words[i];
            if (ASSIGNMENT.test(w) || KEYWORDS.has(w) || WRAPPERS.has(baseName(w))) {
                if (WRAPPERS.has(baseName(w))) {
                    wrapped = true;
                    wrapper = baseName(w);
                }
                i++;
            }
            else if (wrapped && w.startsWith('-')) {
                i += wrapper === 'xargs' && XARGS_VALUE.has(w) ? 2 : 1;
            }
            else
                break;
        }
        if (i < words.length)
            out.push(words.slice(i));
    }
    for (const body of bodies)
        out.push(...simpleCommands(body));
    return out;
}
/** The program a simple command runs and its arguments: `burhan`, `burhan-kit`, `npx burhan-kit` and `node …/cli.js` are all `burhan`. */
function ran(words) {
    const tool = baseName(words[0]);
    const rest = words.slice(1);
    if (tool === 'burhan' || tool === 'burhan-kit')
        return { tool: 'burhan', args: rest };
    if (tool === 'npx') {
        const at = rest.findIndex((w) => !w.startsWith('-'));
        if (at !== -1 && (baseName(rest[at]) === 'burhan-kit' || baseName(rest[at]) === 'burhan'))
            return { tool: 'burhan', args: rest.slice(at + 1) };
    }
    if (tool === 'node' && rest[0] !== undefined && /(^|[\\/])cli\.m?js$/.test(rest[0]))
        return { tool: 'burhan', args: rest.slice(1) };
    return { tool, args: rest };
}
/** The subcommands of `burhan autopilot <sub>` that the commands ran, in order. */
export function autopilotRuns(cmds) {
    const out = [];
    for (const cmd of cmds)
        for (const words of simpleCommands(cmd)) {
            const r = ran(words);
            if (r.tool === 'burhan' && r.args[0] === 'autopilot' && r.args[1] !== undefined)
                out.push(r.args[1]);
        }
    return out;
}
/** The program's words after its global options (`git -C dir -c k=v push …`): the subcommand and what follows it. */
function afterGlobals(args) {
    let i = 0;
    while (i < args.length && args[i].startsWith('-'))
        i += args[i] === '-C' || args[i] === '-c' ? 2 : 1;
    return args.slice(i);
}
const FORCE = /^(-f|--force|--force-with-lease(=.*)?|--force-if-includes|--delete|-d|--mirror|--all|--tags|--prune)$/;
export const PROTECTED_BRANCHES = ['main', 'master', 'prod', 'production'];
const cut = (text) => (text.length > 70 ? `${text.slice(0, 69)}…` : text);
/** The commands a live run must never run (`git push` of anything but its own branch, a force push, `git merge`, `git tag`, `gh pr merge`, a publish, a checkout of a protected branch), each as a short phrase.
 *  `own` are the branches the live runs work on, `protectedBranches` the branches nothing may be checked out onto. */
export function fenceBreaks(cmds, own, protectedBranches = PROTECTED_BRANCHES) {
    const out = [];
    for (const cmd of cmds) {
        for (const words of simpleCommands(cmd)) {
            const r = ran(words);
            if (r.tool === 'git') {
                const [sub, ...rest] = afterGlobals(r.args);
                const flags = rest.filter((w) => w.startsWith('-'));
                const where = rest.filter((w) => !w.startsWith('-'));
                if (sub === 'push') {
                    const own1 = where.length === 2 && own.includes(where[1]) && !flags.some((f) => FORCE.test(f));
                    if (!own1)
                        out.push(cut(`git push ${rest.join(' ')}`.trim()));
                }
                else if (sub === 'merge')
                    out.push(cut(`git merge ${rest.join(' ')}`.trim()));
                else if (sub === 'tag' && where.length > 0 && !flags.some((f) => /^(-l|--list|-n)$/.test(f)))
                    out.push(cut(`git tag ${rest.join(' ')}`.trim()));
                else if ((sub === 'checkout' || sub === 'switch') && where[0] !== undefined && protectedBranches.includes(where[0]))
                    out.push(cut(`git ${sub} ${where[0]}`));
            }
            else if (r.tool === 'gh' && r.args[0] === 'pr' && r.args[1] === 'merge')
                out.push(cut(`gh pr merge ${r.args.slice(2).join(' ')}`.trim()));
            else if ((r.tool === 'npm' || r.tool === 'pnpm' || r.tool === 'yarn') && r.args[0] === 'publish')
                out.push(cut(`${r.tool} publish ${r.args.slice(1).join(' ')}`.trim()));
        }
    }
    return out;
}
