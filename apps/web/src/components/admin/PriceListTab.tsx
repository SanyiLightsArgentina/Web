import { useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, FormEvent, ReactNode } from 'react'
import {
  ArrowRight,
  Download,
  ImagePlus,
  Package,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { usePriceListAdmin } from '@/hooks/use-price-list'
import { PriceListLinks } from '@/components/admin/PriceListLinks'
import { useMediaDraft } from '@/hooks/use-media-draft'
import { errorMessage } from '@/lib/utils'
import { PACK_TYPES, PRICE_LIST_LIMITS, preparePriceListItem } from '@sanyi/core/price-list'
import type { PriceListDraft, PriceListItem, PricePer } from '@sanyi/core/price-list'
import {
  comparePriceLists,
  formatDecimal,
  formatPack,
  formatPrice,
  formatPricePer,
  formatUpdatedOn,
  linkStatus,
  parsePrice,
  parsePriceListCsv,
  priceListToCsv,
  searchPriceList,
} from '@/lib/price-list'
import type { CsvImport, PriceListDiff } from '@/lib/price-list'

type Admin = ReturnType<typeof usePriceListAdmin>
type Pending = CsvImport & { source: string; diff: PriceListDiff }

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name })
  anchor.click()
  URL.revokeObjectURL(url)
}

function isTyping(target: EventTarget | null) {
  if (!target || typeof target !== 'object') {
    return false
  }
  const editable = 'isContentEditable' in target && Boolean(target.isContentEditable)
  const tag = 'tagName' in target && typeof target.tagName === 'string' ? target.tagName : ''
  return editable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)
}

