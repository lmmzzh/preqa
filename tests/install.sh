#!/bin/bash
# Execute only in a private HOME. No GitHub or registry requests.
set -eu
export COPYFILE_DISABLE=1
project=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/preqa-install.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export HOME="$work/user home"
export npm_config_offline=true
export npm_config_registry=https://127.0.0.1:1/
export PATH="$HOME/.local/bin:$PATH"
mkdir -p "$HOME" "$work/blank project/App.xcodeproj" "$work/node"
# Use the installed runtime without npm on PATH. macOS Homebrew may link resources relative to the executable.
ln -sf "$(command -v node)" "$work/node/node"
cd "$work/blank project"
pkg="$project/release/v0.1.0"
export PATH="$HOME/.local/bin:$work/node:/usr/bin:/bin:/usr/sbin:/sbin"
if command -v npm; then exit 1; fi
bash "$pkg/install.sh" --local "$pkg"
test "$(preqa --version)" = 0.1.0
bash "$pkg/install.sh" --local "$pkg"
preqa init --client codex </dev/null
preqa init --client claude --temporary </dev/null
preqa doctor
test -s "$HOME/.codex/skills/preqa/SKILL.md"
test -s "$HOME/.claude/skills/preqa/SKILL.md"
test "$(find . | wc -l | tr -d ' ')" = 2
preqa prepare --run trial
test -f "$HOME/Library/Application Support/PreQA/drafts/trial/plan.json"
preqa plan --plan "$project/examples/plan.json"
code=0
preqa import --plan "$project/examples/plan.json" --source "$project/examples" || code=$?
test "$code" = 1
report="$HOME/Library/Application Support/PreQA/runs/demo/report.html"
test -s "$report"
cp -R "$pkg" "$work/broken"
echo 'corrupt' >> "$work/broken/preqa-v0.1.0.tar.gz"
if bash "$work/broken/install.sh" --local "$work/broken"; then exit 1; fi
test "$(preqa --version)" = 0.1.0
# Simulate a new release, and an activation failure after switching current.
mkdir -p "$work/next"
tar -xzf "$pkg/preqa-v0.1.0.tar.gz" -C "$work/next"
for v in 0.1.1 0.1.2; do
  cd "$work/next"
  sed -i.bak -E "s/0[.]1[.][01]/$v/" package.json
  sed -i.bak "s/^version=.*/version=$v/" install.sh
  if [[ "$v" = 0.1.2 ]]; then
    printf '\nif (import.meta.url.includes("/0.1.2/")) process.exit(77)\n' >> dist/cli.js
  fi
  tar -czf "preqa-v$v.tar.gz" package.json dist skills LICENSE install.sh
  shasum -a 256 "preqa-v$v.tar.gz" > SHA256SUMS
  if [[ "$v" = 0.1.2 ]]; then
    if bash install.sh --local . ; then exit 1; fi
  else bash install.sh --local .; fi
  test "$(preqa --version)" = 0.1.1
done
preqa uninstall
test -f "$HOME/.codex/skills/preqa/SKILL.md"
preqa uninstall --yes
test ! -L "$HOME/.local/bin/preqa"
test ! -L "$HOME/.codex/skills/preqa"
test -f "$report"
test -f "$HOME/Library/Application Support/PreQA/drafts/trial/plan.json"
echo 'Installation lifecycle OK'
