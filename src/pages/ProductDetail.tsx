import { Navigation } from '@/components/ui/navigation'
import { Button } from '@/components/ui/button'
import { lazy, Suspense, useEffect } from 'react'
import { useParams, useNavigate, useLocation } from '@tanstack/react-router'
import { catalogReturnHref } from '@/lib/catalog-location'
import { relatedProducts as selectRelatedProducts } from '@/lib/catalog-query'
import { findProductByModel } from '@/lib/catalog'
import { useCatalogSuspense } from '@/hooks/use-catalog'
import { useSEO } from '@/hooks/useSEO'
import { useTrack } from '@/hooks/use-track'
import { primaryProductImage } from '@/lib/product-images'
import {
  ProductHeader,
  ProductTechnicalDescription,
  ProductImageGallery,
  ProductSpecifications,
} from '@/components/product'

// Below the first view: their chunks download after the product is on screen.
const ProductVideos = lazy(() =>
  import('@/components/product/ProductVideos').then((module) => ({
    default: module.ProductVideos,
  })),
)
const RelatedProducts = lazy(() =>
  import('@/components/product/RelatedProducts').then((module) => ({
    default: module.RelatedProducts,
  })),
)
// Below the first view: the footer downloads after the product is on screen.
const Footer = lazy(() =>
  import('@/components/sections/Footer').then((module) => ({ default: module.Footer })),
)

const FooterFallback = () => (
  <Suspense fallback={null}>
    <Footer />
  </Suspense>
)

const MAX_META_DESCRIPTION_LENGTH = 160

export const ProductLoadError = ({ onRetry }: { onRetry: () => void }) => (
  <div className="min-h-screen bg-background">
    <Navigation />
    <div className="pt-20">
      <div className="container mx-auto px-4 py-8 text-center" role="alert">
        <p className="text-muted-foreground mb-4">No se pudo cargar el producto.</p>
        <Button onClick={onRetry}>Reintentar</Button>
      </div>
    </div>
  </div>
)

const ProductDetail = () => {
  const { model } = useParams({ from: '/producto/$model' })
  const navigate = useNavigate()
  const location = useLocation()
  const { products, isLoaded, error, refetch } = useCatalogSuspense()

  const product = findProductByModel(products, model || '')

  const summary = product?.description?.trim() ?? ''
  const description = summary
    ? summary.length > MAX_META_DESCRIPTION_LENGTH
      ? `${summary.slice(0, MAX_META_DESCRIPTION_LENGTH).trim()}…`
      : summary
    : `Equipo de iluminación profesional ${product?.model || model}. Cotizá por WhatsApp.`

  useSEO({
    title: product?.model ?? 'Producto',
    description: product ? description : 'Producto no encontrado.',
    image: primaryProductImage(product, 'detail') || undefined,
    noIndex: !product,
  })

  const relatedProducts = selectRelatedProducts(products, product, 3)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [model])

  const track = useTrack()
  const productId = product?.id
  useEffect(() => {
    if (productId !== undefined) {
      track({ kind: 'product_view', productId })
    }
  }, [productId, track])

  if (error) {
    return <ProductLoadError onRetry={refetch} />
  }

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="pt-20">
          <div className="container mx-auto px-4 py-8">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
              <p className="text-muted-foreground text-lg">Cargando producto...</p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="pt-20">
          <div className="container mx-auto px-4 py-8">
            <div className="text-center">
              <h1 className="text-2xl font-bold mb-4">Producto no encontrado</h1>
              <p className="text-muted-foreground mb-4">
                El producto &ldquo;{model}&rdquo; no esta disponible.
              </p>
              <Button
                onClick={() =>
                  void navigate({
                    resetScroll: false,
                    to: catalogReturnHref({
                      pathname: location.pathname,
                      search: location.searchStr,
                      state: location.state,
                    }),
                  })
                }
              >
                Volver a Productos
              </Button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <div className="pt-20">
        <div className="container mx-auto px-4 py-4">
          <ProductHeader product={product} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-8">
            {/* Columna izquierda - Imágenes del producto */}
            <div className="lg:col-span-1 space-y-6 lg:sticky lg:top-24 lg:self-start">
              <ProductImageGallery
                images={product.images || []}
                productDescription={product.description}
              />
              <ProductSpecifications contents={product.contents || []} />
            </div>

            {/* Columna derecha - Descripción Técnica */}
            <div className="lg:col-span-2 space-y-6">
              <ProductTechnicalDescription
                technical_description={product.technical_description || ''}
              />
            </div>
          </div>

          <Suspense fallback={null}>
            <ProductVideos videos={product.videos || []} productModel={product.model} />
          </Suspense>

          <Suspense fallback={null}>
            <RelatedProducts relatedProducts={relatedProducts} />
          </Suspense>
        </div>
      </div>

      <FooterFallback />
    </div>
  )
}

export default ProductDetail
