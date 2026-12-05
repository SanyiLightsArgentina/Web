import { Link as RouterLink } from '@tanstack/react-router'
import type { ComponentProps } from 'react'

// Each page restores its own scroll (the catalog keeps its position), so the
// router must not jump to the top on every navigation.
export function Link(props: ComponentProps<typeof RouterLink>) {
  return <RouterLink resetScroll={false} {...props} />
}
