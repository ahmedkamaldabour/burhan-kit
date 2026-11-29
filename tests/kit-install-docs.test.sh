#!/usr/bin/env bash
# The install step in the words of the docs: one command to run, then open the agent and say start; a private copy in .burhan/kit/ when there is no package.json.
. "$(dirname "$0")/lib.sh"
cd "$T_ROOT" || exit 1

EN=README.md
AR=README.ar.md
PRIV='node .burhan/kit/node_modules/burhan-kit/dist/cli.js'

# The Quick start: the first step is one command in one code block, the second is a new agent session and `start`.
quick() { sed -n '/^## Quick start/,/^## Your first task/p;/^## ابدأ بسرعة/,/^## أول مهمة ليك/p' "$1"; }
for f in "$EN" "$AR"; do
  q="$(quick "$f")"
  check "$f quick start is not empty (never a pass on nothing)" "$q" has 'npx burhan-kit'
  fence="$(printf '%s\n' "$q" | awk '/^   ```bash/{on=1; next} /^   ```/{if(on){exit}} on{print}')"
  check "$f first step is one command: npx burhan-kit" "$fence" has 'npx burhan-kit'
  check "$f first step block holds exactly one line" "$(printf '%s\n' "$fence" | grep -c .)" has 1
  check "$f quick start says start for the second step" "$q" has '`start`'
  check "$f quick start no longer asks the person to install the kit" "$q" lacks 'npm i -g burhan-kit'
  check "$f names the private copy command" "$(cat "$f")" has "$PRIV"
  check "$f names the private folder" "$(cat "$f")" has '.burhan/kit/'
  check "$f does not say burhan leaves npm to you" "$(cat "$f")" lacks 'does not run npm'
done
check "English README: the install writes no file when it fails" "$(cat "$EN")" has 'writes no file'
check "English README: a teammate runs init once for their own copy" "$(cat "$EN")" has 'a teammate who clones the project runs'
check "Arabic README: a teammate runs init once for their own copy" "$(cat "$AR")" has 'زميل بيعمل clone للمشروع'
check "English README: upgrade only updates a private copy" "$(cat "$EN")" has '`upgrade` only updates a private copy that is older than this CLI'

for f in handbook/en/handbook.html handbook/handbook.html; do
  check "$f names the private copy command" "$(cat "$f")" has "$PRIV"
  check "$f names the private folder" "$(cat "$f")" has '.burhan/kit/'
  check "$f lacks the old install sentence" "$(cat "$f")" lacks 'npm i -g burhan-kit'
done

cfg="$(cat docs/configuration.md)"
check "configuration: the private copy command" "$cfg" has "$PRIV"
check "configuration: the prefix install" "$cfg" has 'npm i --prefix .burhan/kit burhan-kit@<version>'
check "configuration: upgrade never changes package.json" "$cfg" has '`upgrade` never changes `package.json`'
check "configuration: a burhan in an _npx folder is not an install" "$cfg" has 'is npx'"'"'s own temporary copy'
check "features: init and setup install the kit first" "$(cat docs/features.md)" has '`init` and `setup` also install the kit in the project first'

# The root .gitignore block (sub-unit 6): the docs say what burhan adds, when it does not, and who removes it.
check "English README: the block in the root .gitignore" "$(cat "$EN")" has 'one marked block at the end of that file'
check "Arabic README: the block in the root .gitignore" "$(cat "$AR")" has 'بلوك واحد معلَّم في آخر الملف'
check "configuration: the block markers" "$cfg" has '`# burhan:start` and `# burhan:end`'
check "configuration: burhan never creates a root .gitignore" "$cfg" has 'burhan never creates a root `.gitignore`'
check "configuration: the old claim that the root .gitignore is never changed is gone" "$cfg" lacks 'without changing existing text or the root `.gitignore`'
check "configuration: /kit/ is a rule of .burhan/.gitignore" "$cfg" has '`/discovery/` and `/kit/` rules'
check "English handbook: the root .gitignore gets one marked block" "$(cat handbook/en/handbook.html)" has 'add one marked block to your root <code>.gitignore</code>'
check "Arabic handbook: the root .gitignore gets one marked block" "$(cat handbook/handbook.html)" has 'بلوك واحد معلَّم في الـ <code>.gitignore</code>'

t_summary
