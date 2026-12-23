#!/bin/bash
set -euo pipefail
export COPYFILE_DISABLE=1
v=$(node -p "require('./package.json').version")
out="release/v$v"
mkdir -p "$out"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/preqa-build.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/dist" "$tmp/skills/preqa"
for unit in cli report import install model; do cp "dist/$unit.js" "$tmp/dist/"; done
chmod +x "$tmp/dist/cli.js"
cp skills/preqa/SKILL.md "$tmp/skills/preqa/"
cp LICENSE package.json "$tmp/"
sed "s/^version=.*/version=$v/" scripts/install.sh > "$tmp/install.sh"
cp "$tmp/install.sh" "$out/"
tar -czf "$out/preqa-v$v.tar.gz" -C "$tmp" package.json dist skills install.sh LICENSE
cd "$out"
shasum -a 256 install.sh "preqa-v$v.tar.gz" > SHA256SUMS
cat SHA256SUMS
