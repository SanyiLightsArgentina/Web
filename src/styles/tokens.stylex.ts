import { defineConsts, defineVars } from '@stylexjs/stylex'

/**
 * Design tokens for StyleX components.
 *
 * Ported from `src/index.css` (`:root`) and `tailwind.config.ts`. Tailwind still
 * reads the CSS variables in `src/index.css` while both systems coexist, so
 * these values must stay in sync until #32 removes Tailwind.
 *
 * Dark mode is not wired in the app (no `.dark` class and no `dark:` utilities),
 * so only the light values are tokens.
 */
export const colors = defineVars({
  background: 'hsl(0 0% 98%)',
  foreground: 'hsl(0 0% 15%)',

  card: 'hsl(0 0% 100%)',
  cardForeground: 'hsl(0 0% 15%)',

  popover: 'hsl(0 0% 100%)',
  popoverForeground: 'hsl(0 0% 15%)',

  primary: 'hsl(0 78% 55%)',
  primaryForeground: 'hsl(0 0% 100%)',
  primaryDark: 'hsl(0 78% 45%)',
  primaryLight: 'hsl(0 78% 65%)',
  // Tailwind `bg-primary/80` and friends.
  primaryHover: 'hsl(0 78% 55% / 0.8)',

  secondary: 'hsl(0 0% 96%)',
  secondaryForeground: 'hsl(0 0% 20%)',
  secondaryHover: 'hsl(0 0% 96% / 0.8)',

  muted: 'hsl(0 0% 94%)',
  mutedForeground: 'hsl(0 0% 45%)',

  accent: 'hsl(0 78% 55%)',
  accentForeground: 'hsl(0 0% 100%)',

  destructive: 'hsl(0 84% 60%)',
  destructiveForeground: 'hsl(0 0% 100%)',
  destructiveHover: 'hsl(0 84% 60% / 0.8)',

  border: 'hsl(0 0% 90%)',
  input: 'hsl(0 0% 100%)',
  ring: 'hsl(0 78% 55%)',
})

export const radius = defineVars({
  lg: '0.75rem', // --radius
  md: 'calc(0.75rem - 2px)',
  sm: 'calc(0.75rem - 4px)',
  full: '9999px',
})

export const font = defineVars({
  sans: 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
})

export const fontSize = defineVars({
  xs: '0.75rem',
})

export const lineHeight = defineVars({
  xs: '1rem',
})

export const fontWeight = defineVars({
  normal: '400',
  medium: '500',
  semibold: '600',
})

// Tailwind's spacing scale, named by its step (`space['2_5']` is 10px).
export const space = defineVars({
  '0_5': '0.125rem',
  '1': '0.25rem',
  '1_5': '0.375rem',
  '2': '0.5rem',
  '2_5': '0.625rem',
  '3': '0.75rem',
  '4': '1rem',
  '5': '1.25rem',
  '6': '1.5rem',
  '8': '2rem',
  '10': '2.5rem',
  '12': '3rem',
  '16': '4rem',
})

export const gradient = defineVars({
  primary: 'linear-gradient(135deg, hsl(0 78% 55%), hsl(0 78% 45%))',
  hero: 'linear-gradient(135deg, hsl(0 78% 55% / 0.95), hsl(0 78% 45% / 0.9))',
})

export const shadow = defineVars({
  elegant: '0 10px 40px -15px hsl(0 78% 55% / 0.3)',
  glow: '0 0 50px hsl(0 78% 55% / 0.4)',
  // focus:ring-2 focus:ring-ring focus:ring-offset-2
  focusRing: '0 0 0 2px #fff, 0 0 0 4px hsl(0 78% 55%)',
})

// Complete @media conditions. StyleX does not inline widths into a media query,
// so use them inside a property: `color: { default: 'red', [breakpoints.md]: 'blue' }`.
export const breakpoints = defineConsts({
  sm: '@media (min-width: 640px)',
  md: '@media (min-width: 768px)',
  lg: '@media (min-width: 1024px)',
  xl: '@media (min-width: 1280px)',
  '2xl': '@media (min-width: 1536px)',
})
