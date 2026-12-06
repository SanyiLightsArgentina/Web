import { useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import type { LinkMetrics } from '@/lib/site-metrics'

const number = new Intl.NumberFormat('es-AR')

function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 60) {
    return 'hace un rato'
  }
  const hours = Math.round(minutes / 60)
  if (hours < 24) {
    return `hace ${hours} h`
  }
  const days = Math.round(hours / 24)
  return days === 1 ? 'ayer' : `hace ${days} días`
}

/** What one client did through their price-list link, for admins and for the seller who sent it. */
export function ClientLinkCard({ link, label }: { link: LinkMetrics; label: string }) {
  const [open, setOpen] = useState(false)
  const items = link.top_items ?? []
  const searches = link.searches ?? []
  const steps = [
    { label: 'Visitas', value: link.opens },
    { label: 'Personas', value: link.visitors },
    { label: 'Productos', value: link.item_views },
    { label: 'A la web', value: link.product_views },
    { label: 'WhatsApp', value: link.whatsapp_clicks },
  ]
  return (
    <Card className="hover-lift flex flex-col hover:border-primary/40 hover:shadow-elegant">
      <CardContent className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-center gap-3">
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary"
            aria-hidden="true"
          >
            {label.trim().charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold">{label}</p>
            <p className="text-xs text-muted-foreground">Última visita {ago(link.last_seen)}</p>
          </div>
        </div>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(3.5rem,1fr))] gap-1.5 text-center">
          {steps.map((step) => (
            <div key={step.label} className="min-w-0 rounded-lg bg-muted/60 px-0.5 py-2">
              <dd className="text-lg font-bold tabular-nums">{number.format(step.value)}</dd>
              <dt className="text-[11px] leading-tight text-muted-foreground">{step.label}</dt>
            </div>
          ))}
        </dl>
        {(items.length > 0 || searches.length > 0) && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="mt-auto flex items-center justify-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {open ? 'Ocultar' : 'Qué miró y qué buscó'}
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
        )}
        {open && (
          <div className="grid grid-cols-1 gap-3 border-t pt-3 text-sm">
            {items.length > 0 && (
              <ul className="space-y-1">
                {items.map((item) => (
                  <li key={`${item.source}-${item.label}`} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    <span className="shrink-0 rounded bg-muted px-1.5 text-[10px] text-muted-foreground">
                      {item.source === 'web' ? 'Web' : 'Lista'}
                    </span>
                    <span className="w-6 shrink-0 text-right tabular-nums">{item.views}</span>
                  </li>
                ))}
              </ul>
            )}
            {searches.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {searches.map((search) => (
                  <span
                    key={search.query}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
                  >
                    <Search className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                    {search.query}
                    <span className="text-muted-foreground">×{search.count}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
