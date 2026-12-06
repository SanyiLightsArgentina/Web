import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Link } from '@/components/ui/app-link'
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon'
import HERO_IMAGE from '@/assets/price-list-hero.webp'
import { ArrowLeft, ArrowRight, PlayCircle, Search } from 'lucide-react'
import { Navigation } from '@/components/ui/navigation'
import { Reveal } from '@/components/ui/reveal'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useBackend } from '@/hooks/use-backend'
import { usePriceListByToken, usePriceListSiteIndex } from '@/hooks/use-price-list'
import { useSiteSettings } from '@/hooks/use-site-settings'
import { productRoute } from '@/lib/catalog-query'
import { useTrack, useTrackSearch } from '@/hooks/use-track'
import { useSEO } from '@/hooks/useSEO'
import {
  FAMILY_PICKER_MIN,
  formatPack,
  formatPrice,
  formatPricePer,
  formatUpdatedOn,
  groupPriceList,
  searchPriceList,
  siteModelFor,
  slug,
} from '@/lib/price-list'
import type { PriceListItem, PriceListSector } from '@/lib/price-list'
import { PRICE_LIST_INQUIRY_MESSAGE, priceListItemMessage, whatsappUrl } from '@/lib/contact'
import logo from '@/assets/logo.png'

// The route loader waits for the private list before rendering the header, so
// start the static hero as soon as this route chunk runs on a cold entry.
if (typeof document !== 'undefined' && window.location.pathname.startsWith('/lista/')) {
  const preload = document.createElement('link')
  preload.rel = 'preload'
  preload.as = 'image'
  preload.href = HERO_IMAGE
  preload.setAttribute('fetchpriority', 'high')
  document.head.append(preload)
}

export const PriceListLoadError = ({ onRetry }: { onRetry: () => void }) => (
  <main className="min-h-screen grid place-items-center bg-neutral-950 px-4 text-center text-white">
    <div className="max-w-md">
      <img
        src={logo}
        alt="Sanyi Lights Argentina"
        className="mx-auto mb-6 h-16 w-16 rounded-full bg-white object-contain p-1"
      />
      <h1 className="text-3xl font-black italic tracking-tight mb-3">No pudimos cargar la lista</h1>
      <p className="text-neutral-300 mb-6">Revisá tu conexión y volvé a intentar.</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-full bg-primary px-5 py-3 font-semibold"
      >
        Reintentar
      </button>
    </div>
  </main>
)

export default function PriceListRoute() {
  const { token } = useParams({ from: '/lista/$token' })
  const metrics = useBackend().metrics
  useSEO({
    title: 'Lista de precios',
    description: 'Lista de precios para clientes de Sanyi Lights Argentina.',
    noIndex: true,
  })
  const list = usePriceListByToken(token)
  const isValidating = list.isPending || list.fetchStatus !== 'idle'
  useEffect(() => {
    if (list.data && !isValidating && !list.isError) {
      metrics.rememberPriceLink(token)
    }
  }, [list.data, isValidating, list.isError, token, metrics])

  if (isValidating) {
    return (
      <>
        <link rel="preload" as="image" href={HERO_IMAGE} fetchPriority="high" />
        <div
          className="min-h-screen grid place-items-center bg-neutral-950"
          role="status"
          aria-label="Cargando lista de precios"
        >
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </>
    )
  }
  if (list.isError) {
    return <PriceListLoadError onRetry={() => void list.refetch()} />
  }
  if (!list.data) {
    return (
      <main className="min-h-screen grid place-items-center bg-neutral-950 px-4 text-center text-white">
        <div className="max-w-md">
          <img
            src={logo}
            alt="Sanyi Lights Argentina"
            className="mx-auto mb-6 h-16 w-16 rounded-full bg-white object-contain p-1"
          />
          <h1 className="text-3xl font-black italic tracking-tight mb-3">
            Este enlace no está disponible
          </h1>
          <p className="text-neutral-300 mb-6">
            Pedile a tu vendedor un enlace nuevo a la lista de precios.
          </p>
          <Link
            to="/productos"
            className="rounded-full bg-primary px-5 py-3 font-semibold inline-block"
          >
            Ver el catálogo
          </Link>
        </div>
      </main>
    )
  }
  return (
    <PriceListView
      items={list.data.items}
      sectorOrder={list.data.sectors}
      updatedOn={list.data.updated_on}
    />
  )
}

