import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize, relative } from 'node:path'

const ROOT = process.cwd()
const DEFAULT_TIMINGS_PATH = join(ROOT, 'scripts', 'ci', 'test-timings.json')

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.json']
const INDEX_FILES = ['index.ts', 'index.tsx', 'index.js', 'index.jsx']

const GLOBAL_TRIGGER_EXACT = new Set([
  'package.json',
  'bun.lock',
  'bunfig.toml',
  'tsconfig.json',
  'tsconfig.app.json',
  'vite.config.ts',
])

const GLOBAL_TRIGGER_PREFIXES = ['src/test/', 'scripts/ci/', '.github/workflows/']

// Non-JS contract tests that read SQL files directly from disk.
const EXTRA_REVERSE_EDGES = {
  'scripts/save-site-section.sql': ['src/lib/site-section-rules.test.ts'],
  'scripts/price-list-and-metrics.sql': ['src/lib/price-list-and-metrics-rules.test.ts'],
}

const SPECIFIER_RE =
  /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g

function toPosix(filePath) {
  return filePath.replaceAll('\\', '/')
}

function collectFiles(dir, rootDir) {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, rootDir))
    } else if (/\.(?:tsx?|jsx?|mjs|json)$/.test(entry.name)) {
      results.push(toPosix(relative(rootDir, full)))
    }
  }
  return results.toSorted((a, b) => a.localeCompare(b))
}

function resolveImport(fromFile, specifier, rootDir) {
  let basePath
  if (specifier.startsWith('@/')) {
    basePath = join(rootDir, 'src', specifier.slice(2))
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    basePath = join(rootDir, dirname(fromFile), specifier)
  } else {
    return null
  }

  const normalized = normalize(basePath)
  const candidates = [normalized]
  for (const ext of SOURCE_EXTENSIONS) {
    candidates.push(`${normalized}${ext}`)
  }
  for (const idx of INDEX_FILES) {
    candidates.push(join(normalized, idx))
  }

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return toPosix(relative(rootDir, candidate))
    }
  }
  return null
}

/** Build a reverse dependency graph: target file -> Set of files that import it. */
export function buildReverseGraph(rootDir = ROOT) {
  const files = collectFiles(join(rootDir, 'src'), rootDir)
  const tests = files.filter((file) => /\.test\.tsx?$/.test(file))
  const reverse = new Map()

  const addEdge = (target, importer) => {
    let set = reverse.get(target)
    if (!set) {
      set = new Set()
      reverse.set(target, set)
    }
    set.add(importer)
  }

  for (const file of files) {
    const source = readFileSync(join(rootDir, file), 'utf8')
    SPECIFIER_RE.lastIndex = 0
    for (const match of source.matchAll(SPECIFIER_RE)) {
      const specifier = match[1] ?? match[2]
      if (!specifier) {
        continue
      }
      const resolved = resolveImport(file, specifier, rootDir)
      if (resolved) {
        addEdge(resolved, file)
      }
    }
  }

  for (const [sqlFile, dependentTests] of Object.entries(EXTRA_REVERSE_EDGES)) {
    for (const testFile of dependentTests) {
      addEdge(sqlFile, testFile)
    }
  }

  return { tests, reverse }
}

function isGlobalTrigger(file) {
  return (
    GLOBAL_TRIGGER_EXACT.has(file) ||
    GLOBAL_TRIGGER_PREFIXES.some((prefix) => file.startsWith(prefix))
  )
}

/** Return the test files reachable from `changedFiles` (or all tests on global triggers). */
export function selectTestsForChangedFiles(changedFiles, graph) {
  const { tests, reverse } = graph
  if (changedFiles.some((file) => isGlobalTrigger(file))) {
    return [...tests]
  }

  const testSet = new Set(tests)
  const visited = new Set()
  const queue = []

  for (const raw of changedFiles) {
    const file = toPosix(raw.trim())
    if (!file || visited.has(file)) {
      continue
    }
    visited.add(file)
    queue.push(file)
  }

  const reachable = new Set()
  while (queue.length > 0) {
    const current = queue.shift()
    if (testSet.has(current)) {
      reachable.add(current)
    }
    const importers = reverse.get(current)
    if (!importers) {
      continue
    }
    for (const importer of importers) {
      if (!visited.has(importer)) {
        visited.add(importer)
        queue.push(importer)
      }
    }
  }

  return [...reachable].toSorted((a, b) => a.localeCompare(b))
}

