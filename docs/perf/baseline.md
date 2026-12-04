# Performance baseline

Recorded before the client-rendered React migration (tracking issue #37, baseline
issue #20). Later issues compare against these numbers; none of them fail CI yet
(the budgets land in #33).

- **Date:** 2026-12-04
- **Base commit:** `6634afce3a499150b8c1ff5932698d829d5ade9b` (`origin/main` when measured)
- **Tooling:** Playwright 1.65.2 (Chromium 159.0.8154.6), React Doctor 0.9.23, Node v22.23.3, Bun 1.4.5
- **Machine:** Intel Xeon Skylake (IBRS, no TSX), 2 vCPU, 3.7 GB RAM, Linux
- **Network:** loopback for the local production build; public internet for `sanyilights.com.ar`
- **Method:** 3 runs per scenario, report the median. Cold entries use a fresh
  browser context with the HTTP cache disabled through CDP. LCP is read after
  `load` once the candidate has stopped changing for 500 ms. Warm navigation keeps
  the cache; click hops start at the real DOM click event (not Playwright's
  actionability checks), browser back starts immediately before `history.back()`,
  and both stop at the first frame the destination content is visible. No CPU or
  network throttling. This is a shared 2 vCPU box, so single runs (especially
  p95) move; the medians are the comparison point.

## Reproduce

The numbers below come from a production build served locally against
`dev:mock` data, plus a direct run against the deployed site. `bun install` does
not download a browser; install Chromium once. The mock reads the catalog from
the real project, so `.env.local` (or `SUPABASE_UPSTREAM_URL` +
`SUPABASE_UPSTREAM_ANON_KEY`) must be present.

```bash
bun install
bunx playwright install chromium

# Bundle bytes from the production build and its Vite manifest.
bun run build
bun run perf:bytes
```

For the local table, build against the mock, serve that build with
`vite preview`, and pass the token the mock prints:

```bash
VITE_PUBLIC_SUPABASE_URL=http://127.0.0.1:8091 \
  VITE_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key bun run build
DEV_MOCK_PORT=8091 DEV_MOCK_VITE_PORT=8090 \
  node scripts/dev-mock/server.mjs                       # prints "Price list: .../lista/<token>"
npx vite preview --port 8090 --strictPort                # in another terminal
PRICE_LIST_TOKEN=...                                     # copy it from the mock output
PERF_BASE_URL=http://127.0.0.1:8090 \
  PERF_PRICE_LIST_TOKEN="$PRICE_LIST_TOKEN" bun run perf:scenarios
```

`bun run perf:scenarios` with no `PERF_BASE_URL` starts `bun run dev:mock`
(Vite dev server) and is useful as a quick smoke test, but Vite dev timings are
not representative; the local table uses the production preview above. Against a
deployed URL, set the base URL and, if you have one, a valid price-list token:

```bash
PERF_BASE_URL=https://sanyilights.com.ar bun run perf:scenarios
PERF_BASE_URL=https://preview.example.vercel.app \
  PERF_PRICE_LIST_TOKEN="$PRICE_LIST_TOKEN" bun run perf:scenarios
```

## Bundle bytes (Brotli quality 11)

From `bun run build` (`vite.config.ts` sets `build.manifest: true`) and
`bun run perf:bytes`. Each asset is counted once across the shell, layouts, route
chunks and preloads. This is a local production build of `6634afc`; inlined
environment values can change hashes but not the sizes meaningfully.

| Route              | Total cold-entry JS | Route-specific startup JS | First-view CSS | Total raw JS |
| ------------------ | ------------------: | ------------------------: | -------------: | -----------: |
| `/`                |            185.4 kB |                    0.0 kB |        10.5 kB |     722.2 kB |
| `/productos`       |            187.8 kB |                    2.4 kB |        10.5 kB |     729.5 kB |
| `/producto/:model` |            188.4 kB |                    3.1 kB |        10.5 kB |     732.2 kB |
| `/lista/:token`    |            190.0 kB |                    4.7 kB |        10.5 kB |     737.6 kB |

The shell alone is 185.4 kB JS + 10.5 kB CSS Brotli and ships to every route. The
target budgets in #33 are ≤ 150 kB cold-entry JS, ≤ 50 kB route-specific startup
JS and ≤ 20 kB first-view CSS, so cold entry is already ~35 kB over budget before
the migration starts.

## Cold entry (time to usable content / LCP)

"Usable" is the first paint after the route's real content is visible (home hero,
catalog cards, product back-link/header, price-list heading); LCP is the buffered
`largest-contentful-paint` value after it settles. TTFB is the navigation entry's
`responseStart`.

### Local production build against `dev:mock` data

Price list included: the mock prints a fresh token at startup.

| Route              | Usable |    LCP | TTFB |
| ------------------ | -----: | -----: | ---: |
| `/`                | 332 ms | 632 ms | 7 ms |
| `/productos`       | 691 ms | 928 ms | 6 ms |
| `/producto/:model` | 618 ms | 640 ms | 6 ms |
| `/lista/:token`    | 325 ms | 468 ms | 5 ms |

The catalog read still goes through the mock to the real project, so cold
`/productos` and `/producto` include a real network round trip.

### Deployed production (`sanyilights.com.ar`, commit `6634afc`)

The price list is not measured here because its link tokens are private; run the
harness with `PERF_PRICE_LIST_TOKEN=<token>` to include it against any deployed
URL.

| Route              |  Usable |     LCP |  TTFB |
| ------------------ | ------: | ------: | ----: |
| `/`                |  353 ms |  740 ms | 30 ms |
| `/productos`       | 1188 ms | 1012 ms | 36 ms |
| `/producto/:model` | 1094 ms |  792 ms | 30 ms |

## Warm navigation (trigger to visible content)

Flow from `scripts/verification/catalog-return.mjs`: home → catalog, filter `SPL`,
page 2, open a product, then go back with the "Volver a Productos" link and with
browser back. Each hop is timed in the page from its trigger (DOM click, or the
`history.back()` call) to visible destination content.

| Measurement                          | Local production build | Deployed production |
| ------------------------------------ | ---------------------: | ------------------: |
| Home → catalog (cached catalog read) |                 125 ms |              137 ms |
| Catalog → product                    |                  58 ms |               71 ms |
| Product → catalog (back link)        |                  34 ms |               37 ms |
| Product → catalog (browser back)     |                  35 ms |               44 ms |

Filter and page are restored (`/productos?q=SPL&pagina=2`) in both environments.
The harness records scroll at the click event: Playwright scrolls the first card
into view, the click happened at 478 px, and the app restored 478 px on return in
both environments.

## Typing while filtering (input latency / INP)

Full catalog (70 products), typing `LED` into the search box. Filtering drops the
list to 52 products. Every keystroke gets an `input → paint` sample (a
double-`requestAnimationFrame` after the capture-phase `input` event); Event
Timing only reports `input` entries at or above 16 ms, so its maximum is shown
separately.

| Measurement                                | Local production build | Deployed production |
| ------------------------------------------ | ---------------------: | ------------------: |
| Keystrokes sampled                         |                      9 |                   9 |
| Input → paint, median                      |                  20 ms |               21 ms |
| Input → paint, p95                         |                  95 ms |               32 ms |
| Event Timing input max (≥ 16 ms threshold) |                 104 ms |               72 ms |

The local p95 is one slow frame from a single run on this shared box; the
production run and both medians stayed in the low tens of milliseconds.

## React Doctor

`react-doctor` is pinned as a dev dependency and exposed through
`bun run react-doctor`. The scan needs an interactive terminal and a Chrome
session; on a headless host, start a browser with remote debugging and pass
`--cdp`:

```bash
# Start Chromium with --remote-debugging-port=9222, then:
bun run react-doctor scan https://sanyilights.com.ar --cdp http://127.0.0.1:9222 \
  --format json --trace-out interaction.json.gz
```

On a desktop, the default form in the issue works:
`bun run react-doctor scan "$PREVIEW_URL" --trace-out interaction.json.gz`.
The trace stays local and can contain page URLs and source paths.

## Notes

- **No budgets fail CI yet.** #33 adds the budgets on top of these numbers.
- **Out of scope:** no app code, URLs, Spanish copy, Supabase schema/RLS/Storage
  or catalogue changes are part of this baseline.
- **Price list:** measured locally with the mock token because production link
  tokens are private. Use `PERF_PRICE_LIST_TOKEN` for a deployed run with a valid
  token.
