import { lazy, Suspense } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/lib/queries'
import { BrowserRouter, Routes, Route, useLocation, Navigate } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import Index from './pages/Index'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/toaster'
import { useWhatsAppContact } from '@/hooks/use-contact'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import { BackendProvider } from '@/hooks/use-backend'
import { getSupabaseBackend } from '@/lib/backend'
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon'
import { useTrackPageViews } from '@/hooks/use-track'
import { isPanelPath } from '@/lib/auth'

// Lazy load pages to reduce initial bundle and improve TTI
const Products = lazy(() => import('./pages/Products'))
const ProductDetail = lazy(() => import('./pages/ProductDetail'))
const NotFound = lazy(() => import('./pages/NotFound'))
const About = lazy(() => import('./pages/About'))
const Videos = lazy(() => import('./pages/Videos'))
const Support = lazy(() => import('./pages/Support'))
const Admin = lazy(() => import('./pages/Admin'))
const Sellers = lazy(() => import('./pages/Sellers'))
const PriceList = lazy(() => import('./pages/PriceList'))

function PageLoader() {
  return (
    <div
      className="min-h-screen flex items-center justify-center bg-background"
      aria-label="Cargando"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  )
}

// Componente condicional para el botón de WhatsApp
const WhatsAppButton = () => {
  const location = useLocation()
  const { openWhatsApp } = useWhatsAppContact()
  const isAdminPage = isPanelPath(location.pathname)
  // La lista de precios tiene su propio botón de WhatsApp, que registra el sector de origen.
  const isPriceList = location.pathname.startsWith('/lista/')

  if (isAdminPage || isPriceList) {
    return null
  }

  return (
    <Button
      onClick={openWhatsApp}
      size="lg"
      className="fixed bottom-6 right-6 z-50 bg-green-500 hover:bg-green-600 text-white shadow-lg rounded-full w-16 h-16 p-0 flex items-center justify-center transition-all duration-300 hover:scale-110"
      aria-label="Contactar por WhatsApp"
    >
      <WhatsAppIcon className="h-8 w-8" />
    </Button>
  )
}

function PageViews() {
  useTrackPageViews()
  return null
}

function App() {
  return (
    <BackendProvider backend={getSupabaseBackend()}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <BrowserRouter>
            <PageViews />
            <QuoteListProvider>
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  <Route path="/" element={<Index />} />
                  <Route path="/productos" element={<Products />} />
                  <Route path="/products" element={<Navigate to="/productos" replace />} />
                  <Route path="/producto/:model" element={<ProductDetail />} />
                  <Route path="/about" element={<About />} />
                  <Route path="/videos" element={<Videos />} />
                  <Route path="/soporte" element={<Support />} />
                  <Route path="/download-center" element={<Navigate to="/soporte" replace />} />
                  <Route path="/admin" element={<Admin />} />
                  <Route path="/vendedores" element={<Sellers />} />
                  <Route path="/lista/:token" element={<PriceList />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>

              <WhatsAppButton />
            </QuoteListProvider>
          </BrowserRouter>
          <Analytics />
          <SpeedInsights />
        </TooltipProvider>
      </QueryClientProvider>
    </BackendProvider>
  )
}

export default App
