import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/main.js';
import { parseConfig } from '../src/lib/config.js';
import { agentInstructions } from '../src/lib/setup/agent.js';
import { applySetup, currentAnswers, planSetup, recommended } from '../src/lib/setup/engine.js';
import { QUESTIONS } from '../src/lib/setup/messages.js';
import { scriptedPrompter, type Choice, type Prompter } from '../src/lib/setup/prompter.js';
import { runWizard } from '../src/lib/setup/wizard.js';
import { capture, tmpDir } from './helpers.js';

// Owner decision of 2026-11-24 (027-autopilot-mode): three modes are described at setup, auto is the recommended and default answer of a new setup, and autopilot is shown closed: it is a request, started per case.

const home = tmpDir('burhan-modes-home-');
const fresh = (): string => { const d = tmpDir('burhan-modes-'); spawnSync('git', ['init', '-q'], { cwd: d }); return d; };
const cfgOf = (t: string): Record<string, string> => parseConfig(readFileSync(join(t, '.burhan/workflow.config'), 'utf8')).values;
const answersFile = (v: unknown): string => { const f = join(tmpDir('burhan-modes-answers-'), 'a.json'); writeFileSync(f, JSON.stringify(v)); return f; };

test('a new project is recommended auto, and the mode question names three modes with autopilot closed, in English and in Arabic', () => {
  assert.equal(recommended(fresh(), home).mode, 'auto');
  const want = {
    en: [/autopilot, is closed here/, /answer all their questions once/, /without stopping and without asking for approvals/, /never merges or publishes/, /on request, case by case/],
    ar: [/autopilot، مقفول هنا/, /مرة واحدة/, /من غير ما يقف ومن غير ما يطلب موافقات/, /عمره ما بيعمل merge أو publish/, /حالة بحالة/],
  } as const;
  for (const lang of ['en', 'ar'] as const) {
    const q = QUESTIONS[lang].find((x) => x.id === 'mode')!;
    assert.deepEqual(q.options.map((o) => o.value), ['step', 'auto'], `${lang}: autopilot is not an option`);
    for (const re of want[lang]) assert.match(q.ask, re, lang);
    assert.match(q.options[1]!.hint ?? '', lang === 'en' ? /^recommended$/ : /^مقترح$/, `${lang}: auto is the recommended one`);
    assert.equal(q.options[0]!.hint, undefined, `${lang}: step is not`);
  }
});

test('the wizard starts the mode question on auto for a new project and a plain "use these" writes auto', async () => {
  const t = fresh();
  const scripted = scriptedPrompter(['choose', 'claude', 'auto', 'shared', 'beside', 'apply']);
  let initial = '';
  const p: Prompter = { ...scripted, select: async <T>(message: string, choices: Choice<T>[], start: T) => {
    if (/come back to you/.test(message)) initial = String(start);
    return scripted.select(message, choices, start);
  } };
  assert.equal(await runWizard(t, capture(t).io, p, 'en', home), 0);
  assert.equal(initial, 'auto');
  const u = fresh();
  assert.equal(await runWizard(u, capture(u).io, scriptedPrompter(['use', 'apply']), 'en', home), 0);
  assert.equal(cfgOf(u).WF_MODE_DEFAULT, 'auto');
});

test('a project that already has a mode keeps it: step stays step, and a config that says autopilot reads as step', async () => {
  const t = fresh();
  applySetup(planSetup(t, { agents: ['claude'], mode: 'step', docs: { kind: 'private' }, lang: 'en' }, home));
  assert.equal(currentAnswers(t)!.mode, 'step');
  assert.equal(await runWizard(t, capture(t).io, scriptedPrompter(['use', 'apply']), 'en', home), 0);
  assert.equal(cfgOf(t).WF_MODE_DEFAULT, 'step');
  const file = join(t, '.burhan/workflow.config');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^WF_MODE_DEFAULT=.*$/m, 'WF_MODE_DEFAULT="autopilot"'));
  assert.equal(currentAnswers(t)!.mode, 'step');
});

test('setup --answers refuses mode autopilot and says how it is started, writes nothing, and still takes step and auto', async () => {
  const t = fresh();
  const en = capture(t);
  assert.equal(await runCli(['setup', t, '--answers', answersFile({ agents: 'claude', mode: 'autopilot', docs: 'private' }), '--apply'], en.io), 2);
  assert.match(en.o.err, /^burhan: mode "autopilot" is not a setup choice: .*`burhan autopilot start --by <your name> --stories <ids>`; use "step" or "auto" here/);
  const ar = capture(t);
  assert.equal(await runCli(['setup', t, '--answers', answersFile({ agents: 'claude', mode: 'autopilot', docs: 'private' }), '--lang', 'ar', '--apply'], ar.io), 2);
  assert.match(ar.o.err, /mode "autopilot" مش اختيار في الـ setup/);
  assert.equal(existsSync(join(t, '.burhan')), false, 'nothing was written');
  for (const mode of ['step', 'auto']) {
    const d = fresh();
    assert.equal(await runCli(['setup', d, '--answers', answersFile({ agents: 'claude', mode, docs: 'private' }), '--apply'], capture(d).io), 0, mode);
    assert.equal(cfgOf(d).WF_MODE_DEFAULT, mode);
  }
});

test('the protocol for an agent recommends auto and carries the three-mode question with two choices', () => {
  const out = agentInstructions(fresh(), 'en', home);
  const json = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(out)![1]!) as { recommended: { mode: string }; questions: { id: string; text: string; choices: { value: string }[] }[] };
  assert.equal(json.recommended.mode, 'auto');
  const q = json.questions.find((x) => x.id === 'mode')!;
  assert.deepEqual(q.choices.map((c) => c.value), ['step', 'auto']);
  assert.match(q.text, /autopilot, is closed here/);
});

test('the setup text for an agent says autopilot is not a setup choice and a mode already set is kept', () => {
  // Tests run from .test-build/test, so the repository root is two levels up.
  const text = readFileSync(join(fileURLToPath(new URL('../../', import.meta.url)), 'kit/SETUP.md'), 'utf8').replace(/\s+/g, ' ');
  assert.ok(text.includes('The mode question names three modes: `step`, `auto` (recommended, and the default answer of a new setup) and `autopilot`, which is closed here.'));
  assert.ok(text.includes('Autopilot is not a setup choice and never a project default'));
  assert.ok(text.includes('an answers file whose mode is `autopilot` is refused. A project that already has a mode keeps it.'));
});
