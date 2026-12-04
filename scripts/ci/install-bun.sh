#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
version="${1:-$(cd "$root" && node -p "require('./package.json').packageManager.replace(/^bun@/, '')")}"
prefix="${BUN_PIN_PREFIX:-${HOME}/.bun-pinned/${version}}"

if [[ ! -x "${prefix}/node_modules/.bin/bun" ]]; then
  mkdir -p "${prefix}"
  npm install --prefix "${prefix}" --no-save --no-audit --no-fund "bun@${version}" >&2
fi

installed="$(cd "$root" && node -p "require('${prefix}/node_modules/bun/package.json').version")"
if [[ "${installed}" != "${version}" && "${installed}" != "${version}+"* ]]; then
  echo "Expected bun@${version}, found bun@${installed}" >&2
  exit 1
fi

bun_bin="${prefix}/node_modules/.bin/bun"
"${bun_bin}" --version >&2
"${bun_bin}" --revision >&2

if [[ -n "${GITHUB_PATH:-}" ]]; then
  echo "${prefix}/node_modules/.bin" >> "${GITHUB_PATH}"
else
  printf 'export PATH="%s:$PATH"\n' "${prefix}/node_modules/.bin"
fi
