import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ChevronDown,
  Compass,
  Eye,
  LayoutGrid,
  Link2,
  MessageCircle,
  MousePointerClick,
  Search,
  Tags,
  Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { usePriceListLinks } from '@/hooks/use-price-list'
import { useSiteMetrics } from '@/hooks/use-track'
import { summarizeMetrics } from '@/lib/site-metrics'
import type { Channel, SiteMetrics, SitePage } from '@/lib/site-metrics'

const RANGES = [7, 30, 90] as const
const number = new Intl.NumberFormat('es-AR')

function formatDay(day: string, style: 'short' | 'long' = 'short') {
  const date = new Date(`${day}T12:00:00`)
  return style === 'short'
    ? date.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })
    : date.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
}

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

export function MetricsTab() {
  const [days, setDays] = useState<number>(30)
  const metrics = useSiteMetrics(days)
  const links = usePriceListLinks()
  const labels = new Map((links.data ?? []).map((link) => [link.id, link.label]))

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {metrics.isFetching ? 'Actualizando…' : `Últimos ${days} días`}
        </p>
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
              className="rounded-md px-3.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {range} días
            </button>
          ))}
        </div>
      </div>
      {metrics.isLoading && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-32 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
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
      {metrics.data && (
        <Board data={metrics.data} linkLabel={(id) => labels.get(id) ?? 'Link eliminado'} />
      )}
    </div>
  )
}

const PAGE_LABELS: Record<SitePage, string> = {
  home: 'Inicio',
  catalog: 'Catálogo',
  product: 'Fichas de producto',
  about: 'Nosotros',
  videos: 'Videos',
  support: 'Soporte',
  price_list: 'Listas de precios',
  other: 'Otras',
}
const CHANNEL_LABELS: Record<Channel, string> = {
  direct: 'Directo',
  google: 'Google',
  search: 'Otros buscadores',
  instagram: 'Instagram',
  facebook: 'Facebook',
  whatsapp: 'WhatsApp',
  youtube: 'YouTube',
  price_list: 'Listas de precios',
  other: 'Otros sitios',
}
const CHANNEL_COLORS: Record<Channel, string> = {
  direct: 'bg-slate-400',
  google: 'bg-blue-500',
  search: 'bg-sky-400',
  instagram: 'bg-pink-500',
  facebook: 'bg-indigo-500',
  whatsapp: 'bg-green-500',
  youtube: 'bg-red-600',
  price_list: 'bg-primary',
  other: 'bg-amber-500',
}

function percent(part: number, whole: number) {
  return whole ? `${Math.round((part / whole) * 100)}%` : '0%'
}

