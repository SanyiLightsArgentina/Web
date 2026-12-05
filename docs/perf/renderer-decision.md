# Renderer decision: React DOM ships, Redact stays behind the switch

Issue #35, the last step of tracking issue #37. Both renderers were built from the
same commit and measured against the same mock backend. **React DOM remains the
default** because Redact did not improve cold entry consistently and it regressed
several interactions that already meet the #20 baseline. Redact stays available
with `RENDERER=redact` and `bun run build:redact`; nothing is deleted.

- **Date:** 2026-12-05
- **Commit:** `652d46bff60f1527fee78f5b84a9bee0c687a674` (`main` when measured)
- **Tooling:** Playwright 1.65.2 (Chromium 159.0.8154.6), React Doctor 0.9.23,
  Node v22.23.3, Bun 1.4.6-canary.1 (`1.4.5-canary.20261204.1` pin)
- **Machine:** Intel Xeon Skylake (IBRS, no TSX), 2 vCPU, 3.7 GB RAM, Linux. This
  is a shared box; load average moved between ~1.5 and ~3.5 during the runs, so
  the medians (not single runs) are the comparison point.

## Measured conditions

- One production build per renderer from the same commit:
  `VITE_PUBLIC_SUPABASE_URL=http://127.0.0.1:8091
  VITE_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key bun run build:react-dom` and the
  same with `bun run build:redact`.
- `scripts/dev-mock/server.mjs` on port 8091, reading the real catalog through
  the anonymous key. Both preview builds ran at the same time (`vite preview` on
  8090 for React DOM and 18092 for Redact) so neither renderer paid for a cold
  server or a different backend.
- Cold entries used a fresh browser context with the HTTP cache disabled through
  CDP. Warm navigation kept the cache. No CPU or network throttling.
- Cold entry, warm navigation and typing: three runs per scenario, repeated in
  six interleaved rounds (`DOM → Redact` and `Redact → DOM` alternating) and
  reduced with the median of the per-round medians.
- Forms, portals and Suspense flows: five interleaved runs per scenario with the
  same selectors and page-ready predicates. Lazy tabs and overlays were opened
  without a hover so the cold chunk path is included. Every flow also asserted
  the expected UI (workspace visible, dialog/listbox/sheet open, toast text,
  preview rendered), so a timing is only recorded for a working interaction.
- `/lista/:token` used the token printed by the mock. Bundle bytes came from
  `bun run perf:bytes` on each build manifest (Brotli quality 11, each asset
  counted once).

## Bundle bytes

Brotli quality 11; each asset counted once.

| Route              | React DOM cold-entry JS | Redact cold-entry JS | React DOM route startup | Redact route startup | First-view CSS |
| ------------------ | ----------------------: | -------------------: | ----------------------: | -------------------: | -------------: |
| `/`                |                188.7 kB |             154.5 kB |                  0.0 kB |               0.0 kB |        11.4 kB |
| `/productos`       |                207.2 kB |             173.0 kB |                 18.5 kB |              18.5 kB |        11.4 kB |
| `/producto/:model` |                204.1 kB |             170.1 kB |                 15.3 kB |              15.6 kB |        11.4 kB |
| `/lista/:token`    |                214.1 kB |             180.2 kB |                 25.4 kB |              25.7 kB |        11.4 kB |

The whole saving is the renderer runtime: the shell drops from 188.7 kB to
154.5 kB and route startup JS is unchanged. It does not make cold entry pass the
150 kB report-only budget: `/` is still 4.5 kB over and the other routes remain
over. Total raw JS is 724.6 → 565.0 kB on `/`, 774.4 → 614.1 kB on `/productos`,
766.4 → 606.4 kB on `/producto/:model` and 800.1 → 638.8 kB on `/lista/:token`.
These builds include the Supabase client, as production does; a build with no
Supabase URL lets the bundler remove that client and reports ~50 kB less shell
JS, which is why these numbers are higher than the #34 smoke-build table. The
CI budgets job builds with a placeholder Supabase URL for the same reason.

## Cold entry (fresh context, cache disabled)

Median of six interleaved rounds; "usable" is the first paint after the route's
real content is visible.

