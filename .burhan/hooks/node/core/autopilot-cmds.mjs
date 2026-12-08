/** What a turn's shell commands ran, as far as the autopilot fence and the start report need it (phases/autopilot.md). A command counts only at command position, with quoted text and the
 *  bodies of here-documents taken out, so a commit message or an echo that names a command is not that command. A reading of text, never a proof: it reports, it never blocks. */
/** Whether a line ends the here-document of marker `end`, and the text after the marker that the shell reads on: the marker alone, or, when the
 *  here-document was opened inside a `$(` still open on its line (`inSub`), the marker followed by the `)` that closes it (`EOF)" && next`, which bash
 *  runs). At top level bash reads `EOF)` as a body line. */
function heredocEnd(line, end, inSub) {
    if (line.trim() === end)
        return '';
    if (!inSub)
        return null;
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)(?=\))/.exec(line);
    return m !== null && m[1] === end ? line.slice(m[0].length) : null;
}
/** Whether the text before a `<<` leaves a `$(` open (single-quoted text and backslash-escaped characters taken out first, so `'$('` and `\$(`
 *  open nothing): the here-document then sits inside that substitution. */
function opensSubstitution(lead) {
    let depth = 0;
    const text = lead.replace(/'[^']*'|\\./g, '');
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '$' && text[i + 1] === '(') {
            depth++;
            i++;
        }
        else if (text[i] === ')' && depth > 0)
            depth--;
    }
    return depth > 0;
}
/** The command without the bodies of its here-documents: text a command only carries is not a command it runs. */
function withoutHeredocs(cmd) {
    const out = [];
    let end = null;
    let inSub = false;
    for (let line of cmd.split('\n')) {
        if (end !== null) {
            const rest = heredocEnd(line, end, inSub);
            if (rest === null)
                continue;
            end = null;
            if (rest === '')
                continue;
            line = rest;
        }
        out.push(line);
        const m = /(?<![\w<])<<(?!<)-?[ \t]*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(line);
        if (m) {
            end = m[1];
            inSub = opensSubstitution(line.slice(0, m.index));
        }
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
/** The simple commands of one command line, each as its words, wrappers, keywords and variable assignments in front of the program dropped.
 *  `keep`: a quoted text of several words stays one word (a name given to `--by`), instead of being taken out. `bare`: the here-document bodies are
 *  already out; taking them out again would read the line of each `<<EOF` left in the text as a new one and drop every line after it. */
function simpleCommands(cmd, keep = false, bare = false) {
    const joined = cmd.replace(/\\\r?\n/g, ' ');
    const { rest, bodies } = substitutions(evalPlain(bare ? joined : withoutHeredocs(joined)));
    // Quoted text is taken out, except a single word (a quoted branch name): that is an argument the command runs with. A kept text waits aside as
    // a mark, so its spaces and operators split nothing, and takes its place again in the word.
    const kept = [];
    const plain = rest.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (m) => {
        const inner = m.slice(1, -1);
        if (/^[^\s"'\\]+$/.test(inner))
            return inner;
        if (!keep)
            return '""';
        kept.push(m.startsWith('"') ? inner.replace(/\\(.)/g, '$1') : inner);
        return `\u0001${kept.length - 1}\u0001`;
    });
    const back = (w) => w.replace(/\u0001(\d+)\u0001/g, (_m, n) => kept[Number(n)] ?? '');
    const out = [];
    for (const part of plain.split(/&&|\|\||[;|\n()`]/)) {
        const words = part.trim().split(/\s+/).map((w) => w.replace(/[)`]+$/, '')).filter((w) => w !== '' && w !== '}').map(back);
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
        out.push(...simpleCommands(body, keep, bare));
    return out;
}
/** The program a simple command runs and its arguments: `burhan`, `burhan-kit`, `npx burhan-kit` and `node …/cli.js` are all `burhan`. */
function ran(words) {
    const tool = baseName(words[0] ?? '');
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
/** The command line with its shell comments taken out: from a `#` that starts a word outside quotes to the end of its line (the shell never runs it). */
function withoutComments(cmd) {
    let out = '';
    let quote = '';
    for (let i = 0; i < cmd.length; i++) {
        const c = cmd[i];
        if (quote === '' && c === '#' && (i === 0 || /[\s;&|()]/.test(cmd[i - 1]))) {
            while (i < cmd.length && cmd[i] !== '\n')
                i++;
            if (i < cmd.length)
                out += '\n';
            continue;
        }
        if (c === '\\' && quote !== "'") {
            out += c + (cmd[i + 1] ?? '');
            i++;
            continue;
        }
        if (quote === '' && (c === '"' || c === "'"))
            quote = c;
        else if (c === quote)
            quote = '';
        out += c;
    }
    return out;
}
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const PACKAGE = /^(burhan|burhan-kit)(@[^/\s]*)?$/;
/** The options of timeout that take a value in the next word. */
const TIMEOUT_VALUE = new Set(['-s', '-k', '--signal', '--kill-after']);
/** The options of npx, npm exec, pnpm, yarn and bunx that name the package in the next word (`npx --package burhan-kit burhan …`). */
const PACKAGE_VALUE = new Set(['-p', '--package']);
/** The options of pnpm and yarn before the package or `exec`/`dlx` that take a value in the next word (`pnpm -C app burhan …`, `yarn --cwd app burhan …`). */
const RUNNER_VALUE = new Set(['-C', '--dir', '--cwd', '--filter', '-F']);
/** The words of a simple command, with the launches the decision reader knows taken off: `timeout N …`, `npx [-y] [-p burhan-kit] burhan-kit@<version> …`,
 *  `npm exec|x … burhan-kit [--] …`, `pnpm|yarn [-C|--dir|--cwd|--filter <v>] [exec|dlx] burhan …` and `bunx burhan-kit …` all become `burhan …`. A `timeout` with no command after it
 *  (`timeout --version`) leaves no words. The start report and the decision reader use it; the fence report keeps its own reading. */
function launched(words) {
    let w = words;
    for (;;) {
        const tool = baseName(w[0] ?? '');
        if (tool === 'timeout') {
            let i = 1;
            while (i < w.length && w[i].startsWith('-'))
                i += TIMEOUT_VALUE.has(w[i]) ? 2 : 1;
            w = w.slice(i + 1);
            continue;
        }
        let at = -1;
        if (tool === 'npx' || tool === 'bunx')
            at = 1;
        else if (tool === 'npm' && (w[1] === 'exec' || w[1] === 'x'))
            at = 2;
        else if (tool === 'pnpm' || tool === 'yarn') {
            let i = 1;
            while (i < w.length && w[i].startsWith('-'))
                i += RUNNER_VALUE.has(w[i]) ? 2 : 1;
            at = w[i] === 'exec' || w[i] === 'dlx' ? i + 1 : i;
        }
        if (at === -1)
            return w;
        while (at < w.length && w[at].startsWith('-'))
            at += PACKAGE_VALUE.has(w[at]) ? 2 : 1;
        if (at >= w.length || !PACKAGE.test(w[at]))
            return w;
        const args = w.slice(at + 1);
        return ['burhan', ...(args[0] === '--' ? args.slice(1) : args)];
    }
}
/** The options of a shell that take a value in the next word (`bash -o pipefail -c …`). */
const SHELL_VALUE = new Set(['-o', '+o', '-O', '+O', '--rcfile', '--init-file']);
const STDIN = Symbol('stdin');
/** What a shell command runs, read as the shell reads its options (they end at the first word that is not one): the text after `-c`, its standard input
 *  (`STDIN`: `-s`, or no script named), or a script file (undefined). */
function shellReads(words) {
    let i = 1;
    let c = false;
    let s = false;
    while (i < words.length && /^[-+]./.test(words[i]) && words[i] !== '--') {
        const w = words[i];
        if (SHELL_VALUE.has(w)) {
            i += 2;
            continue;
        }
        if (/^-[A-Za-z]*c[A-Za-z]*$/.test(w))
            c = true;
        if (/^-[A-Za-z]*s[A-Za-z]*$/.test(w))
            s = true;
        i++;
    }
    if (words[i] === '--')
        i++;
    if (c)
        return words[i];
    return s || i >= words.length ? STDIN : undefined;
}
/** Each here-document of the command: the text of its line before `<<` (the command it feeds), the text after its marker (`| sh`) and its body. */
function heredocs(cmd) {
    const out = [];
    let open = null;
    for (let line of cmd.split('\n')) {
        if (open !== null) {
            const rest = heredocEnd(line, open.end, open.inSub);
            if (rest === null) {
                open.lines.push(line);
                continue;
            }
            out.push({ lead: open.lead, tail: open.tail, body: open.lines.join('\n') });
            open = null;
            if (rest === '')
                continue;
            line = rest;
        }
        const m = /(?<![\w<])<<(?!<)-?[ \t]*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(line);
        if (m)
            open = { lead: line.slice(0, m.index), tail: line.slice(m.index + m[0].length), end: m[1], inSub: opensSubstitution(line.slice(0, m.index)), lines: [] };
    }
    return out;
}
/** The words of a simple command, read as the launches of `launched`. */
const wordsOf = (text) => simpleCommands(withoutComments(withoutHeredocs(text)), true, true).map(launched);
/** Whether a shell runs a here-document as commands: it is fed to a shell that reads its standard input (`bash <<EOF`, `sh -s <<'EOF'`), or to `cat`
 *  whose output is piped into such a shell (`cat <<EOF | sh`). */
function feedsShell(lead, tail) {
    const readsStdin = (words) => SHELLS.has(baseName(words[0] ?? '')) && shellReads(words) === STDIN;
    const fed = wordsOf(lead).at(-1) ?? [];
    if (readsStdin(fed))
        return true;
    const pipe = /^\s*\|(?!\|)/.exec(tail);
    return pipe !== null && baseName(fed[0] ?? '') === 'cat' && fed.length === 1 && readsStdin(wordsOf(tail.slice(pipe[0].length))[0] ?? []);
}
/** A here-string a command is fed (`bash <<< "…"`, `sh <<<'…'`), and the command's words without it. */
function hereString(words) {
    const at = words.findIndex((w) => w.startsWith('<<<'));
    if (at === -1)
        return { words };
    const apart = words[at] === '<<<';
    return { words: [...words.slice(0, at), ...words.slice(at + (apart ? 2 : 1))], body: apart ? words[at + 1] : words[at].slice(3) };
}
/** The options of script that take a value in the next word (util-linux; `-c`/`--command` is read on its own). */
const SCRIPT_VALUE = new Set(['-E', '-I', '-O', '-B', '-T', '-m', '-o', '--echo', '--log-in', '--log-out', '--log-io', '--log-timing', '--logging-format', '--output-limit']);
/** The command `script [-q] [-e] -c "…" [file]` runs in its pseudo-terminal, or undefined when it names none (it then starts an interactive shell). */
function scriptReads(words) {
    for (let i = 1; i < words.length; i++) {
        const w = words[i];
        if (w === '--')
            return undefined;
        if (!w.startsWith('-') || w === '-')
            continue;
        if (w === '--command')
            return words[i + 1];
        if (w.startsWith('--command='))
            return w.slice('--command='.length);
        if (w.startsWith('--')) {
            if (SCRIPT_VALUE.has(w))
                i++;
            continue;
        }
        for (let k = 1; k < w.length; k++) {
            const ch = w[k];
            if (ch === 'c')
                return k === w.length - 1 ? words[i + 1] : w.slice(k + 1);
            if (SCRIPT_VALUE.has(`-${ch}`)) {
                if (k === w.length - 1)
                    i++;
                break;
            }
            if (ch === 't')
                break;
        }
    }
    return undefined;
}
/** The command a shell or `script` runs, as text: the body of `-c`, else the here-string a shell that reads its standard input is fed, else the command of `script -c`. */
function innerCommand(words) {
    if (baseName(words[0] ?? '') === 'script')
        return scriptReads(words);
    const fed = hereString(words);
    const body = shellReads(fed.words);
    return typeof body === 'string' ? body : body === STDIN ? fed.body : undefined;
}
/** What the commands ran, as the program of each simple command and its arguments, in order (the start report and the decision reader share it). Shell comments
 *  are dropped, the launches of `launched` count, and what a shell or `script` runs is read as command lines too, three levels deep: the body of a shell's `-c`,
 *  a here-document or a here-string a shell is fed, a here-document `cat` pipes into a shell, and the command of `script -c` (a pseudo-terminal, which gets past the terminal check of `start`). */
function commandsRun(cmds) {
    const out = [];
    const read = (cmd, depth) => {
        if (depth < 3)
            for (const { lead, tail, body } of heredocs(cmd))
                if (feedsShell(lead, tail))
                    read(body, depth + 1);
        for (const words of wordsOf(cmd)) {
            if (words.length === 0)
                continue;
            const tool = baseName(words[0] ?? '');
            if (SHELLS.has(tool) || tool === 'script') {
                const body = innerCommand(words);
                if (body !== undefined && depth < 3)
                    read(body, depth + 1);
                continue;
            }
            out.push(ran(words));
        }
    };
    for (const cmd of cmds)
        read(cmd, 0);
    return out;
}
/** The subcommands of `burhan autopilot <sub>` that the commands ran, in order, read by `commandsRun`. */
export function autopilotRuns(cmds) {
    return commandsRun(cmds).filter((r) => r.tool === 'burhan' && r.args[0] === 'autopilot' && r.args[1] !== undefined).map((r) => r.args[1]);
}
/** The options of `approve`, `finding decide` and `deviation resolve` that take no value; every other `--x` takes the next word, as the CLI reads them. */
const ALONE = new Set(['--approved', '--rejected', '--none', '--json']);
/** The `burhan approve`, `finding decide` and `deviation resolve` runs that give a person's name with `--by` and no `--under`: a decision of the owner
 *  that the turn's own shell ran (WORKFLOW §4 D). `command` is `approve <story|plan|qc>` or the two words, `item` the slug as typed ('' when none).
 *  It reads the commands as `commandsRun` does, the start report's reading, which is more than the fence report reads. */
export function decisionRuns(cmds) {
    const out = [];
    for (const r of commandsRun(cmds)) {
        const [sub, verb] = r.args;
        const two = (sub === 'finding' && verb === 'decide') || (sub === 'deviation' && verb === 'resolve');
        if (r.tool !== 'burhan' || (sub !== 'approve' && !two))
            continue;
        const values = new Map();
        const positionals = [];
        const rest = r.args.slice(two ? 2 : 1);
        for (let i = 0; i < rest.length; i++) {
            const w = rest[i];
            if (!w.startsWith('--'))
                positionals.push(w);
            else if (w.includes('='))
                values.set(w.slice(2, w.indexOf('=')), w.slice(w.indexOf('=') + 1));
            else if (!ALONE.has(w)) {
                values.set(w.slice(2), rest[i + 1] ?? '');
                i++;
            }
        }
        const by = values.get('by');
        if (by === undefined || values.has('under'))
            continue;
        out.push({ command: two ? `${sub} ${verb}` : `approve ${positionals[0] ?? ''}`.trim(), item: (two ? positionals[0] : positionals[1]) ?? '', by });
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