function Board({ data, linkLabel }: { data: SiteMetrics; linkLabel: (id: string) => string }) {
  const { totals, daily } = data
  const { toSite, visits, searched } = summarizeMetrics(data)

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          icon={<Users className="h-4 w-4" />}
          label="Visitantes"
          value={totals.visitors}
          series={daily.map((day) => day.visitors)}
        />
        <Kpi
          icon={<MousePointerClick className="h-4 w-4" />}
          label="Páginas vistas"
          value={totals.page_views}
          series={daily.map((day) => day.views)}
        />
        <Kpi
          icon={<Eye className="h-4 w-4" />}
          label="Equipos vistos"
          value={totals.product_views + totals.price_item_views}
          footer={
            <>
              <b className="font-semibold text-foreground">{number.format(totals.quote_adds)}</b>{' '}
              agregados a cotización
            </>
          }
        />
        <Kpi
          icon={<MessageCircle className="h-4 w-4" />}
          label="Consultas por WhatsApp"
          value={totals.whatsapp_clicks}
          footer={
            <>
              <b className="font-semibold text-foreground">
                {percent(totals.whatsapp_clicks, totals.visits)}
              </b>{' '}
              de las visitas
            </>
          }
        />
      </div>

      <ActivityChart daily={daily} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChannelsCard rows={data.channels} total={visits} />
        <Ranking
          title="Secciones más visitadas"
          icon={<LayoutGrid className="h-4 w-4" />}
          empty="Sin visitas todavía."
          rows={data.pages.map((row) => ({
            label: PAGE_LABELS[row.page] ?? row.page,
            value: row.views,
          }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-3">
        <Ranking
          title="Equipos más vistos"
          icon={<Eye className="h-4 w-4" />}
          empty="Sin visitas todavía."
          rows={data.top_products.slice(0, 8).map((row) => ({
            label: row.label,
            value: row.views,
            tag: row.quote_adds ? `${number.format(row.quote_adds)} a cotización` : undefined,
          }))}
        />
        <Ranking
          title="Categorías más vistas"
          icon={<Tags className="h-4 w-4" />}
          empty="Sin visitas todavía."
          rows={data.top_categories
            .slice(0, 8)
            .map((row) => ({ label: row.label, value: row.views }))}
        />
        <Ranking
          title="Lo más buscado"
          icon={<Search className="h-4 w-4" />}
          empty="Sin búsquedas todavía."
          rows={searched.map((row) => ({
            ...row,
            tag: row.alert ? 'No lo encontraron' : undefined,
          }))}
        />
      </div>

      <section aria-labelledby="lists-title" className="space-y-4 border-t pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id="lists-title" className="text-lg font-semibold">
            Listas de precios
          </h2>
          <p className="text-sm text-muted-foreground">
            <b className="font-semibold text-foreground tabular-nums">
              {number.format(totals.price_list_views)}
            </b>{' '}
            links abiertos ·{' '}
            <b className="font-semibold text-foreground tabular-nums">{number.format(toSite)}</b>{' '}
            equipos vistos en la web desde un link
          </p>
        </div>
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Ranking
            title="Lo más visto en las listas"
            icon={<Link2 className="h-4 w-4" />}
            empty="Sin visitas todavía."
            rows={data.top_price_items
              .slice(0, 8)
              .map((row) => ({ label: row.label, value: row.views }))}
          />
          {!data.links.length ? (
            <Card>
              <CardContent className="p-6 text-sm text-muted-foreground">
                Ningún link abierto en este período.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.links.map((link) => (
                <ClientCard key={link.link_id} link={link} label={linkLabel(link.link_id)} />
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  )
}

function ChannelsCard({ rows, total }: { rows: SiteMetrics['channels']; total: number }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Compass className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          De dónde llegan
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!rows.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Sin visitas todavía.</p>
        ) : (
          <>
            <div className="flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {rows.map((row) => (
                <span
                  key={row.channel}
                  className={CHANNEL_COLORS[row.channel]}
                  style={{ width: `${(row.visits / total) * 100}%` }}
                />
              ))}
            </div>
            <ul className="mt-4 space-y-1">
              {rows.map((row) => (
                <li key={row.channel} className="flex h-9 items-center gap-3 text-sm">
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${CHANNEL_COLORS[row.channel]}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {CHANNEL_LABELS[row.channel] ?? row.channel}
                  </span>
                  <span className="w-12 text-right text-muted-foreground tabular-nums">
                    {percent(row.visits, total)}
                  </span>
                  <span className="w-10 text-right font-semibold tabular-nums">
                    {number.format(row.visits)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}

// KPI with sparkline -----------------------------------------------------------

function Sparkline({ values }: { values: Array<number> }) {
  const gradient = useId()
  if (values.length < 2) {
    return null
  }
  const max = Math.max(1, ...values)
  const points = values.map(
    (value, index) => [(index / (values.length - 1)) * 100, 30 - (value / max) * 26 - 2] as const,
  )
  const line = points
    .map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ')
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-10 w-full" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.25" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L100,30 L0,30 Z`} fill={`url(#${gradient})`} />
      <path
        d={line}
        fill="none"
        stroke="hsl(var(--primary))"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function Kpi({
  icon,
  label,
  value,
  series,
  footer,
}: {
  icon: ReactNode
  label: string
  value: number
  series?: Array<number>
  footer?: ReactNode
}) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="flex h-full flex-col p-5 pb-0">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span
            className="grid h-7 w-7 place-items-center rounded-md bg-primary/10 text-primary"
            aria-hidden="true"
          >
            {icon}
          </span>
          {label}
        </div>
        <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums">
          {number.format(value)}
        </p>
        <div className="mt-auto pt-2">
          {series ? (
            <div className="-mx-5">
              <Sparkline values={series} />
            </div>
          ) : (
            <p className="pb-5 text-xs text-muted-foreground">{footer}</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// Activity chart ---------------------------------------------------------------

function ActivityChart({ daily }: { daily: SiteMetrics['daily'] }) {
  const [metric, setMetric] = useState<'views' | 'visitors'>('views')
  const [hover, setHover] = useState<number | null>(null)
  const gradient = useId()
  const values = daily.map((day) => day[metric])
  const max = Math.max(4, ...values)
  const top = Math.ceil(max / 4) * 4
  const W = 1000
  const H = 220
  const x = (index: number) => (daily.length < 2 ? W / 2 : (index / (daily.length - 1)) * W)
  const y = (value: number) => H - (value / top) * H
  const line = values
    .map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`)
    .join(' ')
  const active = hover === null ? null : daily[hover]
  const total = values.reduce((sum, value) => sum + value, 0)
  const label = metric === 'views' ? 'páginas vistas' : 'visitantes'

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-2">
        <div>
          <CardTitle className="text-lg">Actividad</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            <b className="font-semibold text-foreground tabular-nums">{number.format(total)}</b>{' '}
            {label} en el período
          </p>
        </div>
        <div
          className="inline-flex rounded-lg bg-muted p-1 text-sm"
          role="group"
          aria-label="Métrica"
        >
          {(
            [
              ['views', 'Páginas vistas'],
              ['visitors', 'Visitantes'],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={metric === value}
              onClick={() => setMetric(value)}
              className="rounded-md px-3 py-1 font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {text}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {daily.length < 2 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            Todavía no hay suficientes datos.
          </p>
        ) : (
          <figure>
            <div className="relative grid grid-cols-[32px_minmax(0,1fr)] gap-2">
              <div
                className="flex h-[220px] flex-col justify-between text-right text-[11px] tabular-nums text-muted-foreground"
                aria-hidden="true"
              >
                {[top, (top * 3) / 4, top / 2, top / 4, 0].map((tick) => (
                  <span
                    key={tick}
                    className="-translate-y-1/2 first:translate-y-0 last:translate-y-0"
                  >
                    {number.format(tick)}
                  </span>
                ))}
              </div>
              <div
                className="relative h-[220px]"
                onMouseLeave={() => setHover(null)}
                onMouseMove={(event) => {
                  const box = event.currentTarget.getBoundingClientRect()
                  setHover(
                    Math.max(
                      0,
                      Math.min(
                        daily.length - 1,
                        Math.round(((event.clientX - box.left) / box.width) * (daily.length - 1)),
                      ),
                    ),
                  )
                }}
              >
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  preserveAspectRatio="none"
                  className="absolute inset-0 h-full w-full overflow-visible"
                  role="img"
                  aria-label={`${label} por día`}
                >
                  <defs>
                    <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {[0.25, 0.5, 0.75].map((fraction) => (
                    <line
                      key={fraction}
                      x1="0"
                      x2={W}
                      y1={H * fraction}
                      y2={H * fraction}
                      stroke="hsl(var(--border))"
                      strokeDasharray="4 6"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                  <line
                    x1="0"
                    x2={W}
                    y1={H}
                    y2={H}
                    stroke="hsl(var(--border))"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path d={`${line} L${W},${H} L0,${H} Z`} fill={`url(#${gradient})`} />
                  <path
                    d={line}
                    fill="none"
                    stroke="hsl(var(--primary))"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                  {hover !== null && (
                    <line
                      x1={x(hover)}
                      x2={x(hover)}
                      y1="0"
                      y2={H}
                      stroke="hsl(var(--foreground))"
                      strokeOpacity="0.25"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </svg>
                {active && hover !== null && (
                  <>
                    <span
                      className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary shadow"
                      style={{
                        left: `${(x(hover) / W) * 100}%`,
                        top: `${(y(values[hover]) / H) * 100}%`,
                      }}
                    />
                    <div
                      className="pointer-events-none absolute top-0 z-10 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md"
                      style={{
                        left: `${(x(hover) / W) * 100}%`,
                        transform: `translateX(${hover > daily.length / 2 ? 'calc(-100% - 12px)' : '12px'})`,
                      }}
                    >
                      <p className="font-medium first-letter:uppercase">
                        {formatDay(active.day, 'long')}
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        <b className="text-foreground tabular-nums">
                          {number.format(active.views)}
                        </b>{' '}
                        páginas vistas
                      </p>
                      <p className="text-muted-foreground">
                        <b className="text-foreground tabular-nums">
                          {number.format(active.visitors)}
                        </b>{' '}
                        visitantes
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>
            <figcaption
              className="ml-10 mt-2 flex justify-between text-[11px] text-muted-foreground"
              aria-hidden="true"
            >
              {[0, Math.floor((daily.length - 1) / 2), daily.length - 1].map((index) => (
                <span key={index}>{formatDay(daily[index].day)}</span>
              ))}
            </figcaption>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-xs text-muted-foreground">Ver tabla</summary>
              <table className="mt-2 w-full max-w-md text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="font-medium">Día</th>
                    <th className="text-right font-medium">Páginas vistas</th>
                    <th className="text-right font-medium">Visitantes</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((day) => (
                    <tr key={day.day}>
                      <td>{formatDay(day.day)}</td>
                      <td className="text-right tabular-nums">{day.views}</td>
                      <td className="text-right tabular-nums">{day.visitors}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </figure>
        )}
      </CardContent>
    </Card>
  )
}

// Rankings ---------------------------------------------------------------------

function Ranking({
  title,
  icon,
  empty,
  rows,
}: {
  title: string
  icon: ReactNode
  empty: string
  rows: Array<{ label: string; value: number; tag?: string; alert?: boolean }>
}) {
  const max = Math.max(1, ...rows.map((row) => row.value))
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <span className="text-muted-foreground" aria-hidden="true">
            {icon}
          </span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!rows.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ol className="space-y-1">
            {rows.map((row, index) => (
              <li key={`${row.label}-${index}`} className="relative overflow-hidden rounded-md">
                <div
                  className={`absolute inset-y-0 left-0 rounded-md ${row.alert ? 'bg-destructive/10' : 'bg-primary/[0.08]'}`}
                  style={{ width: `${(row.value / max) * 100}%` }}
                  aria-hidden="true"
                />
                <div className="relative flex h-10 items-center gap-3 px-3 text-sm">
                  <span
                    className={`w-5 shrink-0 text-xs font-semibold tabular-nums ${index < 3 ? 'text-primary' : 'text-muted-foreground'}`}
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{row.label}</span>
                  {row.tag && (
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${row.alert ? 'bg-destructive/15 text-destructive' : 'bg-background/80 text-muted-foreground'}`}
                    >
                      {row.tag}
                    </span>
                  )}
                  <span className="w-10 shrink-0 text-right font-semibold tabular-nums">
                    {number.format(row.value)}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}

// Clients ----------------------------------------------------------------------

function ClientCard({ link, label }: { link: SiteMetrics['links'][number]; label: string }) {
  const [open, setOpen] = useState(false)
  const items = link.top_items ?? []
  const searches = link.searches ?? []
  const steps = [
    { label: 'Visitas', value: link.opens },
    { label: 'Personas', value: link.visitors },
    { label: 'A la web', value: link.product_views },
    { label: 'WhatsApp', value: link.whatsapp_clicks },
  ]
  return (
    <Card className="flex flex-col">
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
        <dl className="grid grid-cols-4 gap-2 text-center">
          {steps.map((step) => (
            <div key={step.label} className="rounded-lg bg-muted/60 px-1 py-2">
              <dd className="text-lg font-bold tabular-nums">{number.format(step.value)}</dd>
              <dt className="text-[11px] text-muted-foreground">{step.label}</dt>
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
