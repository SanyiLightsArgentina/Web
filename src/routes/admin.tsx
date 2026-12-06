import { createFileRoute } from '@tanstack/react-router'
import { searchText } from '@/lib/router-search'
import AdminRoute from '@/pages/Admin'

export interface AdminSearch {
  tab?: string
}

export const Route = createFileRoute('/admin')({
  // An unknown tab falls back to the first section instead of failing the page.
  validateSearch: (search: Record<string, string>): AdminSearch => ({
    tab: searchText(search.tab),
  }),
  component: AdminRoute,
})
