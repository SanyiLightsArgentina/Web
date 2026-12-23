import { QueryClientProvider } from '@tanstack/react-query'
import { Outlet, useLocation, useRouteContext } from '@tanstack/react-router'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/toaster'
import { useWhatsAppContact } from '@/hooks/use-contact'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import { BackendProvider } from '@/hooks/use-backend'
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon'
import { useTrackPageViews } from '@/hooks/use-track'
import { isPanelPath } from '@/lib/auth'
import { getProductionBackend } from '@/lib/backend'
import { queryClient } from '@/lib/queries'
import { useWebVitals } from '@/lib/web-vitals'

/** The production composition root: the router and App share one Backend and cache. */
export const appContext = { backend: getProductionBackend(), queryClient }

export function PageLoader() {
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

function FieldMetrics() {
  useWebVitals()
  return null
}

function App() {
  const { backend, queryClient } = useRouteContext({ from: '__root__' })
  return (
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <Toaster />
        <PageViews />
        <FieldMetrics />
        <QuoteListProvider>
          <Outlet />
          <WhatsAppButton />
        </QuoteListProvider>
        <Analytics />
        <SpeedInsights />
      </QueryClientProvider>
    </BackendProvider>
  )
}

export default App
