import { ProductCard } from '@/components/ui/product-card'
import { Button } from '@/components/ui/button'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { Link } from '@/components/ui/app-link'
import { useIsMobile } from '@/hooks/use-mobile'
import { newProducts } from '@/lib/catalog-query'
import { presentProduct } from '@/lib/product-presentation'
import { useCatalog } from '@/hooks/use-catalog'
import { useRef } from 'react'
import { prefetchRoute } from '@/lib/route-prefetch'
import { Reveal } from '@/components/ui/reveal'

export const FeaturedProducts = () => {
  const { isMobile } = useIsMobile()
  const { products, isLoaded, error } = useCatalog()
  const featuredProducts = newProducts(products)

  const scrollContainerRef = useRef<HTMLDivElement>(null)

  const scrollLeft = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: -400, behavior: 'smooth' })
    }
  }

  const scrollRight = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: 400, behavior: 'smooth' })
    }
  }

  return (
    <section className="py-16 bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto px-4">
        <Reveal className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl text-primary font-bold mb-4 text-balance">
            Descubrí las novedades
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed text-pretty">
            Conocé los nuevos equipos de iluminación profesional que sumamos al catálogo.
          </p>
        </Reveal>

        {error ? (
          <p className="text-center text-muted-foreground mb-8">
            No se pudieron cargar las novedades.
          </p>
        ) : !isLoaded ? (
          <div className="text-center py-8">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
            <p className="text-muted-foreground text-lg">Cargando productos destacados...</p>
          </div>
        ) : featuredProducts.length === 0 ? (
          <p className="text-center text-muted-foreground mb-8">
            Próximamente vamos a sumar nuevas novedades.
          </p>
        ) : (
          <>
            {/* Vista móvil: Grid 2 columnas simple */}
            {isMobile && (
              <div className="mb-10 max-w-2xl mx-auto">
                <div className="grid grid-cols-2 items-stretch gap-3 sm:gap-4">
                  {featuredProducts.map((product, index) => (
                    <Reveal
                      key={product.model}
                      delay={Math.min(index, 4) * 50}
                      className="h-full w-full"
                    >
                      <ProductCard product={presentProduct(product)} />
                    </Reveal>
                  ))}
                </div>
              </div>
            )}

            {/* Vista desktop: Fila horizontal con navegación */}
            {!isMobile && (
              <div className="group/rail relative mb-10">
                {/* Flechas: aparecen al pasar el mouse o al enfocar la fila; visibles en táctil */}
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Ver novedades anteriores"
                  onClick={scrollLeft}
                  className="absolute left-4 top-1/2 z-10 h-12 w-12 -translate-y-1/2 scale-90 rounded-full border-2 border-gray-200 bg-white p-0 opacity-0 shadow-lg transition-[opacity,transform,background-color,border-color] duration-200 ease-out group-hover/rail:scale-100 group-hover/rail:opacity-100 group-focus-within/rail:scale-100 group-focus-within/rail:opacity-100 hover:border-primary hover:bg-gray-50 hover:text-foreground focus-visible:scale-100 focus-visible:opacity-100 [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100"
                >
                  <ChevronLeft className="h-6 w-6" />
                </Button>

                {/* Fila con scroll, scroll-snap y bordes difuminados */}
                <div className="[mask-image:linear-gradient(to_right,transparent,black_5rem,black_calc(100%-5rem),transparent)] [-webkit-mask-image:linear-gradient(to_right,transparent,black_5rem,black_calc(100%-5rem),transparent)] focus-within:[mask-image:none] focus-within:[-webkit-mask-image:none]">
                  <div
                    ref={scrollContainerRef}
                    className="flex snap-x snap-mandatory gap-6 overflow-x-auto scroll-px-20 px-20 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    {featuredProducts.map((product, index) => (
                      <Reveal
                        key={product.model}
                        delay={Math.min(index, 5) * 50}
                        className="w-80 flex-shrink-0 snap-start"
                      >
                        <ProductCard product={presentProduct(product)} />
                      </Reveal>
                    ))}
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Ver más novedades"
                  onClick={scrollRight}
                  className="absolute right-4 top-1/2 z-10 h-12 w-12 -translate-y-1/2 scale-90 rounded-full border-2 border-gray-200 bg-white p-0 opacity-0 shadow-lg transition-[opacity,transform,background-color,border-color] duration-200 ease-out group-hover/rail:scale-100 group-hover/rail:opacity-100 group-focus-within/rail:scale-100 group-focus-within/rail:opacity-100 hover:border-primary hover:bg-gray-50 hover:text-foreground focus-visible:scale-100 focus-visible:opacity-100 [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100"
                >
                  <ChevronRight className="h-6 w-6" />
                </Button>
              </div>
            )}
          </>
        )}

        <Reveal className="text-center" delay={150}>
          <Link
            to="/productos"
            onClick={() => window.scrollTo(0, 0)}
            onMouseEnter={() => prefetchRoute('/productos')}
            onFocus={() => prefetchRoute('/productos')}
          >
            <Button size="lg" className="group">
              Ver Todos los Productos
              <ArrowRight className="ml-2 h-5 w-5 transition-transform duration-200 ease-out group-hover:translate-x-1" />
            </Button>
          </Link>
        </Reveal>
      </div>
    </section>
  )
}
