import { createFileRoute, redirect } from '@tanstack/react-router'

// Old public URL; replace keeps one history entry, as the react-router <Navigate> did.
export const Route = createFileRoute('/download-center')({
  beforeLoad: () => redirect({ to: '/soporte', replace: true, throw: true }),
})
