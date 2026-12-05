#!/bin/sh
# Read-only SQL against production Supabase: scripts/prod-query.sh "select ..."
# Links once into a cache folder outside the repo (linking writes a supabase/ folder)
# and reuses it on later calls. Never for DDL: schema changes go through migrations.
set -eu
[ $# -eq 1 ] || { echo 'usage: scripts/prod-query.sh "<sql>"' >&2; exit 2; }
REF=yxldaywdnpzpfeftctpr
DIR="${TMPDIR:-/tmp}/sanyi-supabase-link"
mkdir -p "$DIR"
cd "$DIR"
if [ "$(cat supabase/.temp/project-ref 2>/dev/null)" != "$REF" ]; then
  supabase link --project-ref "$REF" >/dev/null
fi
exec supabase db query --linked "$1"
