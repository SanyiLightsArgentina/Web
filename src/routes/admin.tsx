import { createFileRoute } from '@tanstack/react-router'
import AdminRoute from '@/pages/Admin'

export interface AdminSearch {
  tab?: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

export const Route = createFileRoute('/admin')({
  // An unknown tab falls back to the first section instead of failing the page.
  validateSearch: (search: Record<string, string>): AdminSearch => ({
    tab: text(search.tab),
  }),
  component: AdminRoute,
})
