import { Link as RouterLink } from '@tanstack/react-router'
import type { ComponentProps } from 'react'

// Each page restores its own scroll (the catalog keeps its position), so the
// router must not jump to the top on every navigation. A link that opens a new
// tab or reloads the document leaves the app, so it never warms this route.
export function Link({
  preload,
  target,
  reloadDocument,
  ...props
}: ComponentProps<typeof RouterLink>) {
  return (
    <RouterLink
      resetScroll={false}
      {...props}
      target={target}
      reloadDocument={reloadDocument}
      preload={target === '_blank' || reloadDocument ? false : preload}
    />
  )
}
