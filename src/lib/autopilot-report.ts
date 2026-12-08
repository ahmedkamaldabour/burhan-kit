import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AUTOPILOT_DIR, readLog, shipRefusal, standing, STAMP_PREFIX, type Run, type RunStory } from '../hooks/core/autopilot-run.mjs';
import { parseId } from '../hooks/core/item-id.mjs';
import { currentBranch, type Runner } from './autopilot-git.js';
import { NOT_OPEN } from './autopilot-plan.js';
import { readProjectConfig } from './config.js';
import { readItemFindings } from './findings.js';
import { planPath, qcVerdict, readOr, units } from './item-files.js';
import { latestQcFile, read, readItem } from './items.js';
import { localTime, localZone, zoneName } from './local-time.js';

/** What `status` and the English report say about CI: the kit never reads a pull request's checks, never waits for them and never parks a story on them. */
export const CI_NOT_MEASURED = 'CI was not measured: the kit does not read checks; the owner looks at the pull request.';

/** The owner's name for a shell line: plain when it is one word of safe characters, else in double quotes (a name `ownerNameOk` passes, like the name of a record, has no `"`, `$` or backtick). */
export const nameArg = (by: string): string => (/^[A-Za-z0-9._-]+$/.test(by) ? by : `"${by}"`);

/** One POSIX shell word for a copy-paste line: plain text as it is, anything else in single quotes. */
const shellWord = (v: string): string => (/^[A-Za-z0-9_./:=@%+-]+$/.test(v) ? v : `'${v.replace(/'/g, "'\\''")}'`);
/** Text for one table cell: one line, its pipes escaped. */
const cell = (text: string): string => String(text).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
const cut = (text: string, n: number): string => (Array.from(text).length > n ? `${Array.from(text).slice(0, n - 1).join('')}…` : text);
const letter = (i: number): string => String.fromCharCode(97 + Math.min(i, 25));

export type ReportLanguage = 'en' | 'ar';
/** The language of the report: Arabic when the chat language of the bindings names Arabic, else English (the kit carries report text in these two only). */
export const reportLanguage = (value: string | undefined): ReportLanguage => (/arab|عرب/i.test(value ?? '') ? 'ar' : 'en');

interface Git { branch: string | null; changed: number; loose: Array<{ sha: string; subject: string }>; remote: boolean; unpushed: number }

/** What git says about the run's branch, read only (no remote is asked: the remote copy is the remote-tracking ref this clone last saw); null when git cannot be read. */
function readGit(project: string, run: Run, runner: Runner): Git | null {
  try {
    const lastDone = [...run.stories].reverse().find((s) => s.state === 'done');
    const full = lastDone === undefined ? '' : runner('git', ['rev-parse', '--verify', '-q', `${lastDone.commit}^{commit}`], project).stdout.trim();
    const since = /^[0-9a-f]{40,64}$/.test(full) ? full : run.base.sha;
    const log = runner('git', ['log', '--max-count=20', '--format=%h%x09%s', '--end-of-options', `${since}..refs/heads/${run.branch}`], project);
    if (log.missing || log.status !== 0) return null;
    const loose = log.stdout.split('\n').filter((l) => l.includes('\t')).map((l) => ({ sha: l.slice(0, l.indexOf('\t')), subject: l.slice(l.indexOf('\t') + 1) }));
    const branch = currentBranch(runner, project);
    const status = branch === run.branch ? runner('git', ['--no-optional-locks', 'status', '--porcelain'], project) : null;
    const changed = status !== null && status.status === 0 ? status.stdout.split('\n').filter((l) => l.trim() !== '').length : 0;
    const remote = runner('git', ['rev-parse', '--verify', '-q', `refs/remotes/origin/${run.branch}`], project);
    const remoteSha = remote.status === 0 ? remote.stdout.trim() : '';
    const ahead = remoteSha === '' ? null : runner('git', ['rev-list', '--count', '--end-of-options', `${remoteSha}..refs/heads/${run.branch}`], project);
    return { branch, changed, loose, remote: remoteSha !== '', unpushed: ahead !== null && ahead.status === 0 ? Number(ahead.stdout.trim()) || 0 : 0 };
  } catch { return null; }
}

/** Does a commit subject name the story: its full id anywhere, or its number at the start (the `NNN:` form of a story commit)? */
const namesStory = (subject: string, story: string): boolean => {
  const n = parseId(story).number;
  return subject.includes(story) || (n !== null && subject.startsWith(n) && !/[0-9]/.test(subject.charAt(n.length)));
};