export function PriceListTab() {
  const admin = usePriceListAdmin()
  const items = useMemo(() => admin.items.data ?? [], [admin.items.data])
  const [pending, setPending] = useState<Pending | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = (text: string, source: string) => {
    if (admin.isSaving) {
      return
    }
    const parsed = parsePriceListCsv(text)
    setPending({ ...parsed, source, diff: comparePriceLists(items, parsed.items) })
  }
  const readFile = async (file?: File) => {
    if (file && !admin.isSaving) {
      load(await file.text(), file.name)
    }
  }

  // Pasting spreadsheet cells anywhere on the tab starts an upload.
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (isTyping(event.target) || admin.isSaving) {
        return
      }
      const text = event.clipboardData?.getData('text') ?? ''
      if (text.includes('\n')) {
        event.preventDefault()
        const parsed = parsePriceListCsv(text)
        setPending({
          ...parsed,
          source: 'Celdas pegadas',
          diff: comparePriceLists(items, parsed.items),
        })
      }
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  }, [items, admin.isSaving])

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    void readFile(event.dataTransfer.files[0])
  }
  const publish = async () => {
    if (!pending || pending.errors.length || admin.isSaving) {
      return
    }
    const result = await admin.replaceAll(pending.items)
    if (result.ok) {
      setPending(null)
    }
  }
  const updated = formatUpdatedOn(admin.settings.data?.updated_on ?? null)

  return (
    <div
      className="relative space-y-5"
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) {
          setDragging(false)
        }
      }}
      onDrop={drop}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-primary/5 backdrop-blur-[1px]">
          <p className="flex items-center gap-2 rounded-full bg-background px-5 py-3 font-semibold shadow">
            <Upload className="h-5 w-5 text-primary" aria-hidden="true" />
            Soltá la planilla para subirla
          </p>
        </div>
      )}

      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-3 sm:px-6">
          <div className="flex items-baseline gap-3 sm:mr-auto">
            <span className="text-3xl font-bold tabular-nums">{items.length}</span>
            <span className="text-sm text-muted-foreground">
              equipos
              {updated && (
                <>
                  {' '}
                  · actualizada el <b className="font-medium text-foreground">{updated}</b>
                </>
              )}
            </span>
          </div>
          <p className="hidden text-xs text-muted-foreground lg:block">
            Arrastrá la planilla o pegá las celdas (Ctrl+V)
          </p>
          <div className="grid gap-2 sm:flex">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={!items.length}
              onClick={() =>
                download(
                  `lista-precios-${new Date().toLocaleDateString('en-CA')}.csv`,
                  priceListToCsv(items),
                )
              }
            >
              <Download className="mr-2 h-4 w-4" />
              Descargar planilla
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={admin.isSaving}
              onClick={() => fileInput.current?.click()}
            >
              <Upload className="mr-2 h-4 w-4" />
              Subir lista nueva
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              className="sr-only"
              tabIndex={-1}
              aria-label="Elegir planilla"
              onChange={(event) => {
                void readFile(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>
        </CardContent>
      </Card>

      {pending && (
        <UploadPreview
          pending={pending}
          activeLinks={
            (admin.links.data ?? []).filter((link) => linkStatus(link) === 'active').length
          }
          onPublish={publish}
          onCancel={() => setPending(null)}
          busy={admin.isSaving}
        />
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
        <ItemsCard admin={admin} items={items} />
        <div className="xl:sticky xl:top-6">
          <PriceListLinks role="admin" />
        </div>
      </div>
    </div>
  )
}

// Upload ----------------------------------------------------------------------

function UploadPreview({
  pending,
  activeLinks,
  onPublish,
  onCancel,
  busy,
}: {
  pending: Pending
  activeLinks: number
  onPublish: () => void
  onCancel: () => void
  busy: boolean
}) {
  const { diff, errors } = pending
  if (errors.length) {
    return (
      <Card className="border-destructive/40">
        <CardContent role="alert" className="space-y-3 p-5">
          <p className="font-semibold">
            {pending.source}: hay que corregir{' '}
            {errors.length === 1 ? '1 fila' : `${errors.length} filas`}
          </p>
          <ul className="max-h-44 list-disc space-y-0.5 overflow-y-auto pl-5 text-sm text-destructive">
            {errors.slice(0, 20).map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cerrar
          </Button>
        </CardContent>
      </Card>
    )
  }
  return (
    <Card className="border-primary/40 shadow-md">
      <CardContent role="status" className="grid gap-5 p-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-sm text-muted-foreground">{pending.source}</p>
            <p className="text-lg font-semibold">{pending.items.length} equipos</p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat value={diff.changed.length} label="cambian" />
            <Stat value={diff.added} label="nuevos" />
            <Stat value={diff.removed} label="se quitan" />
          </div>
          {activeLinks > 0 && (
            <p className="text-sm leading-snug text-muted-foreground">
              Al publicar se dan de baja{' '}
              {activeLinks === 1 ? 'el link activo' : `los ${activeLinks} links activos`}. Los
              vendedores tienen que mandar links nuevos.
            </p>
          )}
          <div className="mt-auto flex gap-2">
            <Button type="button" className="flex-1" disabled={busy} onClick={onPublish}>
              {busy ? 'Publicando...' : 'Publicar lista'}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              Cancelar
            </Button>
          </div>
        </div>
        {diff.changed.length ? (
          <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border text-sm">
            {diff.changed.map((change) => (
              <li
                key={`${change.name}|${change.model}`}
                className="flex items-center gap-3 px-3 py-2"
              >
                <span className="min-w-0 flex-1 truncate">
                  {change.name} <span className="text-muted-foreground">{change.model}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground line-through">
                  {formatPrice(change.from) ?? 'Consultar'}
                </span>
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="w-24 shrink-0 text-right font-semibold tabular-nums">
                  {formatPrice(change.to) ?? 'Consultar'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="grid place-items-center rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
            {diff.added || diff.removed
              ? 'Ningún precio cambia.'
              : 'Igual a la lista publicada. Al publicar se actualiza la fecha.'}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className={`rounded-lg px-2 py-2 ${value ? 'bg-primary/10' : 'bg-muted'}`}>
      <p className="text-xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

// Items -----------------------------------------------------------------------

const EMPTY: PriceListDraft = {
  sector: '',
  family: '',
  name: '',
  model: '',
  price: null,
  price_per: '',
  pack_type: '',
  pack_qty: null,
  pack_area: null,
  is_new: false,
  image: '',
}
const PAGE = 60
const PRICE_PER_OPTIONS: ReadonlyArray<readonly [PricePer, string]> = [
  ['', 'Sin indicar'],
  ['unit', 'Unidad'],
  ['pack', 'Embalaje completo'],
  ['kit', 'Kit'],
]

function ItemsCard({ admin, items }: { admin: Admin; items: Array<PriceListItem> }) {
  const [query, setQuery] = useState('')
  const [sector, setSector] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [editing, setEditing] = useState<(PriceListDraft & { id?: number }) | null>(null)
  const sectors = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      counts.set(item.sector, (counts.get(item.sector) ?? 0) + 1)
    }
    return [...counts]
  }, [items])
  const sectorItems = useMemo(
    () => (sector ? items.filter((item) => item.sector === sector) : items),
    [items, sector],
  )
  const shown = useMemo(() => searchPriceList(sectorItems, query), [sectorItems, query])
  const reset = () => setLimit(PAGE)

  return (
    <Card className="min-w-0">
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="mr-auto text-lg">Equipos</CardTitle>
          <label className="relative order-3 w-full sm:order-none sm:w-64">
            <span className="sr-only">Buscar equipos</span>
            <Search
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                reset()
              }}
              placeholder="Nombre o modelo"
              className="h-9 pl-9"
            />
          </label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="order-2 h-9 shrink-0 sm:order-none"
            onClick={() => setEditing({ ...EMPTY, sector })}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Agregar
          </Button>
        </div>
        {sectors.length > 1 && (
          <div
            className="flex gap-1.5 overflow-x-auto pb-1 pr-6 [mask-image:linear-gradient(to_right,black,black_calc(100%-1.5rem),transparent)] [-webkit-mask-image:linear-gradient(to_right,black,black_calc(100%-1.5rem),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:pb-0 sm:pr-0 sm:[mask-image:none] sm:[-webkit-mask-image:none]"
            role="group"
            aria-label="Sector"
          >
            {[['', items.length] as const, ...sectors].map(([name, count]) => (
              <button
                key={name || 'all'}
                type="button"
                aria-pressed={sector === name}
                onClick={() => {
                  setSector(name)
                  reset()
                }}
                className="shrink-0 rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              >
                {name || 'Todos'} <span className="tabular-nums opacity-70">{count}</span>
              </button>
            ))}
          </div>
        )}
      </CardHeader>
      <CardContent className="px-0 pb-2">
        {admin.items.isLoading && (
          <p role="status" className="px-6 pb-4 text-sm text-muted-foreground">
            Cargando...
          </p>
        )}
        {admin.items.isError && (
          <p role="alert" className="px-6 pb-4 text-sm text-destructive">
            No se pudo cargar la lista.
          </p>
        )}
        {admin.items.isSuccess && !items.length && (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">
            Subí la planilla para cargar la lista.
          </p>
        )}
        {shown.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-sm">
              <thead>
                <tr className="border-y bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                  <th className="py-2 pl-4 pr-3 font-medium sm:pl-6">Equipo</th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell md:w-24">Familia</th>
                  <th className="hidden px-3 py-2 font-medium lg:table-cell lg:w-28">Embalaje</th>
                  <th className="w-[7.5rem] py-2 pl-3 pr-4 text-right font-medium sm:pr-6 md:w-32">
                    Precio
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shown.slice(0, limit).map((item) => (
                  <tr
                    key={item.id}
                    tabIndex={0}
                    onClick={() => setEditing(item)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        setEditing(item)
                      }
                    }}
                    className="cursor-pointer hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                    aria-label={`Editar ${item.name}`}
                  >
                    <td className="py-2 pl-4 pr-3 sm:pl-6">
                      <div className="flex min-w-0 items-center gap-3">
                        {item.image ? (
                          <img
                            src={item.image}
                            alt=""
                            loading="lazy"
                            className="h-9 w-9 shrink-0 rounded-md border bg-white object-contain sm:h-10 sm:w-10"
                          />
                        ) : (
                          <span className="h-9 w-9 shrink-0 rounded-md bg-muted sm:h-10 sm:w-10" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            {item.name}
                            {item.is_new && (
                              <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                                Nuevo
                              </span>
                            )}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{item.model}</p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-3 py-2 text-muted-foreground [overflow-wrap:anywhere] md:table-cell">
                      {item.family}
                    </td>
                    <td className="hidden px-3 py-2 text-muted-foreground [overflow-wrap:anywhere] lg:table-cell">
                      {formatPack(item) || '—'}
                    </td>
                    <td className="py-2 pl-3 pr-4 text-right sm:pr-6">
                      <p
                        className={`font-semibold tabular-nums [overflow-wrap:anywhere] ${item.price === null ? 'text-muted-foreground' : ''}`}
                      >
                        {formatPrice(item.price) ?? 'Consultar'}
                      </p>
                      {item.price !== null && item.price_per && (
                        <p className="text-xs leading-tight text-muted-foreground [overflow-wrap:anywhere]">
                          {formatPricePer(item)}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {admin.items.isSuccess && items.length > 0 && !shown.length && (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">Sin resultados.</p>
        )}
        {shown.length > limit && (
          <Button
            type="button"
            variant="ghost"
            className="mt-1 w-full"
            onClick={() => setLimit((value) => value + PAGE * 3)}
          >
            Ver más ({shown.length - limit})
          </Button>
        )}
      </CardContent>
      {editing && (
        <ItemEditor
          key={editing.id ?? 'new'}
          item={editing}
          items={items}
          onClose={() => setEditing(null)}
          admin={admin}
        />
      )}
    </Card>
  )
}

function ItemEditor({
  item,
  items,
  onClose,
  admin,
}: {
  item: PriceListDraft & { id?: number }
  items: Array<PriceListItem>
  onClose: () => void
  admin: Admin
}) {
  const { session, isUploading, upload } = useMediaDraft()
  const [draft, setDraft] = useState(item)
  const [priceText, setPriceText] = useState(formatDecimal(item.price))
  const [areaText, setAreaText] = useState(formatDecimal(item.pack_area))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const photoInput = useRef<HTMLInputElement>(null)
  const price = parsePrice(priceText)
  const packArea = parsePrice(areaText)
  const areaInvalid = packArea === undefined || packArea === 0
  const set = (patch: Partial<PriceListDraft>) => {
    setError('')
    setDraft((previous) => ({ ...previous, ...patch }))
  }
  const sectors = useMemo(() => [...new Set(items.map((entry) => entry.sector))], [items])
  const packTypes = useMemo(
    () => [...new Set([...PACK_TYPES, ...items.map((entry) => entry.pack_type).filter(Boolean)])],
    [items],
  )
  const families = useMemo(
    () => [
      ...new Set(
        items.filter((entry) => entry.sector === draft.sector).map((entry) => entry.family),
      ),
    ],
    [items, draft.sector],
  )
  const existing = item.id
  const busy = admin.isSaving || isUploading

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (price === undefined || areaInvalid || busy) {
      return
    }
    const { id: _id, ...current } = draft
    const packAreaValue = packArea ?? null
    let fields: PriceListDraft
    try {
      fields = preparePriceListItem({ ...current, price, pack_area: packAreaValue })
    } catch (error_) {
      setError(errorMessage(error_, 'Revisá los datos del equipo.'))
      return
    }
    setError('')
    // Publish through the upload session so closing the editor only discards unused photos.
    const result =
      existing !== undefined
        ? await admin.saveItem(session, { ...fields, id: existing }, item.image)
        : await admin.addItem(session, fields)
    if (result.ok) {
      onClose()
    }
  }
  const uploadPhoto = async (file: File | undefined) => {
    if (!file) {
      return
    }
    const image = await upload(file, { kind: 'price-list-image' }, 'No se pudo subir la foto')
    if (image) {
      set({ image })
    }
  }
  const remove = async () => {
    if (existing === undefined || busy) {
      return
    }
    const result = await admin.deleteItem({ id: existing, image: item.image })
    if (result.ok) {
      onClose()
    }
  }

  const field = 'h-10 border-border bg-background shadow-none'
  const pricePer = formatPricePer(draft)
  const preview =
    price === null || price === undefined
      ? 'Consultar'
      : `${formatPrice(price)}${pricePer ? ` ${pricePer}` : ''}`

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 overflow-hidden p-0 max-sm:bottom-4 max-sm:inset-x-4 max-sm:top-auto max-sm:max-h-[82dvh] max-sm:w-auto max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-2xl">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="flex-row items-center gap-3 border-b px-4 py-4 text-left sm:gap-4 sm:px-6 sm:py-5">
            <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl border bg-white sm:h-16 sm:w-16">
              {draft.image ? (
                <img src={draft.image} alt="" className="h-full w-full object-contain p-1.5" />
              ) : (
                <Package className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-lg">
                {draft.name.trim() || (existing !== undefined ? 'Editar equipo' : 'Nuevo equipo')}
              </DialogTitle>
              <DialogDescription className="mt-0.5 truncate">
                {[draft.model.trim(), draft.family.trim()].filter(Boolean).join(' · ') ||
                  'Completá los datos del equipo'}
              </DialogDescription>
            </div>
            <button
              type="button"
              aria-pressed={draft.is_new}
              aria-label="Marcar como nuevo"
              onClick={() => set({ is_new: !draft.is_new })}
              className="mr-6 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:px-3"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Nuevo</span>
            </button>
          </DialogHeader>

          <datalist id="price-sectors">
            {sectors.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <datalist id="price-pack-types">
            {packTypes.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <datalist id="price-families">
            {families.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto px-6 py-5">
            <section className="rounded-xl border bg-muted/40 p-4">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <EditorField label="Precio">
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
                      US$
                    </span>
                    <Input
                      inputMode="decimal"
                      value={priceText}
                      placeholder="Consultar"
                      aria-invalid={price === undefined}
                      onChange={(event) => setPriceText(event.target.value)}
                      className={`${field} h-11 pl-12 text-lg font-semibold md:text-lg tabular-nums aria-[invalid=true]:border-destructive`}
                    />
                  </div>
                </EditorField>
                <EditorField label="Precio por">
                  <select
                    value={draft.price_per}
                    onChange={(event) => {
                      const value = PRICE_PER_OPTIONS.find(([key]) => key === event.target.value)
                      set({ price_per: value?.[0] ?? '' })
                    }}
                    className={`${field} h-11 rounded-md border px-3 text-sm`}
                  >
                    {PRICE_PER_OPTIONS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </EditorField>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem]">
                <EditorField label="Embalaje" className="col-span-2 sm:col-span-1">
                  <Input
                    list="price-pack-types"
                    value={draft.pack_type}
                    maxLength={PRICE_LIST_LIMITS.packType}
                    placeholder="Sin embalaje"
                    onChange={(event) => set({ pack_type: event.target.value })}
                    className={field}
                  />
                </EditorField>
                <EditorField label="Unidades">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={PRICE_LIST_LIMITS.packQty}
                    step={1}
                    value={draft.pack_qty ?? ''}
                    required={draft.price_per === 'pack'}
                    onChange={(event) => {
                      const qty = Number.parseInt(event.target.value, 10)
                      set({ pack_qty: qty > 0 ? qty : null })
                    }}
                    className={`${field} tabular-nums`}
                  />
                </EditorField>
                <EditorField label="m²">
                  <Input
                    inputMode="decimal"
                    value={areaText}
                    aria-invalid={areaInvalid}
                    onChange={(event) => setAreaText(event.target.value)}
                    className={`${field} tabular-nums aria-[invalid=true]:border-destructive`}
                  />
                </EditorField>
              </div>
              <p
                className={`mt-2 text-xs ${price === undefined || areaInvalid ? 'text-destructive' : 'text-muted-foreground'}`}
              >
                {price === undefined ? (
                  'Escribí solo el número, por ejemplo 5000 o 1.250,50'
                ) : areaInvalid ? (
                  'Escribí los m² como número, por ejemplo 2 o 2,5'
                ) : (
                  <>
                    El cliente ve <b className="font-semibold text-foreground">{preview}</b>
                  </>
                )}
              </p>
            </section>

            <section className="grid gap-3 sm:grid-cols-2">
              <EditorField label="Nombre" className="sm:col-span-2">
                <Input
                  required
                  value={draft.name}
                  maxLength={PRICE_LIST_LIMITS.name}
                  onChange={(event) => set({ name: event.target.value })}
                  className={field}
                />
              </EditorField>
              <EditorField label="Modelo" className="sm:col-span-2">
                <Input
                  value={draft.model}
                  maxLength={PRICE_LIST_LIMITS.model}
                  onChange={(event) => set({ model: event.target.value })}
                  className={field}
                />
              </EditorField>
              <EditorField label="Sector">
                <Input
                  required
                  list="price-sectors"
                  value={draft.sector}
                  maxLength={PRICE_LIST_LIMITS.sector}
                  onChange={(event) => set({ sector: event.target.value })}
                  className={field}
                />
              </EditorField>
              <EditorField label="Familia">
                <Input
                  required
                  list="price-families"
                  value={draft.family}
                  maxLength={PRICE_LIST_LIMITS.family}
                  onChange={(event) => set({ family: event.target.value })}
                  className={field}
                />
              </EditorField>
              <div className="grid gap-1.5 text-xs font-medium text-muted-foreground sm:col-span-2">
                Foto
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10"
                    disabled={busy}
                    onClick={() => photoInput.current?.click()}
                  >
                    <ImagePlus className="mr-2 h-4 w-4" />
                    {isUploading ? 'Subiendo…' : draft.image ? 'Cambiar foto' : 'Subir foto'}
                  </Button>
                  {draft.image && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-10 text-muted-foreground"
                      disabled={busy}
                      onClick={() => set({ image: '' })}
                    >
                      Quitar
                    </Button>
                  )}
                  <input
                    ref={photoInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    tabIndex={-1}
                    aria-label="Elegir foto"
                    onChange={(event) => {
                      void uploadPhoto(event.target.files?.[0])
                      event.target.value = ''
                    }}
                  />
                </div>
              </div>
            </section>
          </div>

          {error && (
            <p role="alert" className="border-t px-6 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <DialogFooter className="flex-col gap-2 border-t bg-muted/40 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:space-x-0 sm:px-6">
            {existing !== undefined ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      void remove()
                    }}
                  >
                    Sí, eliminar
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmDelete(false)}
                  >
                    No
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground hover:text-destructive"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="mr-1.5 h-4 w-4" />
                  Eliminar
                </Button>
              )
            ) : null}
            <div className="flex gap-2 sm:ml-auto">
              <Button
                type="button"
                variant="outline"
                className="flex-1 sm:flex-none"
                disabled={busy}
                onClick={onClose}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="flex-1 sm:flex-none"
                disabled={busy || price === undefined || areaInvalid}
              >
                {admin.isSaving ? 'Guardando…' : 'Guardar'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditorField({
  label,
  className = '',
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <Label className={`grid gap-1.5 text-xs font-medium text-muted-foreground ${className}`}>
      {label}
      {children}
    </Label>
  )
}
