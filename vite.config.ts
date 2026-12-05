import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import stylex from '@stylexjs/unplugin'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  server: {
    host: '::',
    port: 8080,
  },
  // Final plugin order (later migration PRs slot in here):
  // TanStack Router (autoCodeSplitting) → StyleX → react() → Babel with
  // reactCompilerPreset() → redact() from @tanstack/redact/vite.
  // @stylexjs/unplugin appends the extracted StyleX CSS to Vite's single CSS
  // asset; it has no option to emit a second stylesheet. See README "Estilos".
  plugins: [
    stylex.vite({ runtimeInjection: false }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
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
