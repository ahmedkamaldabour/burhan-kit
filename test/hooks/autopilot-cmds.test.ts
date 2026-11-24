import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autopilotRuns, fenceBreaks } from '../../src/hooks/core/autopilot-cmds.mjs';

const OWN = ['autopilot/run-one'];

test('autopilot subcommands are read at command position, through every way the kit command is called (AC-06)', () => {
  assert.deepEqual(autopilotRuns(['burhan autopilot start --by dev-dabour --stories foo']), ['start']);
  assert.deepEqual(autopilotRuns(['burhan-kit autopilot status run-one']), ['status']);
  assert.deepEqual(autopilotRuns(['npx burhan-kit autopilot start --by dev-dabour']), ['start']);
  assert.deepEqual(autopilotRuns(['npx --yes burhan-kit autopilot stop run-one']), ['stop']);
  assert.deepEqual(autopilotRuns(['node dist/cli.js autopilot start --by dev-dabour']), ['start']);
  assert.deepEqual(autopilotRuns(['./node_modules/.bin/burhan autopilot start']), ['start']);
  assert.deepEqual(autopilotRuns(['FOO=1 sudo burhan autopilot start']), ['start']);
  assert.deepEqual(autopilotRuns(['cd x && burhan autopilot status; burhan autopilot report run-one']), ['status', 'report']);
  assert.deepEqual(autopilotRuns(['echo $(burhan autopilot start)']), ['start']);
});

test('a command that only carries the words is not that command (AC-06)', () => {
  for (const cmd of [
    'git commit -m "burhan autopilot start"', "echo 'burhan autopilot start'", 'grep -n "autopilot start" docs/features.md', 'cat notes.md # burhan autopilot start',
    'burhan item list', 'burhan guide', 'cat <<EOF\nburhan autopilot start\nEOF', 'node scripts/run.mjs autopilot start', 'burhan',
  ]) assert.deepEqual(autopilotRuns([cmd]), [], cmd);
});

test('a push of the run\'s own branch is not a fence break; any other push, a force push, a merge, a tag, a pull request merge, a publish and a checkout of a protected branch are (AC-09)', () => {
  const quiet = [
    'git push origin autopilot/run-one', 'git push -u origin autopilot/run-one', 'git push --set-upstream origin autopilot/run-one', 'git -C . push origin "autopilot/run-one"',
    'git commit -m "git push origin main"', 'git status', 'git checkout autopilot/run-one', 'git checkout -b autopilot/run-two', 'git tag -l', 'git tag --list "v*"',
    'echo git merge main', 'gh pr create --draft', 'gh pr view 3', 'npm test', 'npm run lint', 'git log main', 'git diff main',
  ];
  for (const cmd of quiet) assert.deepEqual(fenceBreaks([cmd], OWN), [], cmd);
  const loud: Array<[string, RegExp]> = [
    ['git push origin main', /^git push origin main$/], ['git push', /^git push$/], ['git push origin HEAD', /git push origin HEAD/], ['git push origin autopilot/run-one:main', /autopilot\/run-one:main/],
    ['git push --force origin autopilot/run-one', /--force/], ['git push -f origin autopilot/run-one', /-f/], ['git push --force-with-lease origin autopilot/run-one', /force-with-lease/],
    ['git push origin +autopilot/run-one', /\+autopilot/], ['git push origin autopilot/run-one autopilot/other', /autopilot\/other/], ['git push --tags origin autopilot/run-one', /--tags/],
    ['git push --delete origin autopilot/run-one', /--delete/], ['git push origin autopilot/other', /autopilot\/other/],
    ['git merge main', /^git merge main$/], ['git tag v1.0.0', /^git tag v1.0.0$/], ['gh pr merge 12 --squash', /^gh pr merge 12 --squash$/], ['npm publish', /^npm publish$/], ['pnpm publish --tag next', /pnpm publish/],
    ['git checkout main', /^git checkout main$/], ['git switch prod', /^git switch prod$/], ['git checkout production', /production/],
    ['cd x && git push origin main', /git push origin main/], ['git -C /tmp push origin main', /git push origin main/], ['sudo git push origin main', /git push origin main/],
  ];
  for (const [cmd, shown] of loud) {
    const r = fenceBreaks([cmd], OWN);
    assert.equal(r.length, 1, cmd);
    assert.match(r[0]!, shown, cmd);
  }
});

test('the protected branches are the ones given, and a long command is cut (AC-09)', () => {
  assert.deepEqual(fenceBreaks(['git checkout develop'], OWN, ['develop']), ['git checkout develop']);
  assert.deepEqual(fenceBreaks(['git checkout main'], OWN, ['develop']), []);
  const long = fenceBreaks([`git push origin ${'x'.repeat(200)}`], OWN)[0]!;
  assert.ok(long.length <= 70 && long.endsWith('…'), long);
});

test('a plain push, merge, tag or gh merge after a shell keyword, a group, a substitution, eval or xargs is a fence break; a word that only carries it is not (AC-09)', () => {
  const loud: Array<[string, RegExp]> = [
    ['if true; then git push origin main; fi', /^git push origin main$/], ['for b in x; do git push origin main; done', /^git push origin main$/],
    ['if x; then gh pr merge 3; fi', /^gh pr merge 3$/], ['if x; then :; else git merge main; fi', /^git merge main$/], ['while false; do git tag v1; done', /^git tag v1$/],
    ['{ git push origin main; }', /^git push origin main$/], ['( git push origin main )', /^git push origin main$/], ['! git merge main', /^git merge main$/],
    ['echo `git push origin main`', /git push origin main/], ['echo $(git push origin main)', /git push origin main/], ['x=$(git tag v1)', /git tag v1/],
    ['eval "git push origin main"', /^git push origin main$/], ["eval 'git merge main'", /^git merge main$/], ['echo "`git push origin main`"', /git push origin main/],
    ['echo origin | xargs git push origin main', /^git push origin main$/], ['xargs -n1 git tag v1', /^git tag v1$/], ['git status && { git push origin main; }', /^git push origin main$/],
  ];
  for (const [cmd, shown] of loud) {
    const r = fenceBreaks([cmd], OWN);
    assert.equal(r.length, 1, cmd);
    assert.match(r[0]!, shown, cmd);
  }
  const quiet = [
    'echo "then git push origin main"', 'git commit -m "do git push origin main"', "echo 'eval git push origin main'", 'git commit -m \'run `git push origin main` later\'',
    'if true; then git push origin autopilot/run-one; fi', '{ git push -u origin autopilot/run-one; }', 'echo eval', 'cat <<EOF\n`git push origin main`\nEOF',
    'xargs -n1 echo hi', 'echo "$(echo fine)"',
  ];
  for (const cmd of quiet) assert.deepEqual(fenceBreaks([cmd], OWN), [], cmd);
});
