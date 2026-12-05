// First-view budgets from the Vite manifest, in Brotli.
//
// Usage:
//   bun run build
//   bun run perf:budgets
//
// Each asset is counted once across the shell, route chunks and preloads. A
// budget that is already over on main is report-only: it prints OVER and names
// the issue that tracks the work, but it does not fail the job.
import { buildByteReport } from './manifest-report.mjs'

const BUDGETS = {
  totalColdEntryJs: {
    label: 'cold-entry JS',
    limit: 150_000,
    reportOnly: {
      issue: 37,
      url: 'https://github.com/SanyiLightsArgentina/Web/issues/37',
      note: 'over on main until the remaining migration work lands',
    },
  },
  routeStartupJs: { label: 'route JS', limit: 50_000 },
  firstViewCss: { label: 'first-view CSS', limit: 20_000 },
}

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`
const over = (bytes, budget) => bytes > budget.limit

function formatCell(bytes, budget) {
  const status = over(bytes, budget) ? 'OVER' : 'ok'
  return `${kB(bytes)} ${status}${budget.reportOnly ? '*' : ''}`
}

let report
try {
  report = buildByteReport()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

const enforced = []
const reportOnlyOver = new Set()

console.log(`Vite manifest: ${report.manifest} (${report.compression}, each asset once)`)
console.log(
  `Budgets: ${Object.values(BUDGETS)
    .map(
      (budget) =>
        `${budget.label} <= ${kB(budget.limit)}${budget.reportOnly ? ` (report-only #${budget.reportOnly.issue})` : ''}`,
    )
    .join('  ')}`,
)
console.log('')
console.log(
  [
    'route'.padEnd(20),
    BUDGETS.totalColdEntryJs.label.padEnd(22),
    BUDGETS.routeStartupJs.label.padEnd(20),
    BUDGETS.firstViewCss.label.padEnd(20),
    'result'.padEnd(12),
  ].join(''),
)

let failed = false
for (const row of report.routes) {
  let result = 'pass'
  const cells = []
  for (const [key, budget] of Object.entries(BUDGETS)) {
    const bytes = row[key].brotli
    cells.push(formatCell(bytes, budget))
    if (!over(bytes, budget)) {
      continue
    }
    if (budget.reportOnly) {
      result = 'report-only'
      reportOnlyOver.add(budget)
    } else {
      result = 'FAIL'
      failed = true
      enforced.push({
        route: row.route,
        label: budget.label,
        bytes,
        limit: budget.limit,
      })
    }
  }
  console.log(
    [
      row.route.padEnd(20),
      cells[0].padEnd(22),
      cells[1].padEnd(20),
      cells[2].padEnd(20),
      result.padEnd(12),
    ].join(''),
  )
}

console.log('')
if (reportOnlyOver.size > 0) {
  for (const budget of reportOnlyOver) {
    console.log(
      `* Report-only (${budget.reportOnly.url}): ${budget.label} is ${budget.reportOnly.note}. ` +
        `The ${kB(budget.limit)} limit stays and this budget does not fail the job.`,
    )
  }
}
for (const failure of enforced) {
  console.error(
    `Budget exceeded: ${failure.route} ${failure.label} ${kB(failure.bytes)} > ${kB(failure.limit)}.`,
  )
}
if (failed) {
  process.exit(1)
}
console.log(
  'Enforced budgets passed' +
    (reportOnlyOver.size > 0 ? `; ${reportOnlyOver.size} report-only budget(s) over.` : '.'),
)
