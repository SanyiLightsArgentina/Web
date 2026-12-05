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
  the anonymous key. `.env.local` (or `SUPABASE_UPSTREAM_URL` +
  `SUPABASE_UPSTREAM_ANON_KEY`) must point at the real project, as in the #20
  baseline. Both preview builds ran at the same time (`vite preview` on 8090 for
  React DOM and 18092 for Redact) so neither renderer paid for a cold server or
  a different backend.
- Cold entries used a fresh browser context with the HTTP cache disabled through
  CDP. Warm navigation kept the cache. No CPU or network throttling.
- Cold entry and warm navigation: three runs per scenario, repeated in six
  interleaved rounds (rounds 1, 3 and 5 ran `DOM → Redact`; rounds 2, 4 and 6
  ran `Redact → DOM`) and reduced with the median of the six per-round medians.
  The per-round values are in the raw-samples appendix.
- Typing used the same rounds. The input → paint median pools all 54 samples
  (9 keystrokes × 6 rounds); Event Timing reports the median of the six
  per-round maxima.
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
after the capture-phase `input` event. The median pools all 54 samples
(9 keystrokes × 6 rounds); the per-round medians are shown separately for
stability.

| Measurement                                     | React DOM |   Redact |
| ----------------------------------------------- | --------: | -------: |
| Input → paint, pooled median                    |     22 ms |    43 ms |
| Input → paint, per-round medians                | 20–23 ms¹ | 40–47 ms |
| Event Timing input max (median of round maxima) |    184 ms |   184 ms |

¹ One round on the shared box had a 45 ms DOM median (a single slow frame);
the other five rounds were 20–23 ms. Redact was 40–47 ms in every round. The
pooled medians are 22 ms and 43 ms; the six per-round medians are 22.5 ms and
43.5 ms. Event Timing shows the median of the round maxima (184 ms both); the
overall maxima were 600 ms and 440 ms, moved by shared-box outliers. The p95 is
not a stable comparison here for the same reason, so the pooled median and the
per-round range are the evidence. Redact roughly doubles per-keystroke input
latency and misses the 20–21 ms #20 baseline; React DOM holds it.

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
| Metrics activity chart tooltip (hover)              |     28 ms |  20 ms |
| Contact: product "Cotizar por WhatsApp" → popup URL |     32 ms |  44 ms |

Redact is clearly faster when a lazy tab or overlay opens (React DOM pays more
for the router transition/Suspense path), and the Radix select/media dialog are
equivalent. It is slower on login, product-form open, CSV parsing and the
contact flow. The only tooltip in the app is the Metrics activity chart's inline
hover label (the Radix tooltip primitive is unused); it rendered inline under
both renderers, and the hover-to-visible samples are in the raw-samples
appendix.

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

The second build overwrites `dist`, so keep both builds and point each preview
at its own copy. `perf:bytes` reads the current `dist` manifest, so run it right
after each build. Use a fresh work directory so a repeated run cannot serve an
old copy through `cp -r` nesting.

```bash
bun ci
bunx playwright install chromium
WORK=/tmp/renderer-compare
rm -rf "$WORK" && mkdir -p "$WORK"

VITE_PUBLIC_SUPABASE_URL=http://127.0.0.1:8091 \
  VITE_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key bun run build:react-dom
cp -r dist "$WORK/dom"
bun run perf:bytes > "$WORK/dom-bytes.txt"

VITE_PUBLIC_SUPABASE_URL=http://127.0.0.1:8091 \
  VITE_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key bun run build:redact
cp -r dist "$WORK/redact"
bun run perf:bytes > "$WORK/redact-bytes.txt"
```

The mock runs in the foreground, so start it and both previews in three other
terminals. The build paths are absolute, so they do not depend on a shared shell
variable:

```bash
# Terminal 1: mock (prints the price-list token)
DEV_MOCK_PORT=8091 node scripts/dev-mock/server.mjs

# Terminal 2: React DOM
npx vite preview --port 8090 --strictPort --outDir /tmp/renderer-compare/dom

# Terminal 3: Redact
npx vite preview --port 18092 --strictPort --outDir /tmp/renderer-compare/redact
```

Then run the six interleaved rounds from the build terminal: DOM first on rounds
1, 3, 5 and Redact first on 2, 4, 6.

```bash
PERF_BASE_URL=http://127.0.0.1:8090 PERF_PRICE_LIST_TOKEN="<token>" \
  PERF_RUNS=3 PERF_OUTPUT=dom-round1.json bun run perf:scenarios
PERF_BASE_URL=http://127.0.0.1:18092 PERF_PRICE_LIST_TOKEN="<token>" \
  PERF_RUNS=3 PERF_OUTPUT=redact-round1.json bun run perf:scenarios
# Then reverse the order for round 2, swap back for round 3, and so on.
```

