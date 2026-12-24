import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  server: {
    host: '::',
    port: 8080,
  },
  // Plugin order: TanStack Router (autoCodeSplitting) → Tailwind v4 → react() →
  // Babel with reactCompilerPreset() scoped to React components and hooks.
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    tailwindcss(),
    react(),
    babel({
      include: [/\/src\/.*\.tsx$/, /\/src\/hooks\/.*\.ts$/, /\/src\/lib\/web-vitals\.ts$/],
      presets: [reactCompilerPreset()],
    }),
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
