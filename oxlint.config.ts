import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

export default defineConfig({
  extends: [cloudflare],
  env: {
    ...cloudflare.env,
    browser: true,
  },
  // supabase/functions runs on Deno with npm: imports this project cannot type; deno checks it.
  ignorePatterns: [
    ...(cloudflare.ignorePatterns ?? []),
    'dist/**',
    'supabase/functions/**',
    'src/routeTree.gen.ts',
  ],
  rules: {
    'no-unused-vars': [
      'error',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        ignoreRestSiblings: true,
      },
    ],
    // Enforce the Backend composition root mechanically: only src/lib/backend.ts
    // may touch the Supabase singleton, and only App / useBackend may call getProductionBackend.
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: [
              '@/lib/supabase',
              '@/lib/supabase.ts',
              './supabase',
              './supabase.ts',
              '../**/supabase',
              '../**/supabase.ts',
              '**/lib/supabase',
              '**/lib/supabase.ts',
            ],
            message: 'Use useBackend() instead of importing the Supabase singleton directly.',
          },
          {
            group: [
              '@/lib/backend',
              '@/lib/backend.ts',
              './backend',
              './backend.ts',
              '../**/backend',
              '../**/backend.ts',
              '**/lib/backend',
              '**/lib/backend.ts',
            ],
            importNames: ['getProductionBackend'],
            message: 'Use useBackend() instead of getProductionBackend() outside src/App.tsx.',
          },
        ],
      },
    ],
  },
  overrides: [
    {
      // Per @cloudflare/oxlint-config README: React event handlers may be async when rejections are handled.
      files: ['**/*.tsx'],
      rules: {
        '@typescript-eslint/no-misused-promises': [
          'error',
          { checksVoidReturn: { attributes: false } },
        ],
      },
    },
    {
      files: ['src/lib/backend.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: [
                  '@/lib/backend',
                  '@/lib/backend.ts',
                  './backend',
                  './backend.ts',
                  '../**/backend',
                  '../**/backend.ts',
                  '**/lib/backend',
                  '**/lib/backend.ts',
                ],
                importNames: ['getProductionBackend'],
                message: 'Use useBackend() instead of getProductionBackend().',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['src/App.tsx', 'src/hooks/use-backend.tsx'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: [
                  '@/lib/supabase',
                  '@/lib/supabase.ts',
                  './supabase',
                  './supabase.ts',
                  '../**/supabase',
                  '../**/supabase.ts',
                  '**/lib/supabase',
                  '**/lib/supabase.ts',
                ],
                message: 'Use useBackend() instead of importing the Supabase singleton directly.',
              },
            ],
          },
        ],
      },
    },
    {
      // bun-types declares expect(...).resolves / .rejects matchers as returning void even though
      // Bun returns a Promise that must be awaited at runtime.
      files: ['src/**/*.test.{ts,tsx}'],
      rules: {
        '@typescript-eslint/await-thenable': 'off',
      },
    },
    {
      // CLI and browser verification scripts log output; ego-browser injects `taskSpace`
      // and imports `/src/lib/supabase.ts` in page.evaluate to reset test sessions.
      files: ['scripts/**'],
      rules: {
        'no-console': 'off',
      },
    },
    {
      files: ['scripts/verification/**'],
      rules: {
        'no-undef': 'off',
        'no-restricted-imports': 'off',
        // Browser-serialized page.evaluate() closures must remain self-contained.
        'unicorn/consistent-function-scoping': 'off',
      },
    },
  ],
})
