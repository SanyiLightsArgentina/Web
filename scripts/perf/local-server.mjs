// Starts `bun run dev:mock` so the perf scenarios have catalog and price-list
// data locally. The mock prints the price-list URL; we reuse its token so the
// /lista/:token scenario needs no fixture file of its own.
import { spawn } from 'node:child_process'

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { redirect: 'manual' })
      if (response.status < 500) {
        return
      }
      lastError = new Error(`HTTP ${response.status}`)
    } catch (error) {
      lastError = error
    }
    await sleep(250)
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message ?? 'no response'}`)
}

export async function startLocalServer({ port, timeoutMs = 120_000 } = {}) {
  // A developer's own dev:mock usually owns 8080/8081. The perf harness gets
  // its own pair by default so both can run at once.
  const vitePort = port ?? (Number(process.env.PERF_LOCAL_PORT) || 8090)
  const mockPort = vitePort + 1
  const child = spawn('bun', ['run', 'dev:mock'], {
    cwd: process.cwd(),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      DEV_MOCK_PORT: String(mockPort),
      DEV_MOCK_VITE_PORT: String(vitePort),
    },
  })

  let output = ''
  let token = null
  const collect = (chunk) => {
    const text = chunk.toString()
    output += text
    if (process.env.PERF_VERBOSE) {
      process.stderr.write(text)
    }
    const match = /\/lista\/([A-Za-z0-9_-]+)/.exec(output)
    if (match) {
      token = match[1]
    }
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)

  let exited = false
  let exitDetail = ''
  child.once('exit', (code, signal) => {
    exited = true
    exitDetail = `code ${code}, signal ${signal}`
  })

  let stopped = false
  const stop = () => {
    if (stopped) {
      return
    }
    stopped = true
    try {
      if (child.pid) {
        process.kill(-child.pid, 'SIGTERM')
      }
    } catch {
      // Already gone.
    }
  }
  process.on('exit', stop)
  // The default SIGINT/SIGTERM exit does not always run the 'exit' listener, so
  // stop the detached dev:mock process group explicitly before leaving.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      stop()
      process.exit(0)
    })
  }

  try {
    // Only trust readiness printed by the Vite process we spawned: accepting a
    // probe of whatever already listens on the port would pair a foreign server
    // with this run's mock token.
    const ready = new RegExp(`Local:\\s+http://localhost:${vitePort}/`)
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (exited) {
        throw new Error(
          `dev:mock exited before port ${vitePort} was ready (${exitDetail}).\n${output}`,
        )
      }
      if (token && ready.test(output)) {
        break
      }
      await sleep(100)
    }
    if (!token || !ready.test(output)) {
      throw new Error(`Timed out waiting for dev:mock on port ${vitePort}.\n${output}`)
    }
    await waitForHttp(`http://localhost:${vitePort}`, 10_000)
    return { baseUrl: `http://localhost:${vitePort}`, token, stop, log: () => output }
  } catch (error) {
    stop()
    throw error
  }
}
