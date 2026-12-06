import type { CatalogProduct } from '@/lib/catalog'
import { presentProduct } from '@/lib/product-presentation'
import { ProductCard } from '@/components/ui/product-card'
import { Reveal } from '@/components/ui/reveal'

interface RelatedProductsProps {
  relatedProducts: Array<CatalogProduct>
}

export const RelatedProducts = ({ relatedProducts }: RelatedProductsProps) => {
  if (!relatedProducts || relatedProducts.length === 0) {
    return null
  }

  return (
    <div className="mt-16">
      <Reveal className="text-center mb-12">
        <h2 className="text-4xl lg:text-5xl font-bold text-primary mb-4">Productos Relacionados</h2>
        <p className="text-lg text-gray-600 max-w-2xl mx-auto">
          Descubre otros productos de la misma categoría que podrían interesarte
        </p>
      </Reveal>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 max-w-7xl mx-auto">
        {relatedProducts.map((relatedProduct, index) => (
          <Reveal key={relatedProduct.model} delay={index * 50} className="flex justify-center">
            <div className="w-full max-w-sm">
              <ProductCard product={presentProduct(relatedProduct)} />
            </div>
          </Reveal>
        ))}
      </div>
    </div>
  )
}