interface Choice { n: number; ac: string; question: string; options: string[]; chosen: string; why: string }
interface Waiting { id: number; severity: string; where: string; text: string; pointer: string | null }
interface View {
  rec: RunStory; n: number; current: boolean; item: string | null; reviewed: number; units: number; qc: 'PASS' | 'FAIL' | null;
  commits: string[]; choices: Choice[]; waiting: Waiting[]; approvals: Array<{ at: string; gate: string }>;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The fixed words of the report, per language. Story ids, commands, states such as QC PASS and words such as commit and branch stay in English in both. */
const TEXT = {
  en: {
    title: (id: string) => `# Autopilot run ${id} — final report`,
    first: (c: { done: number; total: number; parked: number; open: number; choices: number; waiting: number }) => `Read first: ${c.done} of ${plural(c.total, 'story', 'stories')} done, ${c.parked} parked, ${c.open} not finished · ${plural(c.choices, 'choice', 'choices')} made for you · ${plural(c.waiting, 'finding', 'findings')} waiting for you.`,
    written: (t: string, zone: string) => `Written ${t} · times are local, ${zone} · each story's state is read from its item files and git when this report was written.`,
    otherLanguage: (lang: string) => `Written in English: the kit has report text in English and Arabic only, not in ${lang}.`,
    ended: '## How the run ended', stories: '## Stories', wanted: '## What is wanted from you', notMeasured: '## Not measured',
    rows: { ended: 'Ended', by: 'Authorized by', started: 'Started', deadline: 'Deadline', branch: 'Branch', pushed: 'Pushed', pr: 'Pull request', limits: 'Limits', loose: 'Commits not marked done', changed: 'Uncommitted changes' },
    live: (current: string) => `not ended: the run is on ${current}`,
    stopFile: 'stopped by the kill switch (the file STOP)',
    stoppedAt: (t: string) => `stopped by \`autopilot stop\` at ${t}`,
    finished: 'finished: every story is done or parked',
    deadlinePassed: (t: string) => `the deadline passed (${t})`,
    itemLimit: (n: number) => `the item limit was reached (${n})`,
    failures: (f: number, l: number) => `${f} failures in a row (the limit is ${l})`,
    branchFrom: (branch: string, base: string, sha: string) => `\`${branch}\` from \`${base}\` at \`${sha}\``,
    no: 'no', none: 'none', notOpened: 'not opened', gitUnread: 'git cannot be read here',
    unpushed: (n: number) => ` · ${plural(n, 'commit', 'commits')} not on the remote copy this clone knows`,
    limits: (r: Run) => `${plural(r.limits.items, 'story', 'stories')} · ${r.limits.failures} failures in a row (${r.failures} now) · ${plural(r.limits.hours, 'hour', 'hours')}`,
    onOther: (b: string) => `not counted: git is on ${b}`,
    label: {
      done: 'done', parked: 'parked', missing: 'its files cannot be read', Draft: 'not started (the story is not approved)', 'Spec ready': 'story approved, no approved plan',
      'Plan ready': 'plan approved, not built', 'In progress': 'building', 'Awaiting QC': 'built, waiting for QC', 'QC PASS': 'QC PASS, not marked done', 'Done (no QC)': 'Done (no QC), not marked done',
      qcFail: ', the last QC FAIL', closed: (s: string) => `${s}: a run does not take it`, current: ' — the run is on it',
    } as Record<string, string | ((s: string) => string)>,
    state: 'State', commits: 'Commits that name it', left: 'What is left',
    doneDetail: (c: string, t: string) => `done · commit \`${c}\` · marked ${t}`,
    parkedDetail: (t: string, why: string) => `parked ${t}: ${why}`,
    progress: (r: number, u: number, qc: string) => `sub-units reviewed: ${r} of ${u} · QC: ${qc}`,
    qcNone: 'none yet', notMarked: 'not marked done',
    leftDone: 'nothing in the run: you review it in the pull request',
    leftParked: 'its plan is Paused; to carry it on, start a new run with it or work on it with the agent',
    leftFinishedLive: (id: string, s: string) => `commit its files, then \`burhan autopilot done ${id} ${s} --commit <sha>\``,
    leftFinishedEnded: 'nothing to build; the run ended before it was marked done, so it ships with the branch, outside the run record',
    leftClosed: 'nothing: a run does not take it', leftOn: 'the run is on it', leftWaits: 'it waits for its turn in the run',
    leftNotReached: 'the run ended before it: a new run can take it (What is wanted from you)',
    choices: (k: number) => `**Choices made for you (${k})**`, choiceHead: ['| # | Question | Options | Chosen | Why |', '|---|---|---|---|---|'],
    findings: (k: number) => `**Findings waiting for you (${k})**`, findingsNone: '**Findings waiting for you:** none.',
    findingHead: ['| # | Severity | Where | Finding | Now |', '|---|---|---|---|---|'], noDecision: 'no decision yet', discovered: (p: string) => `left to a discovery by the run: ${p}`,
    approvals: (k: number) => `**Approvals made under the run (${k})**`, approvalsNone: '**Approvals made under the run:** none.',
    decide: (k: number, s: string, by: string) => `Decide the ${plural(k, 'finding', 'findings')} of ${s}: \`burhan finding list ${s}\`, then \`burhan finding decide ${s} --said "<your words>" --by ${by} --entry "<n> fixed unit:<N>"\` (one --entry per finding; also "<n> discovery <file>" or "<n> accepted <reason>").`,
    readDiscovered: (k: number, s: string) => `Read the ${plural(k, 'finding', 'findings')} of ${s} the run left to a discovery; each row names its discovery file.`,
    readChoices: (k: number) => `Read the ${plural(k, 'choice', 'choices')} made for you, under each story above; for one you would have decided otherwise, ask the agent for the change as a new request.`,
    liveShip: (id: string, current: string) => `Nothing to ship yet: the run is live, on ${current}. To stop it: \`burhan autopilot stop ${id}\`.`,
    nothingDone: 'Nothing to ship: no story of the run is done.',
    review: (pr: string) => `Review the draft pull request ${pr}, then merge or close it: the run never does.`,
    reviewThis: 'Review this draft pull request, then merge or close it: the run never does.', thisOne: 'this one',
    pushAndPr: (id: string) => `Push and open the draft pull request: \`burhan autopilot push ${id}\`, then \`burhan autopilot pr ${id}\`.`,
    prOnly: (id: string) => `Open the draft pull request: \`burhan autopilot pr ${id}\`.`,
    byHand: (why: string, push: string, pr: string) => `The run may not ship any more: ${why}. Push and open the draft pull request by hand: \`${push}\`, then \`${pr}\`.`,
    newRun: (by: string, ids: string) => `Start a new run for the stories not reached, in your own terminal: \`burhan autopilot start --by ${by} --stories ${ids}\`.`,
    nothing: 'Nothing.',
    measured: [CI_NOT_MEASURED, 'Tokens spent: the kit does not count them.', 'Any platform other than the one the agent ran on, and any manual check nobody ran.'],
  },
  ar: {
    title: (id: string) => `# التقرير الأخير لـ autopilot run ${id}`,
    first: (c: { done: number; total: number; parked: number; open: number; choices: number; waiting: number }) => `اقرا الأول: خلص ${c.done} من ${c.total} stories · parked: ${c.parked} · لسه ما خلصتش: ${c.open} · اختيارات اتاخدت بدالك: ${c.choices} · findings مستنية قرارك: ${c.waiting}.`,
    written: (t: string, zone: string) => `اتكتب ${t} · المواعيد بالتوقيت المحلي، ${zone} · حالة كل story متقرية من ملفاتها ومن git وقت كتابة التقرير ده.`,
    otherLanguage: (lang: string) => `اتكتب بالعربي: الـ kit عنده كلام التقرير بالإنجليزي والعربي بس، مش بالـ ${lang}.`,
    ended: '## الـ run انتهى إزاي', stories: '## الـ stories', wanted: '## المطلوب منك', notMeasured: '## اللي ما اتقاسش',
    rows: { ended: 'انتهى ليه', by: 'اللي فوّض', started: 'بدأ', deadline: 'الـ deadline', branch: 'الـ branch', pushed: 'الـ push', pr: 'الـ pull request', limits: 'الحدود', loose: 'commits مش متعلّمة done', changed: 'تغييرات من غير commit' },
    live: (current: string) => `لسه ما انتهاش: الـ run شغال على ${current}`,
    stopFile: 'اتوقف بالـ kill switch (ملف STOP)',
    stoppedAt: (t: string) => `اتوقف بـ \`autopilot stop\` الساعة ${t}`,
    finished: 'خلص: كل story يا done يا parked',
    deadlinePassed: (t: string) => `الـ deadline عدّى (${t})`,
    itemLimit: (n: number) => `وصل لحد عدد الـ stories (${n})`,
    failures: (f: number, l: number) => `${f} failures ورا بعض (الحد ${l})`,
    branchFrom: (branch: string, base: string, sha: string) => `\`${branch}\` من \`${base}\` عند \`${sha}\``,
    no: 'لأ', none: 'مفيش', notOpened: 'ما اتفتحش', gitUnread: 'مقدرتش أقرا git هنا',
    unpushed: (n: number) => ` · ${n} commits مش على نسخة الـ remote اللي الـ clone ده يعرفها`,
    limits: (r: Run) => `${r.limits.items} stories · ${r.limits.failures} failures ورا بعض (دلوقتي ${r.failures}) · ${r.limits.hours} ساعة`,
    onOther: (b: string) => `ما اتعدّتش: git على ${b}`,
    label: {
      done: 'خلصت (done)', parked: 'اتوقفت (parked)', missing: 'ملفاتها مش بتتقري', Draft: 'ما بدأتش (الـ story مش معتمدة)', 'Spec ready': 'الـ story معتمدة، ومفيش plan معتمدة',
      'Plan ready': 'الـ plan معتمدة، ولسه ما اتبنتش', 'In progress': 'بتتبني', 'Awaiting QC': 'اتبنت، ومستنية QC', 'QC PASS': 'QC PASS، ومش متعلّمة done', 'Done (no QC)': 'Done (no QC)، ومش متعلّمة done',
      qcFail: '، وآخر QC كان FAIL', closed: (s: string) => `${s}: الـ run مش بياخدها`, current: ' — الـ run شغال عليها',
    } as Record<string, string | ((s: string) => string)>,
    state: 'الحالة', commits: 'commits بتذكرها', left: 'الباقي',
    doneDetail: (c: string, t: string) => `done · commit \`${c}\` · اتعلّمت ${t}`,
    parkedDetail: (t: string, why: string) => `parked ${t}: ${why}`,
    progress: (r: number, u: number, qc: string) => `sub-units اتراجعت: ${r} من ${u} · QC: ${qc}`,
    qcNone: 'لسه', notMarked: 'مش متعلّمة done',
    leftDone: 'مفيش حاجة في الـ run: بتراجعها في الـ pull request',
    leftParked: 'الـ plan بتاعتها Paused؛ عشان تكمّلها ابدأ run جديد بيها أو اشتغل عليها مع الـ agent',
    leftFinishedLive: (id: string, s: string) => `commit لملفاتها، وبعدين \`burhan autopilot done ${id} ${s} --commit <sha>\``,
    leftFinishedEnded: 'مفيش بناء باقي؛ الـ run خلص قبل ما تتعلّم done، فهي ماشية مع الـ branch برّه سجل الـ run',
    leftClosed: 'ولا حاجة: الـ run مش بياخدها', leftOn: 'الـ run شغال عليها', leftWaits: 'مستنية دورها في الـ run',
    leftNotReached: 'الـ run خلص قبلها: run جديد ممكن ياخدها (شوف المطلوب منك)',
    choices: (k: number) => `**اختيارات اتاخدت بدالك (${k})**`, choiceHead: ['| # | السؤال | الاختيارات | اللي اتاخد | ليه |', '|---|---|---|---|---|'],
    findings: (k: number) => `**findings مستنية قرارك (${k})**`, findingsNone: '**findings مستنية قرارك:** مفيش.',
    findingHead: ['| # | الخطورة | فين | الـ finding | دلوقتي |', '|---|---|---|---|---|'], noDecision: 'لسه من غير قرار', discovered: (p: string) => `الـ run سابها لـ discovery: ${p}`,
    approvals: (k: number) => `**موافقات اتعملت تحت الـ run (${k})**`, approvalsNone: '**موافقات اتعملت تحت الـ run:** مفيش.',
    decide: (k: number, s: string, by: string) => `قرّر في الـ ${k} findings بتوع ${s}: \`burhan finding list ${s}\`، وبعدين \`burhan finding decide ${s} --said "<كلامك>" --by ${by} --entry "<n> fixed unit:<N>"\` (‏--entry لكل finding؛ وكمان "<n> discovery <file>" أو "<n> accepted <reason>").`,
    readDiscovered: (k: number, s: string) => `اقرا الـ ${k} findings بتوع ${s} اللي الـ run سابها لـ discovery؛ كل صف فيه اسم ملف الـ discovery.`,
    readChoices: (k: number) => `اقرا الـ ${k} اختيارات اللي اتاخدت بدالك، تحت كل story فوق؛ ولو في واحد كنت هتقرر غيره، اطلب التغيير من الـ agent كطلب جديد.`,
    liveShip: (id: string, current: string) => `لسه مفيش حاجة تتشحن: الـ run شغال على ${current}. عشان توقفه: \`burhan autopilot stop ${id}\`.`,
    nothingDone: 'مفيش حاجة تتشحن: ولا story في الـ run خلصت.',
    review: (pr: string) => `راجع الـ draft pull request ${pr}، وبعدين اعمله merge أو اقفله: الـ run عمره ما بيعمل كده.`,
    reviewThis: 'راجع الـ draft pull request ده، وبعدين اعمله merge أو اقفله: الـ run عمره ما بيعمل كده.', thisOne: 'ده',
    pushAndPr: (id: string) => `اعمل push وافتح الـ draft pull request: \`burhan autopilot push ${id}\`، وبعدين \`burhan autopilot pr ${id}\`.`,
    prOnly: (id: string) => `افتح الـ draft pull request: \`burhan autopilot pr ${id}\`.`,
    byHand: (why: string, push: string, pr: string) => `الـ run مبقاش ينفع يشحن: ${why}. اعمل الـ push وافتح الـ draft pull request بإيدك: \`${push}\`، وبعدين \`${pr}\`.`,
    newRun: (by: string, ids: string) => `ابدأ run جديد للـ stories اللي ما اتوصلهاش، من الـ terminal بتاعك: \`burhan autopilot start --by ${by} --stories ${ids}\`.`,
    nothing: 'ولا حاجة.',
    measured: ['الـ CI ما اتقاسش: الـ kit مبيقراش الـ checks؛ إنت اللي بتبص على الـ pull request.', 'الـ tokens اللي اتصرفت: الـ kit مبيعدّهاش.', 'أي platform غير اللي الـ agent اشتغل عليها، وأي check يدوي محدش عمله.'],
  },
};

/** The final report of a run as text, and the line the owner reads first, in the chat language of the bindings (Arabic or English). Each story's state is read from its own item files and from git, so a story the run did not mark done still shows how far it got.
 *  `forPr`: the text is the body of the pull request `autopilot pr` is opening, so its pull request row and its last step name that pull request. `lang` sets the language instead of the bindings (the pull request body is always English). */
export function reportOf(project: string, docs: string, run: Run, stopped: boolean, runner: Runner, o: { now?: Date; zone?: string; forPr?: boolean; lang?: ReportLanguage } = {}): { text: string; first: string } {
  const now = o.now ?? new Date();
  const zone = o.zone ?? localZone();
  const chat = (readProjectConfig(project).values.WF_CHAT_LANGUAGE ?? '').trim();
  const lang = o.lang ?? reportLanguage(chat);
  const T = TEXT[lang];
  const t = (iso: string): string => localTime(iso, zone);
  const st = standing(run, now, stopped);
  const approvals = readLog(project, run.id, 'approvals');
  const decided = readLog(project, run.id, 'decided');
  const git = readGit(project, run, runner);
  const owner = nameArg(run.by);
  let k = 0;
  const views: View[] = run.stories.map((rec, i) => {
    const dir = join(docs, rec.id);
    const there = existsSync(dir);
    const plan = there ? readOr(planPath(dir, rec.id)) : null;
    const all = plan === null ? [] : units(plan);
    const waiting: Waiting[] = [];
    try {
      for (const f of readItemFindings(dir, rec.id).findings) {
        if (f.decision === '') waiting.push({ id: f.id, severity: f.severity, where: f.where, text: f.text, pointer: null });
        else if (f.decision === 'discovery' && f.by.startsWith(STAMP_PREFIX)) waiting.push({ id: f.id, severity: f.severity, where: f.where, text: f.text, pointer: f.pointer });
      }
    } catch { /* no findings that read */ }
    return {
      rec, n: i + 1, current: st.live && st.current === rec.id,
      item: there ? readItem(dir, rec.id, project).state : null,
      reviewed: all.filter((u) => u.rung === 4).length, units: all.length, qc: there ? qcVerdict(read(latestQcFile(dir, rec.id))) : null,
      commits: rec.state === 'done' || git === null ? [] : git.loose.filter((c) => namesStory(c.subject, rec.id)).map((c) => c.sha),
      choices: decided.filter((d) => d.item === rec.id).map((d) => ({ n: ++k, ac: String(d.ac ?? '—'), question: String(d.question), options: Array.isArray(d.options) ? d.options.map(String) : [], chosen: String(d.chosen), why: String(d.why) })),
      waiting,
      approvals: approvals.filter((a) => a.item === rec.id).map((a) => ({ at: String(a.at), gate: String(a.gate) })),
    };
  });
  const done = run.stories.filter((s) => s.state === 'done').length;
  const parked = run.stories.filter((s) => s.state === 'parked').length;
  const waitingAll = views.reduce((n, v) => n + v.waiting.length, 0);
  const first = T.first({ done, total: run.stories.length, parked, open: run.stories.length - done - parked, choices: decided.length, waiting: waitingAll });

  const endedWhy = st.live ? T.live(st.current)
    : stopped ? T.stopFile
      : run.stoppedAt !== undefined ? T.stoppedAt(t(run.stoppedAt))
        : run.stories.every((s) => s.state !== 'pending') ? T.finished
          : now.getTime() >= Date.parse(run.deadline) ? T.deadlinePassed(t(run.deadline))
            : run.stories.length - run.stories.filter((s) => s.state === 'pending').length >= run.limits.items ? T.itemLimit(run.limits.items)
              : T.failures(run.failures, run.limits.failures);
  const R = T.rows;
  const loose = git === null ? T.gitUnread : git.loose.length === 0 ? T.none : git.loose.map((c) => `\`${c.sha}\` ${cell(cut(c.subject, 60))}`).join(' · ');
  const changed = git === null ? T.gitUnread : git.branch === run.branch ? String(git.changed) : T.onOther(git.branch ?? '—');
  const pushed = run.pushed === '' ? T.no : `${t(run.pushed)}${git !== null && git.remote && git.unpushed > 0 ? T.unpushed(git.unpushed) : ''}`;

  const label = (v: View): string => {
    const L = T.label;
    if (v.rec.state === 'done') return L.done as string;
    if (v.rec.state === 'parked') return L.parked as string;
    if (v.item === null) return L.missing as string;
    const base = typeof L[v.item] === 'string' ? (L[v.item] as string) : (L.closed as (s: string) => string)(v.item);
    return `${base}${v.item === 'In progress' && v.qc === 'FAIL' ? (L.qcFail as string) : ''}${v.current ? (L.current as string) : ''}`;
  };
  const finishedItem = (v: View): boolean => v.item === 'QC PASS' || v.item === 'Done (no QC)';
  const left = (v: View): string => {
    if (v.rec.state === 'done') return T.leftDone;
    if (v.rec.state === 'parked') return T.leftParked;
    if (v.item === null || (NOT_OPEN.includes(v.item) && !finishedItem(v))) return T.leftClosed;
    if (finishedItem(v)) return v.current ? T.leftFinishedLive(run.id, v.rec.id) : T.leftFinishedEnded;
    return v.current ? T.leftOn : st.live ? T.leftWaits : T.leftNotReached;
  };
  const story = (v: View): string[] => {
    const detail = v.rec.state === 'done' ? T.doneDetail(v.rec.commit, t(v.rec.at))
      : v.rec.state === 'parked' ? T.parkedDetail(t(v.rec.at), cell(v.rec.reason))
        : T.progress(v.reviewed, v.units, v.qc ?? T.qcNone);
    const out = [`### ${v.n}. ${v.rec.id} — ${label(v)}`, '', `- **${T.state}:** ${detail}`];
    if (v.commits.length > 0) out.push(`- **${T.commits}:** ${v.commits.map((c) => `\`${c}\``).join(', ')} (${T.notMarked})`);
    out.push(`- **${T.left}:** ${left(v)}`, '');
    if (v.choices.length > 0) {
      out.push(T.choices(v.choices.length), '', ...T.choiceHead);
      for (const c of v.choices) {
        const at = c.options.indexOf(c.chosen);
        const q = `${c.ac !== '—' && c.ac !== '' ? `${cell(c.ac)}: ` : ''}${cell(c.question)}`;
        out.push(`| ${c.n} | ${q} | ${c.options.map((o, i) => `(${letter(i)}) ${cell(o)}`).join(' · ')} | ${at < 0 ? cell(c.chosen) : `(${letter(at)})`} | ${cell(c.why)} |`);
      }
      out.push('');
    }
    if (v.waiting.length === 0) out.push(T.findingsNone, '');
    else {
      out.push(T.findings(v.waiting.length), '', ...T.findingHead);
      for (const f of v.waiting) out.push(`| ${f.id} | ${f.severity} | ${cell(f.where)} | ${cell(f.text)} | ${f.pointer === null ? T.noDecision : T.discovered(cell(f.pointer))} |`);
      out.push('');
    }
    if (v.approvals.length === 0) out.push(T.approvalsNone, '');
    else out.push(T.approvals(v.approvals.length), '', ...v.approvals.map((a) => `- ${t(a.at)} · ${cell(a.gate)}`), '');
    return out;
  };

  const wanted: string[] = [];
  for (const v of views) {
    const open = v.waiting.filter((f) => f.pointer === null).length;
    if (open > 0) wanted.push(T.decide(open, v.rec.id, owner));
    if (v.waiting.length - open > 0) wanted.push(T.readDiscovered(v.waiting.length - open, v.rec.id));
  }
  if (decided.length > 0) wanted.push(T.readChoices(decided.length));
  const refusal = shipRefusal(run, now, stopped);
  if (o.forPr === true) wanted.push(T.reviewThis);
  else if (st.live) wanted.push(T.liveShip(run.id, st.current));
  else if (done === 0) wanted.push(T.nothingDone);
  else if (run.pr !== '') wanted.push(T.review(run.pr));
  else if (refusal === null) wanted.push(run.pushed === '' ? T.pushAndPr(run.id) : T.prOnly(run.id));
  else {
    const why = stopped || run.stoppedAt !== undefined ? endedWhy : T.deadlinePassed(t(run.deadline));
    wanted.push(T.byHand(why, `git push --set-upstream origin ${shellWord(run.branch)}`, `gh pr create --draft --base ${shellWord(run.base.branch)} --head ${shellWord(run.branch)} --body-file ${AUTOPILOT_DIR}/${run.id}/pr-body.md`));
  }
  const notReached = st.live ? [] : views.filter((v) => v.rec.state === 'pending' && v.item !== null && !NOT_OPEN.includes(v.item)).map((v) => v.rec.id);
  if (notReached.length > 0) wanted.push(T.newRun(owner, notReached.join(',')));

  const other = o.lang === undefined && chat !== '' && lang === 'en' && !/\benglish\b|^en(-|$)/i.test(chat) && /^[\p{L}][\p{L}\p{M} ()-]{0,39}$/u.test(chat) ? [T.otherLanguage(chat), ''] : [];
  const lines = [
    T.title(run.id), '', `> ${first}`, '', T.written(t(now.toISOString()), zoneName(zone, now)), '', ...other,
    T.ended, '', '| | |', '|---|---|',
    `| ${R.ended} | ${cell(endedWhy)} |`, `| ${R.by} | ${cell(run.by)} |`, `| ${R.started} | ${t(run.started)} |`, `| ${R.deadline} | ${t(run.deadline)} |`,
    `| ${R.branch} | ${T.branchFrom(run.branch, cell(run.base.branch), run.base.sha.slice(0, 12))} |`, ...(o.forPr === true && run.pushed === '' ? [] : [`| ${R.pushed} | ${pushed} |`]), `| ${R.pr} | ${o.forPr === true ? T.thisOne : run.pr === '' ? T.notOpened : cell(run.pr)} |`,
    `| ${R.limits} | ${T.limits(run)} |`, `| ${R.loose} | ${loose} |`, `| ${R.changed} | ${changed} |`, '',
    T.stories, '', ...views.flatMap(story),
    T.wanted, '', ...(wanted.length === 0 ? [T.nothing] : wanted.map((w, i) => `${i + 1}. ${w}`)), '',
    T.notMeasured, '', ...T.measured.map((m) => `- ${m}`), '',
  ];
  return { text: lines.join('\n'), first };
}
