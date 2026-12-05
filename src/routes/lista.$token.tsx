import { createFileRoute } from '@tanstack/react-router'
import PriceListRoute from '@/pages/PriceList'

export interface PriceListSearch {
  sector?: string
  familia?: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

export const Route = createFileRoute('/lista/$token')({
  validateSearch: (search: Record<string, string>): PriceListSearch => ({
    sector: text(search.sector),
    familia: text(search.familia),
  }),
  component: PriceListRoute,
})
