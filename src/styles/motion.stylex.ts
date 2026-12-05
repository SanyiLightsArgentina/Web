import { defineConsts } from '@stylexjs/stylex'

/**
 * Shared animation names.
 *
 * StyleX 0.19.2 requires keyframes to be declared in the same file as the
 * style that uses them, so the keyframes live once in `src/index.css` and
 * components reference them by these names:
 *
 *   animationName: motion.fadeIn,
 *   animationDuration: '0.6s',
 *
 * Ported from `tailwind.config.ts` and `tailwindcss-animate`.
 */
export const motion = defineConsts({
  fadeIn: 'sanyi-fade-in',
  slideUp: 'sanyi-slide-up',
  scaleIn: 'sanyi-scale-in',
  marquee: 'sanyi-marquee',
  glow: 'sanyi-glow',
  enter: 'sanyi-enter',
  exit: 'sanyi-exit',
})
