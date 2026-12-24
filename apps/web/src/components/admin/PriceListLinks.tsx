import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Copy, ExternalLink, Plus, Trash2 } from 'lucide-react'
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { usePriceListLinkActions, usePriceListLinks } from '@/hooks/use-price-list'
import { useLinkMetrics } from '@/hooks/use-track'
import { useToast } from '@/hooks/use-toast'
import type { PanelRole } from '@sanyi/core/auth'
import { DEFAULT_LINK_DAYS, LINK_DURATIONS, PRICE_LIST_LIMITS } from '@sanyi/core/price-list'
import type { PriceListLink } from '@sanyi/core/price-list'
import type { LinkMetrics } from '@sanyi/core/metrics'
import { whatsappUrl } from '@/lib/contact'
import { describeExpiry, linkStatus, priceListUrl, shareMessage } from '@/lib/price-list'
import type { LinkStatus } from '@/lib/price-list'

const urlOf = (token: string) => priceListUrl(window.location.origin, token)

function visitsOf(seen: LinkMetrics | undefined) {
  if (!seen) {
    return 'Sin visitas'
  }
  return `${seen.opens} ${seen.opens === 1 ? 'visita' : 'visitas'} · ${seen.product_views} a la web`
}

function statusLine(
  link: PriceListLink,
  status: LinkStatus,
  visits: string,
  seller: string | null,
) {
  const parts =
    status === 'revoked'
      ? [link.invalidated ? 'Lista reemplazada' : 'Desactivado']
      : status === 'expired'
        ? [describeExpiry(link.expires_at) ?? 'Vencido']
        : [describeExpiry(link.expires_at) ?? 'Sin vencimiento', visits]
  if (seller) {
    parts.unshift(seller)
  }
  return parts.join(' · ')
}

function CreateLinkForm({
  role,
  actions,
  copy,
}: {
  role: PanelRole
  actions: Pick<ReturnType<typeof usePriceListLinkActions>, 'createLink' | 'isSaving'>
  copy: (token: string) => Promise<void>
}) {
  const [label, setLabel] = useState('')
  const [days, setDays] = useState<number | null>(DEFAULT_LINK_DAYS)
  const durations: Array<number | null> =
    role === 'admin' ? [...LINK_DURATIONS, null] : [...LINK_DURATIONS]

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (!label.trim()) {
      return
    }
    const result = await actions.createLink(label, days)
    if (!result.ok) {
      return
    }
    setLabel('')
    await copy(result.value.token)
  }

  return (
    <form onSubmit={create} className="space-y-2">
      <div className="flex gap-2">
        <Label htmlFor="link-label" className="sr-only">
          Nombre del cliente
        </Label>
        <Input
          id="link-label"
          value={label}
          maxLength={PRICE_LIST_LIMITS.linkLabel}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Nombre del cliente"
        />
        <Button type="submit" disabled={!label.trim() || actions.isSaving} className="shrink-0">
          <Plus className="mr-1.5 h-4 w-4" />
          Crear
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span id="link-duration">Vence en</span>
        <div
          className="inline-flex rounded-lg border bg-background p-0.5"
          role="group"
          aria-labelledby="link-duration"
        >
          {durations.map((option) => (
            <button
              key={option ?? 'never'}
              type="button"
              aria-pressed={option === days}
              onClick={() => setDays(option)}
              className="rounded-md px-2.5 py-1 font-medium transition-colors hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {option === null ? 'Nunca' : `${option} días`}
            </button>
          ))}
        </div>
      </div>
    </form>
  )
}

/**
 * Create, share and switch off price-list links. Admins see every link, can make one that
 * never expires and can delete old ones; sellers only see and manage the links they made.
 */
export function PriceListLinks({ role }: { role: PanelRole }) {
  const { toast } = useToast()
  const links = usePriceListLinks()
  const actions = usePriceListLinkActions()
  const metrics = useLinkMetrics(30)
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null)
  const { data: linkData } = links
  const { data: metricsData } = metrics
  const rows = useMemo(() => {
    const usage = new Map((metricsData ?? []).map((link) => [link.link_id, link]))
    return (linkData ?? []).map((link) => ({
      link,
      visits: visitsOf(usage.get(link.id)),
      seller: role === 'admin' && link.seller ? `De ${link.seller}` : null,
      shareUrl:
        link.revoked_at || link.invalidated
          ? undefined
          : whatsappUrl('', shareMessage(urlOf(link.token))),
    }))
  }, [linkData, metricsData, role])

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(urlOf(token))
      toast({ title: 'Link copiado' })
    } catch {
      toast({ title: 'Copiá el link', description: urlOf(token) })
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Links para clientes</CardTitle>
        <p className="text-xs text-muted-foreground">
          El nombre es solo para vos: el link no lo muestra.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <CreateLinkForm role={role} actions={actions} copy={copy} />
        {links.isError && (
          <p role="alert" className="text-sm text-destructive">
            No se pudieron cargar los links.
          </p>
        )}
        {links.isSuccess && !rows.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Creá un link por cliente y mandáselo por WhatsApp.
          </p>
        )}
        {rows.length > 0 && (
          <ul className="-mx-2 space-y-1">
            {rows.map(({ link, visits, seller, shareUrl }) => {
              // Expiry depends on the clock, even when query data has not changed.
              const status = linkStatus(link)
              const active = status === 'active'
              return (
                <li
                  key={link.id}
                  className="group flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-muted/50"
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary ${active ? '' : 'opacity-50'}`}
                    aria-hidden="true"
                  >
                    {link.label.trim().charAt(0).toUpperCase()}
                  </span>
                  <div className={`min-w-0 flex-1 ${active ? '' : 'opacity-60'}`}>
                    <p className="truncate text-sm font-medium">{link.label}</p>
                    <p className="text-xs leading-snug text-muted-foreground">
                      {statusLine(link, status, visits, seller)}
                    </p>
                  </div>
                  {active && (
                    <div className="flex">
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8" asChild>
                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Enviar a ${link.label} por WhatsApp`}
                          title="Enviar por WhatsApp"
                        >
                          <WhatsAppIcon className="h-4 w-4 text-[#25D366]" />
                        </a>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={`Copiar link de ${link.label}`}
                        title="Copiar link"
                        onClick={() => {
                          void copy(link.token)
                        }}
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8" asChild>
                        <a
                          href={priceListUrl('', link.token)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Ver la lista de ${link.label}`}
                          title="Ver"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Button>
                    </div>
                  )}
                  {!active && role === 'admin' && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      disabled={actions.isSaving}
                      aria-label={`Borrar link de ${link.label}`}
                      title="Borrar"
                      onClick={() => setRemoving({ id: link.id, label: link.label })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                  {status !== 'expired' && !link.invalidated && (
                    <Switch
                      checked={active}
                      disabled={actions.isSaving}
                      aria-label={`Link de ${link.label} activo`}
                      className="scale-90 data-[state=unchecked]:bg-muted-foreground/30"
                      onCheckedChange={(checked) => {
                        void actions.setLinkRevoked(link.id, !checked)
                      }}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {role === 'admin' && (
          <AlertDialog
            open={removing !== null}
            onOpenChange={(open) => {
              if (!open) {
                setRemoving(null)
              }
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Borrar el link de {removing?.label}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Deja de aparecer acá y en Métricas por cliente. Las visitas siguen contando en el
                  total de la web.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => {
                    if (removing) {
                      void actions.deleteLink(removing.id)
                    }
                  }}
                >
                  Borrar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardContent>
    </Card>
  )
}
