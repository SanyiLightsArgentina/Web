import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ClientLinkCard } from '@/components/admin/ClientLinkCard'
import { PriceListLinks } from '@/components/admin/PriceListLinks'
import { usePriceListLinks } from '@/hooks/use-price-list'
import { useLinkMetrics } from '@/hooks/use-track'
import { toast } from '@/hooks/use-toast'

const RANGES = [7, 30, 90] as const

/**
 * Everything a seller can do: make links for their clients, share them, switch them off,
 * and see what each client looked at. The rest of the panel is admin-only (enforced by RLS).
 */
export function SellerWorkspace({
  username,
  onLogout,
}: {
  username: string
  onLogout: () => Promise<void>
}) {
  const logout = () =>
    onLogout().catch((error: unknown) =>
      toast({
        variant: 'destructive',
        title: 'No se pudo cerrar la sesión',
        description: error instanceof Error ? error.message : 'Volvé a intentar.',
      }),
    )
  return (
    <div className="min-h-screen bg-muted/30">
      <header className="flex h-16 items-center justify-between gap-3 border-b border-border/70 bg-white/90 px-4 sm:px-6">
        <p className="min-w-0 truncate text-sm">
          <span className="text-muted-foreground">Sanyi Lights · </span>
          <span className="font-medium">{username}</span>
        </p>
        <Button
          onClick={logout}
          variant="ghost"
          size="sm"
          className="rounded-lg text-muted-foreground"
          aria-label="Cerrar Sesión"
        >
          <LogOut className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">Cerrar Sesión</span>
        </Button>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <h1 className="mb-2 text-2xl font-bold tracking-tight sm:text-3xl">Mis links</h1>
          <p className="text-sm text-muted-foreground">
            Creá un link de la lista de precios para cada cliente y mandáselo. Cada link vence solo;
            acá ves cuáles siguen activos y qué miró cada cliente.
          </p>
        </div>
        <PriceListLinks role="seller" />
        <SellerMetrics />
      </main>
    </div>
  )
}

function SellerMetrics() {
  const [days, setDays] = useState<number>(30)
  const metrics = useLinkMetrics(days)
  const links = usePriceListLinks()
  const labels = new Map((links.data ?? []).map((link) => [link.id, link.label]))
  return (
    <section aria-labelledby="seller-metrics-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="seller-metrics-title" className="text-lg font-semibold">
          Qué vieron tus clientes
        </h2>
        <div
          className="inline-flex rounded-lg border bg-background p-1 shadow-sm"
          role="group"
          aria-label="Período"
        >
          {RANGES.map((range) => (
            <button
              key={range}
              type="button"
              aria-pressed={range === days}
              onClick={() => setDays(range)}
              className="rounded-md px-3 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {range} días
            </button>
          ))}
        </div>
      </div>
      {metrics.isLoading && (
        <div className="h-32 animate-pulse rounded-xl bg-muted" aria-hidden="true" />
      )}
      {metrics.isError && (
        <Card>
          <CardContent role="alert" className="flex items-center justify-between gap-3 p-5 text-sm">
            No se pudieron cargar las métricas.
            <Button size="sm" variant="outline" onClick={() => metrics.refetch()}>
              Reintentar
            </Button>
          </CardContent>
        </Card>
      )}
      {metrics.data && !metrics.data.length && (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Ningún cliente abrió tus links en los últimos {days} días.
          </CardContent>
        </Card>
      )}
      {metrics.data && metrics.data.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {metrics.data.map((link) => (
            <ClientLinkCard
              key={link.link_id}
              link={link}
              label={labels.get(link.link_id) ?? 'Link'}
            />
          ))}
        </div>
      )}
    </section>
  )
}
