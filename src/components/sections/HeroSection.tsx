import { useEffect, useRef, useState } from 'react'
import { useSiteSettings } from '@/hooks/use-site-settings'
import type { HeroSlide } from '@/lib/site-settings'
import { parseVideoSource } from '@/lib/video-source'
import { Button } from '@/components/ui/button'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { useCarousel } from '@/hooks/use-carousel'
import { useNavigate } from '@tanstack/react-router'
import { useCatalog } from '@/hooks/use-catalog'
import { findProductByModel } from '@/lib/catalog'
import { modelFromRoute, productRoute as routeForModel } from '@/lib/catalog-query'
import { prefetchRoute } from '@/lib/route-prefetch'
import { cn } from '@/lib/utils'

const renderVideoContent = (video: HeroSlide) => {
  if (video.type === 'image') {
    return (
      <img
        src={video.src}
        alt={video.title}
        className="w-full h-full object-cover"
        loading="eager"
        fetchPriority="high"
      />
    )
  }
  const source = parseVideoSource(video.src)
  if (source.kind !== 'youtube') {
    return (
      <video
        key={video.src}
        src={video.src}
        autoPlay
        muted
        loop
        playsInline
        className="w-full h-full object-cover"
      />
    )
  }
  return (
    <iframe
      key={video.src}
      src={source.heroEmbedUrl}
      title={video.title}
      className="w-full h-full object-cover"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
    />
  )
}

const SLIDE_MS = 10_000

export const HeroSection = () => {
  const { settings } = useSiteSettings()
  const professionalVideos = settings.hero
  const {
    index: activeIndex,
    goTo: goToImage,
    touchHandlers,
  } = useCarousel(professionalVideos.length, SLIDE_MS)
  const navigate = useNavigate()
  const { products, isLoaded } = useCatalog()

  const handleProductClick = (route: string) => {
    window.scrollTo(0, 0)
    const model = modelFromRoute(route)
    if (!model) {
      void navigate({ to: route, resetScroll: false })
      return
    }
    if (isLoaded && products.length > 0 && !findProductByModel(products, model)) {
      void navigate({ to: '/productos', resetScroll: false })
      return
    }
    void navigate({ to: routeForModel(model), resetScroll: false })
  }

  const activeVideo = professionalVideos[activeIndex]

  // Keep the outgoing slide mounted for a short fade so slide changes crossfade
  // instead of snapping; only the current slide stays mounted in the long run.
  const prevIndexRef = useRef(activeIndex)
  const [leaving, setLeaving] = useState<{ index: number; fading: boolean } | null>(null)

  useEffect(() => {
    const from = prevIndexRef.current
    prevIndexRef.current = activeIndex
    if (from === activeIndex) {
      return
    }
    setLeaving({ index: from, fading: false })
    let rafId2 = 0
    const rafId1 = requestAnimationFrame(() => {
      rafId2 = requestAnimationFrame(() => setLeaving({ index: from, fading: true }))
    })
    const timer = setTimeout(() => setLeaving(null), 600)
    return () => {
      cancelAnimationFrame(rafId1)
      cancelAnimationFrame(rafId2)
      clearTimeout(timer)
    }
  }, [activeIndex])

  return (
    <section className="relative h-screen w-full overflow-hidden">
      <div className="absolute inset-0" {...touchHandlers}>
        <div className="absolute inset-0">
          {/* Fallback brand gradient so a missing/slow video never shows a flat block. */}
          <div className="absolute inset-0 bg-gradient-to-br from-black via-neutral-900 to-red-950" />

          <div className="absolute inset-0">{renderVideoContent(activeVideo)}</div>

          {leaving && (
            <div
              className={cn(
                'absolute inset-0 transition-opacity duration-500 ease-out',
                leaving.fading ? 'opacity-0' : 'opacity-100',
              )}
            >
              {renderVideoContent(professionalVideos[leaving.index])}
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/30 via-transparent to-black/30" />
        </div>
      </div>

      <div className="absolute bottom-6 right-6 z-20 flex flex-col gap-3">
        {professionalVideos.map((_, index) => (
          <Button
            key={index}
            variant="ghost"
            size="icon"
            onClick={() => goToImage(index)}
            aria-label={`Ver diapositiva ${index + 1}`}
            aria-current={index === activeIndex}
            className={cn(
              'relative h-8 rounded-full p-0 font-bold text-sm overflow-hidden transition-all duration-200 ease-out',
              index === activeIndex
                ? 'w-14 bg-white/20 text-white border border-white/50'
                : 'w-8 bg-black/30 text-white/80 border border-white/20 hover:bg-white/20 hover:text-white hover:border-white/40',
            )}
          >
            <span className="relative z-10">{index + 1}</span>
            {index === activeIndex && professionalVideos.length > 1 && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 h-0.5 w-full origin-left animate-progress bg-white/90 motion-reduce:animate-none"
                style={{ animationDuration: `${SLIDE_MS}ms` }}
              />
            )}
          </Button>
        ))}
      </div>

      <div
        aria-hidden="true"
        className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-1 text-white/70 animate-float-y motion-reduce:animate-none"
      >
        <span className="text-[11px] font-medium uppercase tracking-[0.2em]">Descubrí más</span>
        <ChevronDown className="h-5 w-5" />
      </div>

      <div className="relative z-10 container mx-auto px-4 h-screen flex items-center">
        <div className="w-full">
          <div className="max-w-4xl text-white mb-8 sm:mb-12 mx-auto text-center">
            {activeVideo.new && (
              <div className="mb-6 animate-fade-up motion-reduce:animate-none">
                <span className="inline-block bg-red-600 text-white font-bold text-base sm:text-lg px-6 py-3 rounded-full shadow-2xl border-2 border-white/20">
                  NUEVO
                </span>
              </div>
            )}

            <h1
              key={activeIndex}
              className="animate-fade-up motion-reduce:animate-none text-balance text-2xl sm:text-3xl md:text-4xl lg:text-5xl xl:text-6xl font-bold mb-3 sm:mb-4 md:mb-6 leading-tight"
              style={{ animationDelay: '50ms' }}
            >
              {activeVideo.title}
            </h1>

            <p
              key={`subtitle-${activeIndex}`}
              className="animate-fade-up motion-reduce:animate-none text-pretty text-sm sm:text-base md:text-lg lg:text-xl xl:text-2xl mb-4 sm:mb-6 md:mb-8 max-w-3xl mx-auto opacity-90 leading-relaxed"
              style={{ animationDelay: '100ms' }}
            >
              {activeVideo.subtitle}
            </p>

            <div
              className="animate-fade-up motion-reduce:animate-none flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4"
              style={{ animationDelay: '150ms' }}
            >
              <Button
                size="lg"
                onClick={() => handleProductClick(activeVideo.productRoute)}
                onMouseEnter={() => prefetchRoute(activeVideo.productRoute)}
                onFocus={() => prefetchRoute(activeVideo.productRoute)}
                className="bg-white text-black hover:bg-red-600 hover:text-white shadow-elegant group w-auto text-base sm:text-lg lg:text-xl px-6 sm:px-8 py-6 sm:py-8 font-bold tracking-wide hover:scale-105 transition-all duration-200"
              >
                DESCUBRILO
                <ArrowRight className="ml-3 h-5 w-5 sm:h-6 sm:w-6 group-hover:translate-x-2 transition-transform duration-200" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
