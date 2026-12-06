import { Button } from '@/components/ui/button'
import { Menu, Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { Link } from '@/components/ui/app-link'
import { NavigationLinks } from './navigation-links'
import logo from '@/assets/logo.png'
import { useQuoteList } from '@/hooks/use-quote-list'
import { useReducedMotion } from '@/hooks/use-reduced-motion'

// Sheets and the search dialog: only downloaded when the visitor reaches for them.
const loadOverlays = () => import('./navigation-overlays')
const NavigationOverlays = lazy(() =>
  loadOverlays().then((module) => ({ default: module.NavigationOverlays })),
)

const preloadOverlays = () => {
  // A speculative download must not turn a hover into an unhandled rejection.
  void loadOverlays().catch(() => {})
}

const scrollToContact = (event: MouseEvent) => {
  event.preventDefault()
  document.getElementById('contacto')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export const Navigation = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isQuoteOpen, setIsQuoteOpen] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [overlaysReady, setOverlaysReady] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  const { items } = useQuoteList()
  const reducedMotion = useReducedMotion()
  const [scrolled, setScrolled] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    if (reducedMotion) {
      return
    }
    let frame = 0
    const measure = () => {
      const doc = document.documentElement
      const total = doc.scrollHeight - window.innerHeight
      setScrolled(window.scrollY > 12)
      setProgress(total > 0 ? Math.min(window.scrollY / total, 1) : 0)
    }
    const onScroll = () => {
      if (frame) {
        return
      }
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) {
        cancelAnimationFrame(frame)
      }
    }
  }, [reducedMotion])

  const openOverlay = (event: MouseEvent<HTMLButtonElement>, show: () => void) => {
    opener.current = event.currentTarget
    // Mount and open only after the chunk is here: a failed download leaves the
    // trigger collapsed and the page intact.
    void loadOverlays()
      .then(() => {
        setOverlaysReady(true)
        setIsMenuOpen(false)
        setIsQuoteOpen(false)
        setIsSearchOpen(false)
        show()
      })
      .catch(() => {})
  }

  const restoreFocus = (event: Event) => {
    event.preventDefault()
    opener.current?.focus()
  }

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${scrolled ? 'bg-black/90 backdrop-blur-xl border-b border-white/10 shadow-lg' : 'bg-black backdrop-blur-md border-b border-transparent shadow-lg'}`}
    >
      <div className="container mx-auto px-4">
        <div className="flex items-center justify-between h-20">
          <Link to="/" className="flex items-center space-x-4 hover:opacity-80 transition-opacity">
            <div className="w-20 h-20 bg-black rounded-full flex items-center justify-center shadow-lg">
              <img
                src={logo}
                alt="Sanyi Lights Argentina"
                className={`w-16 h-16 object-contain transition-transform duration-300 ${scrolled ? 'scale-90' : 'scale-100'}`}
              />
            </div>
            <div className="hidden sm:block">
              <span className="text-xl font-bold text-white">Sanyi Lights</span>
              <span className="text-sm opacity-90 ml-2 text-white">Argentina</span>
            </div>
          </Link>
          <NavigationLinks layout="desktop" onContact={scrollToContact} />
          <div className="flex items-center space-x-4">
            <Button
              variant="ghost"
              aria-label="Buscar productos"
              aria-haspopup="dialog"
              aria-expanded={isSearchOpen}
              size="icon"
              onMouseEnter={preloadOverlays}
              onFocus={preloadOverlays}
              onClick={(event) => openOverlay(event, () => setIsSearchOpen(true))}
              className="relative bg-white/10 hover:bg-white/20 text-white border border-white/20 hover:border-white/30 h-9 w-9 sm:h-10 sm:w-10"
            >
              <Search className="h-4 w-4 sm:h-5 sm:w-5" />
            </Button>
            <Button
              variant="default"
              className="bg-primary text-white hover:bg-primary/90"
              aria-haspopup="dialog"
              aria-expanded={isQuoteOpen}
              onMouseEnter={preloadOverlays}
              onFocus={preloadOverlays}
              onClick={(event) => openOverlay(event, () => setIsQuoteOpen(true))}
            >
              Cotizar lista ({items.length})
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Abrir menú"
              aria-haspopup="dialog"
              aria-expanded={isMenuOpen}
              onMouseEnter={preloadOverlays}
              onFocus={preloadOverlays}
              onClick={(event) => openOverlay(event, () => setIsMenuOpen(true))}
              className="xl:hidden transition-all duration-300 text-white"
            >
              <Menu data-icon="inline-start" />
            </Button>
          </div>
          {overlaysReady && (
            <Suspense fallback={null}>
              <NavigationOverlays
                searchOpen={isSearchOpen}
                onSearchOpenChange={setIsSearchOpen}
                quoteOpen={isQuoteOpen}
                onQuoteOpenChange={setIsQuoteOpen}
                menuOpen={isMenuOpen}
                onMenuOpenChange={setIsMenuOpen}
                onContact={scrollToContact}
                onCloseAutoFocus={restoreFocus}
              />
            </Suspense>
          )}
        </div>
      </div>
      {!reducedMotion && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-primary"
          style={{ transform: `scaleX(${progress})` }}
        />
      )}
    </nav>
  )
}
