import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ArrowLeft } from 'lucide-react'
import { useLocation } from '@tanstack/react-router'
import { Link } from '@/components/ui/app-link'
import type { CatalogProduct } from '@/lib/catalog'
import { useQuoteToggle } from '@/hooks/use-track'
import { useWhatsAppContact } from '@/hooks/use-contact'
import { catalogReturnHref } from '@/lib/catalog-location'

interface ProductHeaderProps {
  product: CatalogProduct
}

export const ProductHeader = ({ product }: ProductHeaderProps) => {
  const location = useLocation()
  const { has, toggle } = useQuoteToggle()
  const { openWhatsAppForModel } = useWhatsAppContact()

  return (
    <>
      <div className="mb-4">
        <Link
          to={catalogReturnHref({
            pathname: location.pathname,
            search: location.searchStr,
            state: location.state,
          })}
          className="inline-flex items-center text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Volver a Productos
        </Link>
      </div>

      <div className="mt-4">
        <div className="flex items-center gap-2 mb-2">
          <Badge variant="outline">{product.category_name}</Badge>
        </div>
        <h1 className="text-3xl font-bold mb-2">{product.model}</h1>
        <p className="text-lg text-muted-foreground">{product.description}</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mt-4 mb-4">
        <Button
          size="lg"
          className="bg-green-600 hover:bg-green-700"
          onClick={() => openWhatsAppForModel(product.model)}
        >
          Cotizar por WhatsApp
        </Button>
        <Button
          size="lg"
          variant={has(product.model) ? 'secondary' : 'default'}
          onClick={() => toggle(product)}
        >
          {has(product.model) ? 'Quitar de lista' : 'Agregar a lista'}
        </Button>
      </div>
    </>
  )
}
