import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Reveal } from '@/components/ui/reveal'
import { ArrowLeft, Check } from 'lucide-react'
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
  const [justAdded, setJustAdded] = useState(false)
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (addedTimer.current) {
        clearTimeout(addedTimer.current)
      }
    }
  }, [])

  const handleToggle = () => {
    if (!has(product.model)) {
      setJustAdded(true)
      if (addedTimer.current) {
        clearTimeout(addedTimer.current)
      }
      addedTimer.current = setTimeout(() => setJustAdded(false), 1600)
    }
    toggle(product)
  }

  return (
    <>
      <Reveal>
        <Link
          to={catalogReturnHref({
            pathname: location.pathname,
            search: location.searchStr,
            state: location.state,
          })}
          className="group inline-flex items-center text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4 mr-2 transition-transform duration-200 group-hover:-translate-x-0.5" />
          Volver a Productos
        </Link>
      </Reveal>

      <Reveal delay={60} className="mt-6">
        <div className="flex items-center gap-2 mb-3">
          <Badge variant="outline">{product.category_name}</Badge>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
          {product.model}
        </h1>
        <p className="mt-2 text-lg text-muted-foreground text-pretty leading-relaxed">
          {product.description}
        </p>
      </Reveal>

      <Reveal delay={120} className="mt-6 mb-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            size="lg"
            className="bg-green-600 hover:bg-green-700 shadow-md"
            onClick={() => openWhatsAppForModel(product.model)}
          >
            Cotizar por WhatsApp
          </Button>
          <Button
            size="lg"
            variant={has(product.model) ? 'secondary' : 'default'}
            onClick={handleToggle}
          >
            {justAdded ? (
              <>
                <Check />
                Agregado
              </>
            ) : has(product.model) ? (
              'Quitar de lista'
            ) : (
              'Agregar a lista'
            )}
          </Button>
        </div>
      </Reveal>
    </>
  )
}
