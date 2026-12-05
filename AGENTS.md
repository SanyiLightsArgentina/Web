- Catalog, Product media, admin, Site section, Price list, and Site metrics changes → [README task map](README.md#mapa-de-tareas) for entry points and verification.
- Run `bun run verify` (`bun check`, `bun lint`, `bun fmt:check`, `bun test`, `bun run build`) before opening a PR.
- Seeing admin or price-list UI in a browser → `bun run dev:mock`, then `node scripts/screenshot.mjs` for a screenshot ([README](README.md#probar-sin-tocar-producción)).
- Changing the schema → `supabase migration new <name>` in [supabase/migrations](supabase/migrations/), add a check to `scripts/sql-test/` and run `bun run test:sql`; merging to `main` applies it through the Supabase GitHub integration. Never edit a merged migration or run schema SQL by hand.
- Production Supabase (SQL, Storage, keys) → [docs/supabase-ops.md](docs/supabase-ops.md); the `supabase` CLI is logged in.

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `SanyiLightsArgentina/Web`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage labels keep their default names (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