| Route              | React DOM usable | Redact usable | React DOM LCP | Redact LCP | React DOM TTFB | Redact TTFB |
| ------------------ | ---------------: | ------------: | ------------: | ---------: | -------------: | ----------: |
| `/`                |           481 ms |        507 ms |        756 ms |     750 ms |           6 ms |        7 ms |
| `/productos`       |           678 ms |        624 ms |        920 ms |     902 ms |           6 ms |        7 ms |
| `/producto/:model` |           651 ms |        615 ms |        648 ms |     638 ms |           6 ms |        6 ms |
| `/lista/:token`    |           434 ms |        445 ms |        544 ms |     516 ms |           7 ms |        7 ms |

Redact is 10–28 ms faster on the catalog, product and price-list LCP and 36–54 ms
faster on catalog/product usable time, but it is 11 ms slower on price-list
usable time, 26 ms slower on home usable time, and its route-startup bytes are
unchanged. That is not a clear cold-entry win: the
home route is the most common entry and the other differences are close to the
run-to-run spread on this box. The catalog read still crosses the mock to the
real project, which adds network variance to every route.

## Warm navigation (cached, trigger to visible content)

Median of six interleaved rounds. This is the same flow as
`scripts/verification/catalog-return.mjs`: home → catalog, filter `SPL`, page 2,
open a product, return by link and by browser back.

| Measurement                      | React DOM | Redact |
| -------------------------------- | --------: | -----: |
| Home → catalog                   |    126 ms | 154 ms |
| Catalog → product                |     41 ms |  98 ms |
| Product → catalog (back link)    |     39 ms |  76 ms |
| Product → catalog (browser back) |     39 ms |  56 ms |

Redact is 1.4–2.4× slower on every hop. The #20 local-production baseline was
125 / 58 / 34 / 35 ms, which React DOM still matches; Redact misses it. Query,
page and scroll restoration stayed correct under both renderers.

## Typing while filtering (input latency)

Full catalog (70 products), typing `LED` into the search box, which drops the
list to 52 products. One sample per keystroke: double `requestAnimationFrame`
after the capture-phase `input` event. Median of 54 samples (9 keystrokes ×
6 rounds).

| Measurement                                | React DOM |   Redact |
| ------------------------------------------ | --------: | -------: |
| Input → paint, median                      |     22 ms |    43 ms |
| Input → paint, per-round medians           | 20–23 ms¹ | 40–47 ms |
| Event Timing input max (≥ 16 ms threshold) |    184 ms |   184 ms |

¹ One round on the shared box had a 45 ms DOM median (a single slow frame);
the other five rounds were 20–23 ms. Redact was 40–47 ms in every round. The p95
is not a stable comparison here because one shared-box outlier moved it, so the
median and the per-round range are the evidence. Redact roughly doubles
per-keystroke input latency and misses the 20–21 ms #20 baseline; React DOM holds
it.

## Forms, portals and Suspense flows

Five interleaved runs per scenario; median shown. All flows passed functionally
under both renderers. "Lazy" rows open a code-split panel without a hover first.

| Scenario                                            | React DOM | Redact |
| --------------------------------------------------- | --------: | -----: |
| Admin login (submit → workspace)                    |    401 ms | 560 ms |
| Empty login → error toast                           |     36 ms |  47 ms |
| Lazy admin tab: Products → Price list               |    359 ms | 181 ms |
| Lazy admin tab: Products → Metrics                  |    430 ms | 265 ms |
| Product form open                                   |     72 ms | 105 ms |
| Product form category select (portal)               |    177 ms | 173 ms |
| Product media URL → full preview dialog (portal)    |    122 ms | 114 ms |
| CSV file → upload preview (parse + diff)            |     78 ms | 110 ms |
| Quote list sheet (lazy overlay)                     |    437 ms | 168 ms |
| Search dialog (lazy overlay)                        |    536 ms | 263 ms |
| Mobile menu sheet (lazy overlay)                    |    475 ms | 368 ms |
| Contact: product "Cotizar por WhatsApp" → popup URL |     32 ms |  44 ms |

Redact is clearly faster when a lazy tab or overlay opens (React DOM pays more
for the router transition/Suspense path), and the Radix select/media dialog are
equivalent. It is slower on login, product-form open, CSV parsing and the
contact flow. There is no tooltip instance in the app (only the unused
`components/ui/tooltip` primitive), so tooltips had nothing to measure.

## React Doctor traces

One slow interaction at a time, typed filter on `/productos`, with the pinned
CLI. Production builds do not expose component render timings, so these traces
are used for long tasks/interactions, not for the decision on their own.

```bash
# React DOM: build:react-dom, serve dist with vite preview, and in an interactive terminal:
bun run react-doctor scan "http://127.0.0.1:8090" --format json \
  --trace-out dom-typing.json.gz
# Redact: same with build:redact on http://127.0.0.1:18092:
bun run react-doctor scan "http://127.0.0.1:18092" --format json \
  --trace-out redact-typing.json.gz
```

