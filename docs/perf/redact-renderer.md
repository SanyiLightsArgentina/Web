# Redact renderer switch

Issue #34 adds TanStack Redact 0.3.1 as an optional browser renderer. Production
keeps React DOM until #35 compares both runtimes with numbers.

## How the switch works

`RENDERER` selects the renderer at build time:

```bash
bun run build:react-dom   # RENDERER=react-dom, the default and what production ships
bun run build:redact      # RENDERER=redact
bun run build             # same as build:react-dom unless RENDERER is set
```

`vite.config.ts` reads `RENDERER` and, when it is `redact`, adds `redact()` from
`@tanstack/redact/vite` after the Router, React and React Compiler plugins. The
plugin aliases `react`, `react-dom` and friends to Redact's runtime, so app code
keeps standard React imports and `src/main.tsx` is unchanged. Invalid values fail
the build instead of silently falling back.

To deploy a Redact preview on Vercel, set `RENDERER=redact` as a Preview-scope
environment variable for the project. The build command (`bun run build`) already
passes the variable through to Vite; production must not get that variable.

## Tests

`bun run test:redact` runs a representative subset of React-rendering tests with
`react`, `react-dom` and the JSX runtimes mapped to Redact's runtime by
`tsconfig.redact-test.json`:

- `src/components/admin/ClientsTab.test.tsx`
- `src/hooks/use-admin-session.test.tsx`
- `src/components/ui/product-card.test.tsx`
- `src/components/sections/ClientsSection.test.tsx`
- `src/pages/NotFound.test.tsx`
- `src/pages/ProductDetail.test.tsx`
- `src/hooks/use-carousel.test.tsx`
- `src/hooks/use-catalog.test.tsx`
- `src/lib/catalog-location.test.ts`
- `src/lib/product-presentation.test.ts`

The full suite runs under Redact too, but 21 of 280 tests fail because the runtime
renders synchronously: router navigation and lazy Suspense content settle before
the assertions that wait through `act`/timers, and some form events lose their
event object. That is a runtime behavior difference, not a broken build, and #35
owns the decision. Until then CI runs the subset that exercises rendering, hooks,
the catalog and product pages against Redact.

## Concurrent-feature reliance

Redact renders synchronously. The app code does not call `useTransition`,
`useDeferredValue` or `startTransition` directly; the reliance comes from the
stack:

- TanStack Router uses `React.startTransition` for navigation transitions and
  exposes pending state through the router (`defaultPendingComponent`,
  `defaultPendingMs`/`defaultPendingMinMs` in `src/router.tsx`). Redact keeps
  committed content while work suspends but has no time slicing or interruptible
  renders.
- File-based route code splitting (`autoCodeSplitting`) and the explicit
  `React.lazy` imports in `src/pages/Index.tsx` and
  `src/components/ui/navigation.tsx` rely on Suspense fallbacks. Redact renders
  those synchronously once the module is available.
- TanStack Query reads with `useSyncExternalStore`; no concurrent scheduling
  there.

No behavior is changed for these differences in this PR.

## Bytes

Both rows come from a local production build of this branch and
`bun run perf:bytes` (Brotli 11, shell + route chunks).

| Route              | React DOM cold-entry JS | Redact cold-entry JS | First-view CSS |
| ------------------ | ----------------------: | -------------------: | -------------: |
| `/`                |                137.6 kB |             102.2 kB |        11.4 kB |
| `/productos`       |                155.5 kB |             119.8 kB |        11.4 kB |
| `/producto/:model` |                156.2 kB |             120.6 kB |        11.4 kB |
| `/lista/:token`    |                160.6 kB |             125.2 kB |        11.4 kB |