function PriceListView({
  items,
  sectorOrder,
  updatedOn,
}: {
  items: Array<PriceListItem>
  sectorOrder: Array<string>
  updatedOn: string | null
}) {
  const { token } = useParams({ from: '/lista/$token' })
  const search = useSearch({ from: '/lista/$token' })
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<PriceListItem | null>(null)
  const { settings } = useSiteSettings()
  const track = useTrack()
  const phone = settings.contact.phone
  // The sector tiles are the first view; the catalog is only read once a list
  // of equipment (sector/family or a search) can show "Ficha y videos".
  const siteIndex = usePriceListSiteIndex(
    Boolean(search.sector || search.familia) || query.trim() !== '',
  )
  const sectors = useMemo(() => groupPriceList(items, sectorOrder), [items, sectorOrder])
  const results = useMemo(() => searchPriceList(items, query), [items, query])
  useTrackSearch(query, results.length, 'price_list')

  const sector = sectors.find((entry) => slug(entry.name) === search.sector)
  const family = sector?.families.find((entry) => slug(entry.name) === search.familia)
  const go = (next: { sector?: string; familia?: string }) => {
    setQuery('')
    void navigate({ to: '/lista/$token', params: { token }, search: next, resetScroll: false })
    document.getElementById('lista')?.scrollIntoView?.({ block: 'start' })
  }
  const open = (item: PriceListItem) => {
    setSelected(item)
    track({ kind: 'price_item_view', itemId: item.id, source: 'price_list' })
  }
  const contact = () => track({ kind: 'whatsapp_click', source: 'price_list' })
  const updated = formatUpdatedOn(updatedOn)

  let body
  if (query.trim()) {
    body = (
      <>
        <Bar
          back={{ label: 'Todos los sectores', onClick: () => setQuery('') }}
          count={results.length}
          noun="resultados"
        />
        <h2 className="text-3xl sm:text-4xl font-black italic tracking-tight mb-5">
          Resultados para “{query.trim()}”
        </h2>
        <Cards items={results} onOpen={open} siteIndex={siteIndex} />
      </>
    )
  } else if (sector && family && sector.families.length >= FAMILY_PICKER_MIN) {
    body = (
      <>
        <Bar
          back={{ label: sector.name, onClick: () => go({ sector: slug(sector.name) }) }}
          count={family.items.length}
        />
        <h2 className="text-3xl sm:text-4xl font-black italic tracking-tight mb-4">
          {family.name}
        </h2>
        <div
          className="sticky top-20 z-20 -mx-4 -mt-2 mb-4 flex gap-2 overflow-x-auto bg-background/85 px-4 py-2 backdrop-blur-md sm:-mx-[4vw] sm:px-[4vw]"
          role="group"
          aria-label="Otros tipos"
        >
          {sector.families.map((entry) => (
            <button
              key={entry.name}
              type="button"
              aria-current={entry === family ? 'page' : undefined}
              onClick={() => go({ sector: slug(sector.name), familia: slug(entry.name) })}
              className="shrink-0 min-h-10 rounded-full border-[1.5px] px-4 text-sm font-semibold whitespace-nowrap transition-all duration-200 ease-out-soft hover:border-primary/50 active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-none aria-[current=page]:bg-primary aria-[current=page]:border-primary aria-[current=page]:text-white"
            >
              {entry.name}
            </button>
          ))}
        </div>
        <Cards items={family.items} onOpen={open} siteIndex={siteIndex} />
      </>
    )
  } else if (sector) {
    body = (
      <SectorView
        sector={sector}
        onBack={() => go({})}
        onFamily={(name) => go({ sector: slug(sector.name), familia: slug(name) })}
        onOpen={open}
        siteIndex={siteIndex}
      />
    )
  } else {
    body = (
      <>
        <h2 className="text-3xl sm:text-4xl font-black italic tracking-tight mb-1">
          ¿Qué equipo buscás?
        </h2>
        <p className="text-sm text-muted-foreground mb-5">
          Elegí un sector para ver todos sus equipos.
        </p>
        <Reveal>
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 sm:gap-4">
            {sectors.map((entry) => (
              <Tile
                key={entry.name}
                label={entry.name}
                count={entry.items.length}
                image={coverOf(entry.items)}
                big
                onClick={() => go({ sector: slug(entry.name) })}
              />
            ))}
          </div>
        </Reveal>
      </>
    )
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navigation />
      <header className="relative overflow-hidden bg-neutral-950 text-white">
        <img
          src={HERO_IMAGE}
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-[50%_70%] opacity-90"
          loading="eager"
          fetchPriority="high"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-neutral-950/95 via-neutral-950/75 to-neutral-950/10" />
        <div className="relative mx-auto max-w-[1240px] px-4 sm:px-[4vw] pt-28 pb-8">
          <Reveal>
            <h1 className="mt-2 max-w-2xl text-[clamp(38px,6vw,64px)] font-black italic leading-none tracking-tight">
              Catálogo y lista de precios
            </h1>
          </Reveal>
          <Reveal delay={50}>
            <p className="mt-3 max-w-lg text-lg text-neutral-200">
              Elegí el sector de equipos que buscás y mirá modelos, embalaje y precio.
              {updated && ` Precio público, actualizado al ${updated}.`}
            </p>
          </Reveal>
          <Reveal delay={100}>
            <label className="relative mt-6 block max-w-xl">
              <span className="sr-only">Buscar equipo o modelo</span>
              <Search
                className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
                placeholder="Buscá por equipo o modelo: beam, wash, P3.91, truss…"
                className="min-h-[52px] w-full rounded-xl bg-white pl-12 pr-4 text-base text-neutral-900 outline-none focus-visible:ring-[3px] focus-visible:ring-primary"
              />
            </label>
          </Reveal>
          <Reveal delay={150}>
            <div className="mt-5 flex flex-wrap gap-2">
              <a
                href={whatsappUrl(phone, PRICE_LIST_INQUIRY_MESSAGE)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={contact}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 font-bold text-white transition-colors duration-200 hover:bg-primary-dark active:scale-[0.98]"
              >
                <WhatsAppIcon className="h-[18px] w-[18px]" />
                {settings.contact.phoneLabel || 'WhatsApp'}
              </a>
              <Link
                to="/productos"
                className="inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-white/70 px-4 font-semibold text-white transition-colors duration-200 hover:bg-white/10"
              >
                Fichas técnicas y videos
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </Reveal>
        </div>
      </header>

      <main id="lista" className="mx-auto max-w-[1240px] scroll-mt-3 px-4 sm:px-[4vw] pt-7 pb-14">
        {body}
      </main>

      <footer className="border-t-[5px] border-primary bg-neutral-950 text-white">
        <div className="mx-auto flex max-w-[1240px] flex-wrap justify-between gap-x-6 gap-y-2 px-4 sm:px-[4vw] pt-6 pb-[calc(6rem_+_env(safe-area-inset-bottom))] text-sm sm:pb-6">
          <b className="font-extrabold italic">SANYI LIGHTS ARGENTINA</b>
          <nav aria-label="Sitio" className="flex flex-wrap gap-x-5 gap-y-1">
            {[
              ['/', 'Inicio'],
              ['/productos', 'Productos'],
              ['/videos', 'Videos'],
              ['/soporte', 'Soporte'],
              ['/about', 'Nosotros'],
            ].map(([to, label]) => (
              <Link key={to} to={to} preload={false} className="underline-offset-4 hover:underline">
                {label}
              </Link>
            ))}
          </nav>
          <span className="text-neutral-400">
            Precios en US$. Sujetos a stock y a modificación sin previo aviso.
          </span>
        </div>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-40 sm:hidden">
        <div className="border-t border-border bg-background/95 px-4 pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] backdrop-blur-md">
          <a
            href={whatsappUrl(phone, PRICE_LIST_INQUIRY_MESSAGE)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={contact}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 font-bold text-white transition-colors duration-200 hover:bg-primary-dark active:scale-[0.98]"
          >
            <WhatsAppIcon className="h-[18px] w-[18px]" />
            Consultar por WhatsApp
          </a>
        </div>
      </div>

      <ItemDialog
        item={selected}
        onClose={() => setSelected(null)}
        phone={phone}
        siteModel={selected ? siteModelFor(selected, siteIndex) : undefined}
        onContact={contact}
      />
    </div>
  )
}

function coverOf(items: Array<PriceListItem>) {
  return items.find((item) => item.image)?.image ?? ''
}

function Bar({
  back,
  count,
  noun = 'modelos',
}: {
  back: { label: string; onClick: () => void }
  count: number
  noun?: string
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <button
        type="button"
        onClick={back.onClick}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border-[1.5px] border-foreground px-3.5 font-semibold"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {back.label}
      </button>
      <span className="text-sm text-muted-foreground">
        {count} {noun}
      </span>
    </div>
  )
}

function SectorView({
  sector,
  onBack,
  onFamily,
  onOpen,
  siteIndex,
}: {
  sector: PriceListSector
  onBack: () => void
  onFamily: (name: string) => void
  onOpen: (item: PriceListItem) => void
  siteIndex: ReadonlyMap<string, string>
}) {
  const picker = sector.families.length >= FAMILY_PICKER_MIN
  return (
    <>
      <Bar back={{ label: 'Todos los sectores', onClick: onBack }} count={sector.items.length} />
      <h2 className="text-3xl sm:text-4xl font-black italic tracking-tight mb-4">{sector.name}</h2>
      {picker ? (
        <>
          <p className="text-sm text-muted-foreground -mt-2 mb-5">Elegí el tipo de equipo.</p>
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 sm:gap-4">
            {sector.families.map((family) => (
              <Tile
                key={family.name}
                label={family.name}
                count={family.items.length}
                image={coverOf(family.items)}
                onClick={() => onFamily(family.name)}
              />
            ))}
          </div>
        </>
      ) : sector.families.length > 1 ? (
        <>
          <div className="flex gap-2 overflow-x-auto pb-2 mb-2" role="group" aria-label="Ir a">
            {sector.families.map((family) => (
              <a
                key={family.name}
                href={`#g-${slug(family.name)}`}
                className="shrink-0 inline-flex min-h-10 items-center rounded-full border-[1.5px] px-4 text-sm font-semibold whitespace-nowrap"
              >
                {family.name}
              </a>
            ))}
          </div>
          {sector.families.map((family) => (
            <Reveal key={family.name}>
              <section aria-labelledby={`g-${slug(family.name)}`}>
                <h3
                  id={`g-${slug(family.name)}`}
                  className="mt-7 mb-3 scroll-mt-3 border-b-2 border-foreground pb-1.5 text-xl font-extrabold"
                >
                  {family.name}
                </h3>
                <Cards items={family.items} onOpen={onOpen} siteIndex={siteIndex} />
              </section>
            </Reveal>
          ))}
        </>
      ) : (
        <Cards items={sector.items} onOpen={onOpen} siteIndex={siteIndex} />
      )}
    </>
  )
}

function Photo({ src, className = '' }: { src: string; className?: string }) {
  return src ? (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      className={`aspect-square w-full bg-white object-contain ${className}`}
    />
  ) : (
    <div className={`aspect-square w-full bg-muted ${className}`} />
  )
}

function Tile({
  label,
  count,
  image,
  big,
  onClick,
}: {
  label: string
  count: number
  image: string
  big?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col overflow-hidden rounded-[14px] border bg-card text-left transition duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-primary hover:bg-accent/5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
    >
      <Photo src={image} className="border-b" />
      <b
        className={`block px-3 pt-2.5 font-extrabold leading-tight ${big ? 'text-lg' : 'text-base'}`}
      >
        {label}
      </b>
      <span className="block px-3 pt-0.5 pb-3 text-sm text-muted-foreground">
        {count} {count === 1 ? 'modelo' : 'modelos'}
      </span>
    </button>
  )
}

function Cards({
  items,
  onOpen,
  siteIndex,
}: {
  items: Array<PriceListItem>
  onOpen: (item: PriceListItem) => void
  siteIndex: ReadonlyMap<string, string>
}) {
  if (!items.length) {
    return (
      <p className="py-10 text-lg text-muted-foreground">
        No encontramos equipos con esa búsqueda. Probá con otra palabra o escribinos por WhatsApp.
      </p>
    )
  }
  return (
    <Reveal>
      <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2.5 sm:gap-3.5">
        {items.map((item) => {
          const price = formatPrice(item.price)
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpen(item)}
              className="flex flex-col overflow-hidden rounded-[14px] border bg-card text-left transition duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-primary hover:bg-accent/5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
            >
              <div className="relative w-full">
                <Photo src={item.image} />
                {item.is_new && (
                  <span className="absolute left-2.5 top-2.5 rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-white">
                    Nuevo
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
                <span className="text-[15px] font-bold leading-snug">{item.name}</span>
                <span className="text-[13px] text-muted-foreground break-words">{item.model}</span>
                <span className="mt-auto pt-2 text-lg sm:text-[19px] font-extrabold whitespace-nowrap">
                  {price ?? 'Consultar'}
                </span>
                {price && item.price_per && (
                  <span className="text-xs text-muted-foreground">{formatPricePer(item)}</span>
                )}
                {siteModelFor(item, siteIndex) && (
                  <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                    <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Ficha y videos
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>
    </Reveal>
  )
}

function ItemDialog({
  item,
  onClose,
  phone,
  siteModel,
  onContact,
}: {
  item: PriceListItem | null
  onClose: () => void
  phone: string
  siteModel?: string
  onContact: () => void
}) {
  const price = item ? formatPrice(item.price) : null
  return (
    <Dialog
      open={!!item}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent className="max-w-[min(760px,calc(100vw-24px))] max-h-[92vh] overflow-y-auto p-0 sm:rounded-[18px] gap-0">
        {item && (
          <div className="grid sm:grid-cols-2">
            <Photo src={item.image} className="max-sm:max-h-[42vh]" />
            <div className="flex flex-col gap-2.5 p-6">
              <span className="text-sm font-bold text-primary">
                {item.family}
                {item.is_new && ' · Nuevo'}
              </span>
              <DialogTitle className="text-2xl font-extrabold leading-tight">
                {item.name}
              </DialogTitle>
              <DialogDescription className="sr-only">
                Precio y embalaje de {item.name}
              </DialogDescription>
              <div className="text-[32px] font-black italic tracking-tight whitespace-nowrap">
                {price ?? 'Consultar precio'}
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Modelo</dt>
                <dd className="font-semibold break-words">{item.model || '—'}</dd>
                <dt className="text-muted-foreground">Precio</dt>
                <dd className="font-semibold">
                  {price ? formatPricePer(item) || 'por unidad' : 'A confirmar con tu vendedor'}
                </dd>
                <dt className="text-muted-foreground">Embalaje</dt>
                <dd className="font-semibold">{formatPack(item) || '—'}</dd>
              </dl>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <a
                  href={whatsappUrl(phone, priceListItemMessage(item.name, item.model))}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onContact}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 font-bold text-white hover:bg-primary-dark"
                >
                  <WhatsAppIcon className="h-[18px] w-[18px]" />
                  Consultar por WhatsApp
                </a>
                {siteModel && (
                  <Link
                    to={productRoute(siteModel)}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-foreground px-4 font-semibold hover:bg-muted"
                  >
                    <PlayCircle className="h-4 w-4" aria-hidden="true" />
                    Ver ficha y videos
                  </Link>
                )}
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                Precio público en US$. Confirmá stock y condiciones con tu vendedor.
              </p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
