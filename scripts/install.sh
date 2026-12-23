#!/bin/bash
set -euo pipefail
umask 077
version=0.1.0
localdir=
if [[ ${1:-} == --version ]]; then version=${2:?version required}
elif [[ ${1:-} == --local ]]; then localdir=${2:?directory required}
elif [[ $# -gt 0 ]]; then echo 'Usage: bash install.sh [--local DIR | --version X.Y.Z]' >&2; exit 2
fi
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
if ! command -v node >/dev/null || ! node -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major>22||major===22&&minor>=14?0:1)'; then
  echo 'Install a supported Node.js release (22.14+): https://nodejs.org/en/download' >&2
  exit 2
fi
[[ "$(id -u)" != 0 ]] || { echo 'Run as your regular user without sudo.' >&2; exit 2; }
work=$(mktemp -d "${TMPDIR:-/tmp}/preqa.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
archive=preqa-v$version.tar.gz
for name in SHA256SUMS "$archive"; do
  if [[ -n "$localdir" ]]; then
    cp "$localdir/$name" "$work/$name"
  else
    curl -q --proto '=https' --proto-redir '=https' -fsSL --max-time 120 --retry 2 "https://github.com/lmmzzh/preqa/releases/download/v$version/$name" -o "$work/$name"
  fi
done
cd "$work"
expected=$(awk -v a="$archive" '$2==a {print $1}' SHA256SUMS)
[[ "$expected" =~ ^[a-f0-9]{64}$ && $(shasum -a 256 "$archive" | awk '{print $1}') == "$expected" ]] || {
  echo 'Archive checksum mismatch' >&2; exit 2
}
mkdir payload
tar -xzf "$archive" -C payload
[[ $(node payload/dist/cli.js --version) == "$version" ]]
node payload/dist/cli.js --activate
