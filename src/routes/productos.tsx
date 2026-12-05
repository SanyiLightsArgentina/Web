import { createFileRoute } from '@tanstack/react-router'
import Products from '@/pages/Products'

/** The catalog as the URL spells it; the page decides what bad values mean. */
export interface CatalogSearch {
  q?: string
  categoria?: string
  nuevos?: string
  pagina?: string
  [key: string]: string | undefined
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

export const Route = createFileRoute('/productos')({
  // Old links with unknown or bad params still open the catalog.
  validateSearch: (search: Record<string, string>): CatalogSearch => ({
    q: text(search.q),
    categoria: text(search.categoria),
    nuevos: text(search.nuevos),
    pagina: text(search.pagina),
  }),
  component: Products,
})
