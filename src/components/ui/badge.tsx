import type { HTMLAttributes } from 'react'
import { create, props as stylexProps } from '@stylexjs/stylex'

import {
  colors,
  fontSize,
  fontWeight,
  lineHeight,
  radius,
  shadow,
  space,
} from '../../styles/tokens.stylex'

const styles = create({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: colors.border,
    paddingTop: space['0_5'],
    paddingBottom: space['0_5'],
    paddingLeft: space['2_5'],
    paddingRight: space['2_5'],
    fontSize: fontSize.xs,
    lineHeight: lineHeight.xs,
    fontWeight: fontWeight.semibold,
    transitionProperty:
      'color, background-color, border-color, text-decoration-color, fill, stroke',
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    transitionDuration: '150ms',
    ':focus': {
      outline: '2px solid transparent',
      outlineOffset: 2,
      boxShadow: shadow.focusRing,
    },
  },
  default: {
    borderColor: 'transparent',
    backgroundColor: colors.primary,
    color: colors.primaryForeground,
    ':hover': {
      backgroundColor: colors.primaryHover,
    },
  },
  secondary: {
    borderColor: 'transparent',
    backgroundColor: colors.secondary,
    color: colors.secondaryForeground,
    ':hover': {
      backgroundColor: colors.secondaryHover,
    },
  },
  destructive: {
    borderColor: 'transparent',
    backgroundColor: colors.destructive,
    color: colors.destructiveForeground,
    ':hover': {
      backgroundColor: colors.destructiveHover,
    },
  },
  outline: {
    color: colors.foreground,
  },
})

export type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline'

export interface BadgeProps extends HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant
}

function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const { className: stylexClassName, ...elementProps } = stylexProps(styles.base, styles[variant])

  return (
    <div
      {...props}
      {...elementProps}
      className={[stylexClassName, className].filter(Boolean).join(' ')}
    />
  )
}

export { Badge }
