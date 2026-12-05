import { defineConfig } from 'vite'
import type { PluginOption } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { redact } from '@tanstack/redact/vite'
import path from 'node:path'

const renderer = process.env.RENDERER ?? 'react-dom'
if (renderer !== 'react-dom' && renderer !== 'redact') {
  throw new Error(`RENDERER must be "react-dom" or "redact", received "${renderer}"`)
}

function isPluginOption(value: unknown): value is PluginOption {
  return typeof value === 'object' && value !== null && 'name' in value
}

// redact() returns its Vite plugin array, typed as any upstream.
const redactResult: unknown = renderer === 'redact' ? redact() : []
const redactValues: Array<unknown> = Array.isArray(redactResult) ? redactResult : []
const redactPlugins = redactValues.filter(isPluginOption)

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  server: {
    host: '::',
    port: 8080,
  },
  // Plugin order: TanStack Router (autoCodeSplitting) → react() → Babel with
  // reactCompilerPreset() → redact(). Redact aliases React imports to its own
  // runtime, so app code keeps standard React imports; it is only added when
  // RENDERER=redact.
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    ...redactPlugins,
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    // The byte report (scripts/perf/bytes.mjs) and budgets read this manifest.
    manifest: true,
    // Keep Vite 5's browser target so Safari < 16.4 does not hit a parse error.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    chunkSizeWarningLimit: 600,
  },
})
