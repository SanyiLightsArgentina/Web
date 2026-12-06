import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Compass,
  Eye,
  Gauge,
  Info,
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
import { ClientLinkCard } from '@/components/admin/ClientLinkCard'
import { usePriceListLinks } from '@/hooks/use-price-list'
import { useSiteMetrics, useWebVitalMetrics } from '@/hooks/use-track'
import { periodDays, summarizeMetrics, todayInBuenosAires } from '@/lib/site-metrics'
import type {
  Channel,
  MetricsDay,
  SiteMetrics,
  SitePage,
  WebVitalMetric,
  WebVitalsReport,
} from '@/lib/site-metrics'

const RANGES = [7, 30, 90] as const
const LONGEST_RANGE = 90
const number = new Intl.NumberFormat('es-AR')

const DAY_FORMATS = {
  short: { day: 'numeric', month: 'short' },
  date: { day: 'numeric', month: 'long' },
  long: { weekday: 'long', day: 'numeric', month: 'long' },
} as const

function formatDay(day: string, style: keyof typeof DAY_FORMATS = 'short') {
  return new Date(`${day}T12:00:00`).toLocaleDateString('es-AR', DAY_FORMATS[style])
}

function addDays(day: string, count: number) {
  const date = new Date(`${day}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

function listRanges(ranges: ReadonlyArray<number>) {
  const names = ranges.map((range) => `${range}`)
  return `${names.slice(0, -1).join(', ')} y ${names.at(-1)} días`
}

/** Why the periods look alike while there are fewer days of data than the longest period. */
function ShortHistory({ since, historyDays }: { since: string; historyDays: number }) {
  const alike = RANGES.filter((range) => range >= historyDays)
  return (
    <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
      Hay{' '}
      <b className="font-semibold text-foreground">
        {historyDays} {historyDays === 1 ? 'día' : 'días'} de datos
      </b>
      {alike.length > 1 ? (
        <>
          , por eso {listRanges(alike)} muestran los mismos números. Desde el{' '}
          <b className="font-semibold text-foreground">
            {formatDay(addDays(since, alike[0]), 'date')}
          </b>
          , “{alike[0]} días” empieza a dejar afuera los primeros días medidos.
        </>
      ) : (
        <>. Los días anteriores al {formatDay(since, 'date')} aparecen en gris: no medíamos.</>
      )}
    </p>
  )
}

export function MetricsTab() {
  const [days, setDays] = useState<number>(30)
  const [showRule, setShowRule] = useState(false)
  const metrics = useSiteMetrics(days)
  const period = metrics.data ? periodDays(metrics.data, days, todayInBuenosAires()) : null
  // Explained until there is enough history to fill the longest period.
  const history =
    period?.since && period.historyDays !== null && period.historyDays < LONGEST_RANGE
      ? { since: period.since, historyDays: period.historyDays }
      : null
  const since = history?.since ?? null
  const links = usePriceListLinks()
  const labels = new Map(
    (links.data ?? []).map((link) => [
      link.id,
      link.seller ? `${link.label} · de ${link.seller}` : link.label,
    ]),
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1">
            <p className="text-sm text-muted-foreground">
              {metrics.isFetching ? (
                'Actualizando…'
              ) : (
                <>
                  Últimos {days} días
                  {since && (
                    <>
                      {' · '}
                      <b className="font-semibold text-foreground">
                        medimos desde el {formatDay(since, 'date')}
                      </b>
                    </>
                  )}
                </>
              )}
            </p>
            <button
              type="button"
              aria-expanded={showRule}
              aria-label="Qué no se cuenta"
              onClick={() => setShowRule((value) => !value)}
              className="grid h-6 w-6 place-items-center rounded-full text-muted-foreground/50 hover:text-muted-foreground"
            >
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {showRule && (
            <p className="max-w-prose text-xs text-muted-foreground/80">
              No cuenta al admin ni a los vendedores, salvo lo que prueban desde un link de cliente.
            </p>
          )}
        </div>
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
      {history && <ShortHistory since={history.since} historyDays={history.historyDays} />}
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
      {metrics.data && period && (
        <Board
          data={metrics.data}
          daily={period.rows}
          linkLabel={(id) => labels.get(id) ?? 'Link eliminado'}
        />
      )}
      <WebVitalsCard days={days} />
    </div>
  )
}

// Field web-vitals -------------------------------------------------------------

const VITAL_LABELS: Record<WebVitalMetric, string> = {
  lcp: 'LCP',
  inp: 'INP',
  cls: 'CLS',
  ttfb: 'TTFB',
  nav: 'Navegación',
}
const VITAL_ORDER: Array<WebVitalMetric> = ['lcp', 'inp', 'cls', 'ttfb', 'nav']

function formatVital(metric: WebVitalMetric, value: number | undefined) {
  if (value === undefined) {
    return '—'
  }
  if (metric === 'cls') {
    return value.toFixed(2)
  }
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`
}

interface VitalGroup {
  route: string
  release: string
  renderer: string
  samples: number
  values: Partial<Record<WebVitalMetric, number>>
}

/** One row per route template, release and renderer, with a p75 per metric. */
export function summarizeWebVitals(data: WebVitalsReport): Array<VitalGroup> {
  const groups = new Map<string, VitalGroup>()
  for (const row of data.rows) {
    const key = `${row.route}\u0000${row.release}\u0000${row.renderer}`
    const group = groups.get(key) ?? {
      route: row.route,
      release: row.release,
      renderer: row.renderer,
      samples: 0,
      values: {},
    }
    group.values[row.metric] = row.p75
    // LCP is reported once per page load, so it is the page sample count.
    if (row.metric === 'lcp') {
      group.samples = row.samples
    } else {
      group.samples = Math.max(group.samples, row.samples)
    }
    groups.set(key, group)
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.route.localeCompare(b.route) ||
      a.release.localeCompare(b.release) ||
      a.renderer.localeCompare(b.renderer),
  )
}

function topAttribution(data: WebVitalsReport): string {
  const labels = new Map<WebVitalMetric, string>()
  for (const row of data.attribution) {
    if (!labels.has(row.metric)) {
      labels.set(row.metric, row.attribution)
    }
  }
  return VITAL_ORDER.flatMap((metric) => {
    const label = labels.get(metric)
    return label ? [`${VITAL_LABELS[metric]} ${label}`] : []
  }).join(' · ')
}

function WebVitalsCard({ days }: { days: number }) {
  const vitals = useWebVitalMetrics(days)
  const rows = vitals.data ? summarizeWebVitals(vitals.data) : []
  const attribution = vitals.data ? topAttribution(vitals.data) : ''

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Gauge className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          Velocidad en el campo (p75)
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Visitas reales, 1 de cada 10 cargas. LCP ≤ 2,5 s · INP ≤ 200 ms · CLS ≤ 0,10 · navegación
          ≤ 200 ms
        </p>
      </CardHeader>
      <CardContent>
        {vitals.isLoading && <p className="text-sm text-muted-foreground">Cargando muestras…</p>}
        {vitals.isError && (
          <p className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
            No se pudieron cargar las mediciones de campo.
            <Button size="sm" variant="outline" onClick={() => vitals.refetch()}>
              Reintentar
            </Button>
          </p>
        )}
        {vitals.data && !rows.length && (
          <p className="py-4 text-sm text-muted-foreground">
            Todavía no hay muestras de campo. Se activan en la próxima visita a la versión
            publicada.
          </p>
        )}
        {rows.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="pb-2 pr-3 font-medium">Ruta</th>
                    <th className="pb-2 pr-3 font-medium">Release</th>
                    <th className="pb-2 pr-3 font-medium">Renderer</th>
                    <th className="pb-2 pr-3 text-right font-medium">Muestras</th>
                    {VITAL_ORDER.map((metric) => (
                      <th key={metric} className="pb-2 pl-3 text-right font-medium">
                        {VITAL_LABELS[metric]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={`${row.route}|${row.release}|${row.renderer}`}
                      className="border-b last:border-0"
                    >
                      <td className="py-2 pr-3 font-mono text-xs">{row.route}</td>
                      <td className="py-2 pr-3 font-mono text-xs">{row.release}</td>
                      <td className="py-2 pr-3 text-xs text-muted-foreground">{row.renderer}</td>
                      <td className="py-2 pr-3 text-right tabular-nums text-muted-foreground">
                        {number.format(row.samples)}
                      </td>
                      {VITAL_ORDER.map((metric) => (
                        <td key={metric} className="py-2 pl-3 text-right tabular-nums">
                          {formatVital(metric, row.values[metric])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {attribution && (
              <p className="mt-3 text-xs text-muted-foreground">
                Elementos más frecuentes: {attribution}
              </p>
            )}
            {vitals.data?.since && (
              <p className="mt-1 text-xs text-muted-foreground">
                Muestras desde el {formatDay(vitals.data.since, 'date')}. Sin URLs, tokens ni datos
                personales.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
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

function Board({
  data,
  daily,
  linkLabel,
}: {
  data: SiteMetrics
  daily: Array<MetricsDay>
  linkLabel: (id: string) => string
}) {
  const { totals } = data
  const { toSite, visits, searched } = summarizeMetrics(data)

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          icon={<Users className="h-4 w-4" />}
          label="Visitantes"
          value={totals.visitors}
          series={{ rows: daily, field: 'visitors' }}
        />
        <Kpi
          icon={<MousePointerClick className="h-4 w-4" />}
          label="Páginas vistas"
          value={totals.page_views}
          series={{ rows: daily, field: 'views' }}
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
                <ClientLinkCard key={link.link_id} link={link} label={linkLabel(link.link_id)} />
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

type Field = 'views' | 'visitors'

/** Diagonal stripes for the days before tracking began. */
function NoDataPattern({ id }: { id: string }) {
  return (
    <pattern
      id={id}
      width="6"
      height="6"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width="6" height="6" fill="hsl(var(--muted))" />
      <line x1="0" y1="0" x2="0" y2="6" stroke="hsl(var(--border))" strokeWidth="3" />
    </pattern>
  )
}

function Sparkline({ rows, field }: { rows: Array<MetricsDay>; field: Field }) {
  const id = useId()
  if (rows.length < 2) {
    return null
  }
  const first = Math.max(
    0,
    rows.findIndex((row) => row.measured),
  )
  const max = Math.max(1, ...rows.map((row) => row[field]))
  const x = (index: number) => (index / (rows.length - 1)) * 100
  const points = rows
    .slice(first)
    .map((row, index) => [x(first + index), 30 - (row[field] / max) * 26 - 2] as const)
  const line = points
    .map(([px, py], index) => `${index ? 'L' : 'M'}${px.toFixed(2)},${py.toFixed(2)}`)
    .join(' ')
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-10 w-full" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.25" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
        </linearGradient>
        <NoDataPattern id={`${id}-none`} />
      </defs>
      {first > 0 && <rect x="0" y="0" width={x(first)} height="30" fill={`url(#${id}-none)`} />}
      <path d={`${line} L100,30 L${x(first)},30 Z`} fill={`url(#${id}-fill)`} />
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
  series?: { rows: Array<MetricsDay>; field: Field }
  footer?: ReactNode
}) {
  return (
    <Card className="overflow-hidden transition-colors hover:border-primary/40">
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
              <Sparkline rows={series.rows} field={series.field} />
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

function ActivityChart({ daily }: { daily: Array<MetricsDay> }) {
  const [metric, setMetric] = useState<Field>('views')
  const [hover, setHover] = useState<number | null>(null)
  const gradient = useId()
  const values = daily.map((day) => day[metric])
  const max = Math.max(4, ...values)
  const top = Math.ceil(max / 4) * 4
  const W = 1000
  const H = 220
  const x = (index: number) => (daily.length < 2 ? W / 2 : (index / (daily.length - 1)) * W)
  const y = (value: number) => H - (value / top) * H
  // The line starts the day tracking began: before it there is no data, not zero visits.
  const first = Math.max(
    0,
    daily.findIndex((day) => day.measured),
  )
  const line = values
    .slice(first)
    .map(
      (value, index) => `${index ? 'L' : 'M'}${x(first + index).toFixed(1)},${y(value).toFixed(1)}`,
    )
    .join(' ')
  const measured = daily.slice(first)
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
                    <NoDataPattern id={`${gradient}-none`} />
                  </defs>
                  {first > 0 && (
                    <rect x="0" y="0" width={x(first)} height={H} fill={`url(#${gradient}-none)`} />
                  )}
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
                  <path d={`${line} L${W},${H} L${x(first)},${H} Z`} fill={`url(#${gradient})`} />
                  {first > 0 && (
                    <line
                      x1={x(first)}
                      x2={x(first)}
                      y1="0"
                      y2={H}
                      stroke="hsl(var(--foreground))"
                      strokeOpacity="0.35"
                      strokeDasharray="3 3"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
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
                {/* Labelled only when the grey zone has room; the tooltip covers narrow ones. */}
                {x(first) / W >= 0.3 && (
                  <span
                    className="pointer-events-none absolute top-2 hidden -translate-x-1/2 whitespace-nowrap rounded-full border bg-card px-2 py-0.5 text-[11px] text-muted-foreground sm:block"
                    style={{ left: `${(x(first) / W) * 50}%` }}
                  >
                    Sin datos · medimos desde el {formatDay(daily[first].day)}
                  </span>
                )}
                {measured.length === 1 && (
                  <span
                    className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
                    style={{
                      left: `${(x(first) / W) * 100}%`,
                      top: `${(y(values[first]) / H) * 100}%`,
                    }}
                  />
                )}
                {active && hover !== null && (
                  <>
                    {active.measured && (
                      <span
                        className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary shadow"
                        style={{
                          left: `${(x(hover) / W) * 100}%`,
                          top: `${(y(values[hover]) / H) * 100}%`,
                        }}
                      />
                    )}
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
                      {active.measured ? (
                        <>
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
                        </>
                      ) : (
                        <p className="mt-1 text-muted-foreground">Sin datos: todavía no medíamos</p>
                      )}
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
                  {measured.map((day) => (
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
                  className={`absolute inset-y-0 left-0 origin-left rounded-md animate-progress [animation-duration:500ms] [animation-timing-function:cubic-bezier(0.16,1,0.3,1)] ${
                    row.alert ? 'bg-destructive/10' : 'bg-primary/[0.08]'
                  }`}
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
