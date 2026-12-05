import { mock } from 'bun:test'

// Bun's test runner does not run the StyleX Babel plugin. Replace the compiler
// API with inert stand-ins so components render; tests assert behavior, not CSS.
void mock.module('@stylexjs/stylex', () => ({
  create: <T>(styles: T) => styles,
  props: (...styles: Array<unknown>) => ({
    className: styles
      .filter(Boolean)
      .map((_, index) => `stylex-${index}`)
      .join(' '),
  }),
  defineVars: (vars: Record<string, string>) =>
    Object.fromEntries(Object.entries(vars).map(([key]) => [key, `var(--${key})`])),
  defineConsts: (consts: Record<string, string>) => consts,
}))
