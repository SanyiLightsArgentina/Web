import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: {
    ...cloudflare.env,
    browser: true,
  },
  ignorePatterns: [...(cloudflare.ignorePatterns ?? []), 'dist/**'],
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
    // may touch the Supabase singleton, and only App / useBackend may call getSupabaseBackend.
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
            importNames: ['getSupabaseBackend'],
            message: 'Use useBackend() instead of getSupabaseBackend() outside src/App.tsx.',
          },
        ],
      },
    ],

    // Project style & gradual adoption overrides for @cloudflare/oxlint-config:
    // Codebase uses concise single-line guards, T[] arrays, inline type imports,
    // == null / != null checks, and shadcn namespace imports (* as Primitive).
    curly: 'off',
    eqeqeq: 'off',
    'object-shorthand': 'off',
    'prefer-arrow-callback': 'off',
    'no-console': 'off',
    'no-promise-executor-return': 'off',
    'import/consistent-type-specifier-style': 'off',
    'import/no-namespace': 'off',
    'typescript/array-type': 'off',
    'typescript/no-import-type-side-effects': 'off',
    'typescript/no-non-null-assertion': 'off',
    // tsconfig.app.json runs with strict: false; re-enable these when strict mode is adopted.
    'typescript/no-misused-promises': 'off',
    'typescript/no-unnecessary-type-assertion': 'off',
    'typescript/no-unsafe-argument': 'off',
    'typescript/no-unsafe-assignment': 'off',
    'typescript/no-unsafe-call': 'off',
    'typescript/no-unsafe-member-access': 'off',
    'typescript/no-unsafe-return': 'off',
    'typescript/no-unsafe-type-assertion': 'off',
    'typescript/require-array-sort-compare': 'off',
    'typescript/unbound-method': 'off',
    'typescript/use-unknown-in-catch-callback-variable': 'off',
    // Existing React / Unicorn / nkzw style rules deferred from initial preset adoption.
    'react/button-has-type': 'off',
    'react/no-unescaped-entities': 'off',
    'react/purity': 'off',
    'react/refs': 'off',
    'react/set-state-in-effect': 'off',
    'unicorn/catch-error-name': 'off',
    'unicorn/consistent-function-scoping': 'off',
    'unicorn/numeric-separators-style': 'off',
    'unicorn/prefer-dom-node-append': 'off',
    'unicorn/prefer-node-protocol': 'off',
    'unicorn/prefer-set-has': 'off',
    'unicorn/prefer-string-replace-all': 'off',
    '@nkzw/no-instanceof': 'off',
    'quality/no-array-filter-map': 'off',
    'quality/no-chained-type-assertions': 'off',
    'quality/no-known-value-widening': 'off',
    'quality/no-unknown-returns': 'off',
    'quality/no-unsafe-dictionary-type': 'off',
  },
  overrides: [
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
                importNames: ['getSupabaseBackend'],
                message: 'Use useBackend() instead of getSupabaseBackend().',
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
      // Browser verification scripts run under ego-browser (injects `taskSpace`)
      // and import `/src/lib/supabase.ts` in page.evaluate to reset test sessions.
      files: ['scripts/verification/**'],
      rules: {
        'no-undef': 'off',
        'no-restricted-imports': 'off',
      },
    },
  ],
});
