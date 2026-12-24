- Catalog, Product media, admin, Site section, Price list, and Site metrics changes → [README task map](README.md#mapa-de-tareas) for entry points and verification.
- Run `bun run verify` before opening a PR.
- Seeing admin or price-list UI in a browser → `bun run dev:mock`, then `node scripts/screenshot.mjs` for a screenshot ([README](README.md#probar-sin-tocar-producción)).
- Changing the schema → edit `apps/api/src/schema.js`, run `bunx drizzle-kit generate` from `apps/api`, and run `bun run test:api`. Never edit a merged migration. Merging does not apply it: see [apps/api/README.md](apps/api/README.md).
- Production Worker, D1, R2, and panel accounts → [apps/api/README.md](apps/api/README.md).

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `SanyiLightsArgentina/Web`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage labels keep their default names (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root. See `docs/agents/domain.md`.
