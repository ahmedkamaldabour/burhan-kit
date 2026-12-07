import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent } from '../bootstrap.js';
import { setupOutside, type PlannedFile } from '../install.js';
import { parseConfig } from '../config.js';
import { messages, type Messages } from './messages.js';
import type { SetupPlan } from './engine.js';
import { aboveHint, hiddenFolderFix, listedFiles, privateRuleLines } from '../committed-files.js';

const AGENT_OF: Record<string, string> = { 'CLAUDE.md': 'claude', 'AGENTS.md': 'codex', '.claude/settings.json': 'claude', '.codex/hooks.json': 'codex' };

function describe(f: PlannedFile, m: Messages): string {
  const created = f.action === 'create';
  if (f.action === 'remove') return m.what.removed;
  switch (f.kind) {
    case 'kit': return m.what.kit(created);
    case 'config': return f.rel.endsWith('bindings.md') ? m.what.bindings(created) : m.what.config(created);
    case 'hooks': return m.what.hooks(created, AGENT_OF[f.rel] ?? 'agent');
    case 'bootstrap': return m.what.bootstrap(created);
    case 'gitignore': return m.what.gitignore;
    case 'rootignore': return m.what.rootGitignore;
    case 'state': return m.what.state;
    default: return m.what.managed(created);
  }
}

/** Kit files are listed at directory level; show them as one line, keyed on WORKFLOW.md. */
function collapse(files: PlannedFile[]): PlannedFile[] {
  const out: PlannedFile[] = [];
  let kit: PlannedFile | null = null;
  for (const f of files) {
    if (f.kind !== 'kit') { out.push(f); continue; }
    if (!kit) { kit = { rel: '.burhan/', existed: f.existed, action: f.action, kind: 'kit' }; out.unshift(kit); }
    if (f.rel === '.burhan/WORKFLOW.md') { kit.existed = f.existed; kit.action = f.action; }
  }
  return out;
}

/** The one setup explanation of the process skills, shared verbatim by summaries and agent instructions. */
export const skillsLine = (lang: 'en' | 'ar'): string => messages(lang).skills();

/** AC-06 / AC-03a / AC-05 / AC-18: what will change, the editable defaults, how to change or undo. Prints no setting names. */
export function renderSummary(p: SetupPlan, lang: 'en' | 'ar', allowOutside = false): string {
  const m = messages(lang);
  const files = collapse(p.files);
  const out: string[] = [m.title(p.install.target), ''];
  const step = p.install.kit;
  if (step !== null && step.run !== null && step.kind !== 'say') out.push(m.kitStep(step.kind, step.command), '');
  for (const [action, head] of [['create', m.created], ['modify', m.changed], ['remove', m.removed]] as const) {
    const list = files.filter((f) => f.action === action);
    if (action === 'remove' && list.length === 0) continue;
    out.push(head);
    if (list.length === 0) out.push(`  ${m.none}`);
    for (const f of list) out.push(`  ${f.rel} — ${describe(f, m)}`);
    out.push('');
  }
  const cfg = parseConfig(p.config).values;
  const d = p.answers.docs;
  const docsLabel = d.kind === 'private' ? `${cfg.WF_DOCS_DIR}/ (${m.docsPrivate})` : d.kind === 'shared' ? `${cfg.WF_DOCS_DIR}/ (${m.docsShared})` : `${cfg.WF_DOCS_DIR}/ (${m.docsCustom})`;
  out.push(m.settings,
    `  ${m.agents(p.answers.agents)}`,
    `  ${m.mode(p.answers.mode)}`,
    `  ${m.docs(docsLabel)}`,
    `  ${m.discovery(`${cfg.WF_DISCOVERY_DIR}/`)}`,
    ...(p.answers.agents.length > 1 ? [`  ${m.reviewer(p.answers.reviewer ?? 'same')}`] : []),
    `  ${m.models}`,
    `  ${m.branches}`,
    `  ${m.check(cfg.WF_STACK_SETUP === 'pending', cfg.WF_CHECK_CMD || 'none')}`);
  out.push(`  ${skillsLine(lang)}`);
  if (p.existingHooks.length) out.push('', ...m.existingHooks(p.existingHooks));
  const { rootIgnore, shared } = p.install;
  const hasRoot = existsSync(join(p.install.target, '.gitignore'));
  if (rootIgnore !== null) out.push('', ...(rootIgnore.length > 0 ? m.rootGitignoreBlock(rootIgnore) : [m.rootGitignoreRemoved]));
  if (shared.problem !== null) out.push('', m.ignoreNotChecked(shared.problem));
  else if (shared.hiddenFolder !== null) out.push('', ...m.hiddenFolder(shared.hiddenFolder, hiddenFolderFix(shared.hiddenFolder)));
  else if (!hasRoot && shared.block!.length > 0) out.push('', ...m.noRootGitignore(privateRuleLines(shared.hidingRules), shared.block!, aboveHint(shared.hidingRules, shared.block!)));
  else if (shared.stillIgnored.length > 0) {
    const after = shared.stillRules.some((r) => r.source === '.gitignore');
    const below = shared.stillRules.some((r) => r.source !== '.gitignore' && !r.source.startsWith('../'));
    out.push('', ...m.stillIgnoredFiles(privateRuleLines(shared.stillRules), listedFiles(shared.stillIgnored).split('\n'), after, below));
  }
  if (shared.privateRules.length > 0) out.push('', ...m.privateIgnoreRules(privateRuleLines(shared.privateRules)));
  const outside = setupOutside(p.install);
  if (outside.length) out.push('', ...m.outsideWrites(outside, allowOutside));
  out.push('', m.changeUndo, outside.length ? m.nothingCommittedOutside(allowOutside) : m.nothingCommitted);
  if (p.answers.agents.includes('codex')) out.push('', m.codexTrust);
  out.push('', m.newAgentSession(p.install.target));
  return out.join('\n') + '\n';
}