The cold-entry and warm-navigation tables use the median of the six per-round
medians. Typing pools the 54 input → paint samples (9 keystrokes × 6 rounds) and
takes their median; its Event Timing value is the median of the six per-round
maxima. The interaction matrix uses the median of its five runs. Each scenario
JSON keeps every run and sample; the raw per-round numbers are in the appendix.

The forms/portals/Suspense matrix used five interleaved runs per scenario
(alternating renderer order), a fresh browser context per run, cache on, and the
same selectors as `scripts/verification/admin-lazy-tabs.mjs`. Admin flows signed
in through `/admin` with the mock's any-credentials form and reused
`storageState`. The timing endpoint is the first animation frame where the ready
predicate is true, armed before the action; lazy tabs/overlays were clicked with
DOM `.click()`/`mousedown` without a hover so the chunk load is included.

| Scenario          | Action                                                                                | Ready when                                               |
| ----------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Admin login       | Fill `#username`/`#password`, submit                                                  | Product search input visible                             |
| Empty login toast | Dispatch empty form submit                                                            | Text `Ingresá el nombre de usuario`                      |
| Lazy admin tabs   | Click `Lista de precios` or `Métricas`                                                | Tab content text (`Subir lista nueva`, `Páginas vistas`) |
| Product form      | Click `Agregar Producto`                                                              | `.product-form-container`                                |
| Category select   | Click `#category`                                                                     | `[role="listbox"]`                                       |
| Media preview     | Add URL `/favicon.svg`, click `Ver imagen 1`                                          | `img[alt="Vista previa completa"]`                       |
| CSV upload        | `setInputFiles` with `sector,familia,nombre,precio\nLuces,Beam,Fixture de prueba,100` | Text `Publicar lista`                                    |
| Quote sheet       | Click a card `Cotizar`, then `Cotizar lista (1)`                                      | Dialog with `Lista de cotización`                        |
| Search dialog     | Click `Buscar productos`                                                              | Dialog with `Buscar Productos`                           |
| Mobile menu       | 390×844 viewport, click `Abrir menú`                                                  | Dialog with `Menú`                                       |
| Metrics tooltip   | Hover the activity chart                                                              | `.bg-popover` tooltip visible                            |
| Contact           | Stub `window.open`, click `Cotizar por WhatsApp` on a product                         | Popup URL starts with `https://wa.me/`                   |

The React Doctor command is in the traces section.

## Raw samples

Per-round medians (DOM | Redact). Cold entry and typing are milliseconds.

```text
cold usable, rounds 1-6
/                553,491,471,453,399,563 | 537,459,650,607,477,453
/productos       772,672,684,798,592,604 | 600,683,636,709,610,612
/producto/:model 736,618,611,664,650,652 | 645,608,615,625,614,615
/lista/:token    460,430,423,430,459,438 | 396,448,411,457,442,489

cold LCP, rounds 1-6
/                936,748,764,708,740,776 | 760,712,868,768,608,740
/productos       928,912,940,936,776,872 | 832,976,912,892,908,896
/producto/:model 760,640,632,696,620,656 | 660,640,632,636,628,652
/lista/:token    544,544,552,508,564,516 | 512,500,504,520,528,568

warm navigation, rounds 1-6
home -> catalog  138,147,125,127,122,106 | 188,146,148,160,180,147
catalog -> product 44,54,43,38,32,32 | 115,101,94,101,88,89
back link        40,36,41,55,37,37 | 67,66,85,67,103,100
browser back     38,40,36,48,38,40 | 54,58,55,56,53,66

typing input -> paint median, rounds 1-6
                 23,23,20,22,22,45 | 40,47,45,42,46,42
typing input -> paint p95
                 242,124,26,199,120,564 | 125,115,73,79,164,188
typing event-timing max
                 248,168,160,200,120,600 | 128,440,240,128,176,192

forms/portals/Suspense median, runs 1-5
admin-login      413,449,401,367,363 | 413,397,599,560,583
empty-login-toast 58,36,42,24,31 | 47,55,38,60,31
lazy-admin-tab   366,356,380,354,359 | 172,195,142,181,219
lazy-metrics-tab 432,407,430,423,666 | 328,265,214,231,295
product-form      91,61,72,58,72 | 79,133,105,116,102
category-select  258,209,171,177,176 | 165,166,246,173,245
media-preview    133,120,130,119,122 | 114,93,120,109,120
csv-upload        73,78,125,85,61 | 110,97,159,132,96
quote-sheet      419,437,391,441,443 | 208,231,144,114,168
search-dialog    539,472,587,536,508 | 312,263,320,261,196
mobile-menu      566,475,1873,437,434 | 484,1178,368,265,221
metrics-tooltip   25,35,23,34,28 | 20,20,18,18,25
contact-whatsapp  31,32,41,4,70 | 3,44,42,83,72
```

## Out of scope

No routes, data fetching, router files, migrations, Spanish copy, prices or
Supabase schema/RLS/Storage changed for this decision. The only code change is
the pure renderer resolver used by `vite.config.ts` plus its test, so the default
and the switch stay explicit.