The trace is produced after typing `LED` at 120 ms per character. The
compressed traces are ~2 MB each and are not committed; the command above
reproduces them.

| Trace            | Interactions | Worst interaction | Long frames | Total blocking |     LCP | Warning                                                         |
| ---------------- | -----------: | ----------------: | ----------: | -------------: | ------: | --------------------------------------------------------------- |
| React DOM typing |            4 |            176 ms |          33 |        1934 ms | 1368 ms | production build needs `react-dom/profiling` for render timings |
| Redact typing    |            4 |            136 ms |          22 |         880 ms | 1044 ms | **no React renderer detected**                                  |

The Redact warning matters for operations: React Doctor cannot attribute renders
to components under Redact, so the component-level diagnostics used in this repo
stop working if Redact ships. The single-trace totals also move with the shared
box (LCP and blocking varied by hundreds of ms between runs); they are
supporting evidence, not the comparison.

## Decision

**Ship React DOM.** The issue's rule is: ship Redact only when cold entry
improves and every listed interaction holds its baseline. Cold entry is mixed —
better on catalog/product/price-list LCP, worse on home usable time, with the
same route-startup bytes — and the interactions do not hold: typing is ~2×
slower, every warm navigation hop is slower, and login, product form, CSV upload
and contact also regress. The lazy-tab and overlay wins are real but not enough
to override the regressions in the paths visitors use most.

React DOM is already the default. This PR keeps it, records the numbers above,
and adds a focused test that fails if the default or the `RENDERER` switch
changes silently.

## Release, 72 h watch and rollback

- **Release:** production still builds with `bun run build`, so `RENDERER` is
  unset and the default stays React DOM. This PR does not change runtime
  behaviour; it records the decision and keeps Redact buildable.
- **72 h field watch:** open the admin **Métricas** tab (#36) and group by
  release and renderer. Watch p75 LCP (≤ 2.5 s), INP (≤ 200 ms), CLS (≤ 0.1) and
  cached navigation (≤ 200 ms) per route template, plus sample counts per route.
  Compare the release that contains this PR with the previous release. Any p75
  INP or LCP regression is a rollback trigger.
- **Rollback:** revert this PR (`git revert`) or use Vercel instant rollback;
  neither changes customer URLs or the data layer. Redact can still be tested
  without a merge with `RENDERER=redact bun run build:redact` (preview only), or
  by flipping the build switch in a follow-up if later data reverses this
  decision.
- **Do not ship Redact to production** without a new measurement that clears the
  same rule.

## Reproduce

```bash
bun install
bunx playwright install chromium

# Two builds from the same commit, both pointed at the local mock.
VITE_PUBLIC_SUPABASE_URL=http://127.0.0.1:8091 \
  VITE_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key bun run build:react-dom
VITE_PUBLIC_SUPABASE_URL=http://127.0.0.1:8091 \
  VITE_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key bun run build:redact
bun run perf:bytes                 # run once per build/outDir

# Mock on 8091; serve each build on its own port:
DEV_MOCK_PORT=8091 node scripts/dev-mock/server.mjs        # prints the price-list token
npx vite preview --port 8090 --strictPort                  # React DOM dist
npx vite preview --port 18092 --strictPort                 # Redact dist

# Primary harness, same command per build:
PERF_BASE_URL=http://127.0.0.1:8090 \
  PERF_PRICE_LIST_TOKEN="<token>" PERF_RUNS=3 bun run perf:scenarios
PERF_BASE_URL=http://127.0.0.1:18092 \
  PERF_PRICE_LIST_TOKEN="<token>" PERF_RUNS=3 bun run perf:scenarios
```

The forms/portals/Suspense matrix used the same Playwright selectors as
`scripts/verification/admin-lazy-tabs.mjs` and the app's real labels (`#username`,
`#password`, `Agregar Producto`, `#category`, `Cotizar`, `Cotizar lista (1)`,
`Buscar productos`, `Abrir menú`, `Subir lista nueva`, `Elegir planilla`). The
React Doctor command is in the traces section.

## Out of scope

No routes, data fetching, router files, migrations, Spanish copy, prices or
Supabase schema/RLS/Storage changed for this decision. The only code change is
the pure renderer resolver used by `vite.config.ts` plus its test, so the default
and the switch stay explicit.