/** Longest-Processing-Time-first bin packing of test files into `shardCount` shards. */
export function packShards(files, timings, shardCount) {
  const count = Math.max(1, shardCount)
  const knownDurations = Object.values(timings).filter((n) => typeof n === 'number' && n > 0)
  const sortedKnown = knownDurations.toSorted((a, b) => a - b)
  const fallbackMs = sortedKnown.length > 0 ? sortedKnown[Math.floor(sortedKnown.length / 2)] : 100

  const weighted = files
    .map((file) => ({
      file,
      ms: typeof timings[file] === 'number' && timings[file] > 0 ? timings[file] : fallbackMs,
    }))
    .toSorted((a, b) => b.ms - a.ms || a.file.localeCompare(b.file))

  const shards = Array.from({ length: count }, () => ({ files: [], totalMs: 0 }))

  for (const item of weighted) {
    let lightest = shards[0]
    for (let i = 1; i < shards.length; i++) {
      if (shards[i].totalMs < lightest.totalMs) {
        lightest = shards[i]
      }
    }
    lightest.files.push(item.file)
    lightest.totalMs += item.ms
  }

  return shards.map((shard) => ({
    files: shard.files.toSorted((a, b) => a.localeCompare(b)),
    totalMs: shard.totalMs,
  }))
}

function gitChangedFiles(baseRef) {
  const proc = spawnSync('git', ['diff', '--name-only', `${baseRef}...HEAD`], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  })
  if (proc.status !== 0) {
    console.error(
      `[select-tests] git diff ${baseRef}...HEAD failed; falling back to all tests: ${(proc.stderr ?? '').trim()}`,
    )
    return null
  }
  return (proc.stdout ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function parseArgs(argv) {
  const options = {
    base: null,
    shards: 1,
    shard: 1,
    timingsPath: DEFAULT_TIMINGS_PATH,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--base') {
      options.base = argv[++i] ?? null
    } else if (arg === '--shards') {
      options.shards = Number.parseInt(argv[++i] ?? '1', 10)
    } else if (arg === '--shard') {
      options.shard = Number.parseInt(argv[++i] ?? '1', 10)
    } else if (arg === '--timings') {
      options.timingsPath = argv[++i] ?? DEFAULT_TIMINGS_PATH
    }
  }
  if (!Number.isInteger(options.shards) || options.shards < 1) {
    throw new Error(`Invalid --shards value: ${options.shards}`)
  }
  if (!Number.isInteger(options.shard) || options.shard < 1 || options.shard > options.shards) {
    throw new Error(`Invalid --shard value: ${options.shard} (expected 1..${options.shards})`)
  }
  return options
}

if (import.meta.main) {
  const options = parseArgs(process.argv.slice(2))
  const graph = buildReverseGraph(ROOT)
  let selected = graph.tests

  if (options.base) {
    const changed = gitChangedFiles(options.base)
    if (changed !== null) {
      selected = selectTestsForChangedFiles(changed, graph)
      console.error(
        `[select-tests] ${changed.length} changed files vs ${options.base} -> ${selected.length}/${graph.tests.length} reachable test files`,
      )
    }
  } else {
    console.error(`[select-tests] full suite -> ${selected.length} test files`)
  }

  const timings = existsSync(options.timingsPath)
    ? JSON.parse(readFileSync(options.timingsPath, 'utf8'))
    : {}
  const packed = packShards(selected, timings, options.shards)
  const chosen = packed[options.shard - 1]
  console.error(
    `[select-tests] shard ${options.shard}/${options.shards}: ${chosen.files.length} files (~${chosen.totalMs} ms recorded)`,
  )
  if (chosen.files.length > 0) {
    console.log(chosen.files.join('\n'))
  }
}
