import { lazy, Suspense, useEffect } from 'react'
import { Navigation } from '@/components/ui/navigation'
import { HeroSection } from '@/components/sections/HeroSection'
import { Footer } from '@/components/sections/Footer'
import { useSEO } from '@/hooks/useSEO'

// Below the full-screen hero: only needed once the visitor scrolls.
const ClientsSection = lazy(() =>
  import('@/components/sections/ClientsSection').then((m) => ({ default: m.ClientsSection })),
)
const SupportSection = lazy(() =>
  import('@/components/sections/SupportSection').then((m) => ({ default: m.SupportSection })),
)
const FeaturedProducts = lazy(() =>
  import('@/components/sections/FeaturedProducts').then((m) => ({ default: m.FeaturedProducts })),
)
const WhyChooseUs = lazy(() =>
  import('@/components/sections/WhyChooseUs').then((m) => ({ default: m.WhyChooseUs })),
)

const sectionFallback = <div className="min-h-[20rem] bg-background" aria-hidden />

const Index = () => {
  useSEO({
    title: 'Sanyi Lights Argentina - Iluminación Profesional',
    description:
      'Equipos de iluminación profesional para eventos, espectáculos, TV y escenarios. Calidad premium en Argentina.',
  })

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <HeroSection />
      <Suspense fallback={sectionFallback}>
        <FeaturedProducts />
      </Suspense>
      <Suspense fallback={sectionFallback}>
        <WhyChooseUs />
      </Suspense>
      <Suspense fallback={sectionFallback}>
        <ClientsSection />
      </Suspense>
      <Suspense fallback={sectionFallback}>
        <SupportSection />
      </Suspense>
      <Footer />
    </div>
  )
}

export default Index
