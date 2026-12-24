import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

export default defineConfig({
  extends: [cloudflare],
  env: {
    ...cloudflare.env,
    browser: true,
  },
  ignorePatterns: [
    ...(cloudflare.ignorePatterns ?? []),
    '**/dist/**',
    'apps/web/src/routeTree.gen.ts',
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
    // Only App / useBackend may call getProductionBackend; everything else uses useBackend().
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
            message: 'Use useBackend() instead of getProductionBackend() outside App.tsx.',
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
      files: ['apps/web/src/App.tsx', 'apps/web/src/hooks/use-backend.tsx'],
      rules: {
        'no-restricted-imports': 'off',
      },
    },
    {
      // bun-types declares expect(...).resolves / .rejects matchers as returning void even though
      // Bun returns a Promise that must be awaited at runtime.
      files: ['{apps,packages}/**/*.test.{ts,tsx}'],
      rules: {
        '@typescript-eslint/await-thenable': 'off',
      },
    },
    {
      // CLI and browser verification scripts log output.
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
