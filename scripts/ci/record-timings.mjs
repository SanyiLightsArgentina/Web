import { spawnSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const SOURCE_DIRS = ['apps', 'packages']
const TIMINGS_PATH = join(ROOT, 'scripts', 'ci', 'test-timings.json')

function collectTestFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.name === 'node_modules') {
      continue
    }
    if (entry.isDirectory()) {
      results.push(...collectTestFiles(full))
    } else if (/\.test\.(?:tsx?|mjs)$/.test(entry.name)) {
      results.push(relative(ROOT, full).replaceAll('\\', '/'))
    }
  }
  return results.toSorted((a, b) => a.localeCompare(b))
}

const files = SOURCE_DIRS.flatMap((dir) => collectTestFiles(join(ROOT, dir)))
const timings = {}

for (const file of files) {
  const started = performance.now()
  const proc = spawnSync('bun', ['test', file], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'pipe'],
    encoding: 'utf8',
  })
  if (proc.status !== 0) {
    console.error(`Test failed while recording timings: ${file}`)
    console.error(proc.stderr)
    process.exit(proc.status ?? 1)
  }
  const elapsed = Math.max(1, Math.round(performance.now() - started))
  timings[file] = elapsed
  console.log(`${String(elapsed).padStart(5)} ms  ${file}`)
}

writeFileSync(TIMINGS_PATH, `${JSON.stringify(timings, null, 2)}\n`)
console.log(`\nRecorded ${files.length} test files to ${relative(ROOT, TIMINGS_PATH)}`)
