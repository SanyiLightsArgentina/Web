import type { KeyboardEvent } from 'react'
import { productImageUrl } from '@/lib/product-images'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCarousel } from '@/hooks/use-carousel'
import { cn } from '@/lib/utils'

interface ProductImageGalleryProps {
  images: Array<string>
  productDescription: string
}

export const ProductImageGallery = ({ images, productDescription }: ProductImageGalleryProps) => {
  const {
    index: currentImageIndex,
    next: nextImage,
    previous: prevImage,
    goTo: goToImage,
    touchHandlers,
  } = useCarousel(images.length)

  if (images.length === 0) {
    return null
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return
    }
    event.preventDefault()
    if (event.key === 'ArrowLeft') {
      prevImage()
    } else {
      nextImage()
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="p-6">
        {/* Imagen principal: imágenes apiladas que se funden entre sí. */}
        <div
          className="relative aspect-square overflow-hidden rounded-lg bg-gray-50 outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          role="group"
          aria-label="Galería de imágenes del producto"
          tabIndex={0}
          onKeyDown={onKeyDown}
          {...touchHandlers}
        >
          {images.map((image, index) => (
            <img
              key={index}
              src={productImageUrl(image, 'detail')}
              alt={`${productDescription} - Imagen ${index + 1}`}
              aria-hidden={index !== currentImageIndex}
              className={cn(
                'absolute inset-0 h-full w-full object-contain p-4 transition-opacity duration-300 ease-out',
                index === currentImageIndex ? 'opacity-100' : 'opacity-0',
              )}
              loading={index === 0 ? 'eager' : 'lazy'}
              fetchPriority={index === 0 ? 'high' : undefined}
            />
          ))}

          {/* Botones de navegación */}
          {images.length > 1 && (
            <>
              <Button
                variant="outline"
                size="icon"
                onClick={prevImage}
                aria-label="Imagen anterior"
                className="absolute left-3 top-1/2 -translate-y-1/2 bg-white/95 hover:bg-white shadow-lg border-gray-200 h-9 w-9 rounded-full"
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={nextImage}
                aria-label="Imagen siguiente"
                className="absolute right-3 top-1/2 -translate-y-1/2 bg-white/95 hover:bg-white shadow-lg border-gray-200 h-9 w-9 rounded-full"
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>

        {/* Thumbnails de navegación */}
        {images.length > 1 && (
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {images.map((image, index) => (
              <button
                key={index}
                type="button"
                onClick={() => goToImage(index)}
                aria-label={`Ver imagen ${index + 1}`}
                aria-current={index === currentImageIndex}
                className={cn(
                  'flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition duration-200 hover:scale-105 active:scale-95',
                  index === currentImageIndex
                    ? 'border-primary ring-2 ring-primary/30 shadow-md'
                    : 'border-gray-200 hover:border-gray-300 opacity-80 hover:opacity-100',
                )}
              >
                <img
                  src={productImageUrl(image, 'thumb')}
                  alt={`Thumbnail ${index + 1}`}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
