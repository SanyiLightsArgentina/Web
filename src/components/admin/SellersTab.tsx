import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Copy, KeyRound, UserPlus } from 'lucide-react'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { usePriceListLinks } from '@/hooks/use-price-list'
import { useSellerAccounts } from '@/hooks/use-sellers'
import { useToast } from '@/hooks/use-toast'
import { PANEL_USERNAME } from '@sanyi/core/auth'
import type { SellerAccount } from '@sanyi/core/sellers'
import { linkStatus } from '@/lib/price-list'
import { SELLER_PATH, SITE_ORIGIN } from '@/lib/auth'

const lastSeenFormat = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' })
const maxTimeout = 2 ** 31 - 1

function useActiveLinksBySeller(links: ReturnType<typeof usePriceListLinks>) {
  const { data, dataUpdatedAt } = links
  const [expiryCheckedAt, setExpiryCheckedAt] = useState(Date.now)
  const now = Math.max(dataUpdatedAt, expiryCheckedAt)
  const { counts, nextExpiry } = useMemo(() => {
    const counts = new Map<string, number>()
    let nextExpiry = Infinity
    for (const link of data ?? []) {
      if (link.seller === null || linkStatus(link, now) !== 'active') {
        continue
      }
      counts.set(link.seller, (counts.get(link.seller) ?? 0) + 1)
      if (link.expires_at) {
        const expiry = Date.parse(link.expires_at)
        if (expiry < nextExpiry) {
          nextExpiry = expiry
        }
      }
    }
    return { counts, nextExpiry }
  }, [data, now])

  useEffect(() => {
    if (nextExpiry === Infinity) {
      return
    }
    const timer = setTimeout(
      () => setExpiryCheckedAt(Date.now()),
      Math.min(maxTimeout, Math.max(0, nextExpiry - Date.now())),
    )
    return () => clearTimeout(timer)
  }, [nextExpiry, now])

  return counts
}

function lastSeen(seller: SellerAccount) {
  if (!seller.last_sign_in_at) {
    return 'Todavía no entró'
  }
  const date = new Date(seller.last_sign_in_at)
  return `Último ingreso ${Number.isNaN(date.getTime()) ? date.toLocaleDateString('es-AR') : lastSeenFormat.format(date)}`
}

/**
 * What to send the seller: where to sign in, with which user and password. The link always
 * points at the public site: an account made from a local copy of the panel would otherwise
 * send the seller to localhost.
 */
export function accessMessage(username: string, password: string) {
  return `Tu acceso a Sanyi Lights para mandar la lista de precios:\n${SITE_ORIGIN}${SELLER_PATH}\nUsuario: ${username}\nContraseña: ${password}`
}

/**
 * Admins create seller accounts, give them a new password, or switch them off. Passwords are
 * shown once, right after they are made, and never stored in the panel.
 */
export function SellersTab() {
  const { toast } = useToast()
  const accounts = useSellerAccounts()
  const links = usePriceListLinks()
  const [access, setAccess] = useState<{ username: string; password: string } | null>(null)
  const [resetting, setResetting] = useState<string | null>(null)
  const rows = accounts.sellers.data ?? []
  const activeLinksBySeller = useActiveLinksBySeller(links)

  const create = async (username: string) => {
    const result = await accounts.create(username)
    if (result.ok) {
      setAccess({ username: result.value.seller.username, password: result.value.password })
    }
    return result.ok
  }
  const reset = async (name: string) => {
    const result = await accounts.resetPassword(name)
    if (result.ok) {
      setAccess({ username: name, password: result.value })
    }
  }
  const copyAccess = async () => {
    if (!access) {
      return
    }
    const text = accessMessage(access.username, access.password)
    try {
      await navigator.clipboard.writeText(text)
      toast({ title: 'Datos de acceso copiados' })
    } catch {
      toast({ title: 'Copiá los datos a mano', description: text })
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Cuentas de vendedor</CardTitle>
          <p className="text-xs text-muted-foreground">
            Cada vendedor entra en {SELLER_PATH} con su usuario y solo ve sus links de la lista de
            precios y lo que miraron sus clientes.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {accounts.sellers.isLoading && (
            <p role="status" className="py-6 text-center text-sm text-muted-foreground">
              Cargando vendedores…
            </p>
          )}
          {accounts.sellers.isError && (
            <div role="alert" className="flex items-center justify-between gap-3 text-sm">
              <span className="text-destructive">
                {accounts.sellers.error instanceof Error
                  ? accounts.sellers.error.message
                  : 'No se pudieron cargar los vendedores.'}
              </span>
              <Button size="sm" variant="outline" onClick={() => accounts.sellers.refetch()}>
                Reintentar
              </Button>
            </div>
          )}
          {accounts.sellers.isSuccess && !rows.length && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Todavía no hay vendedores. Creá la primera cuenta a la derecha.
            </p>
          )}
          {rows.length > 0 && (
            <ul className="-mx-2 space-y-1">
              {rows.map((seller) => {
                const count = activeLinksBySeller.get(seller.username) ?? 0
                return (
                  <li
                    key={seller.id}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/50"
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary ${seller.disabled ? 'opacity-50' : ''}`}
                      aria-hidden="true"
                    >
                      {seller.username.charAt(0).toUpperCase()}
                    </span>
                    <div className={`min-w-0 flex-1 ${seller.disabled ? 'opacity-60' : ''}`}>
                      <p className="truncate text-sm font-medium">{seller.username}</p>
                      <p className="text-xs leading-snug text-muted-foreground">
                        {seller.disabled
                          ? 'Desactivado'
                          : `${lastSeen(seller)} · ${count} ${count === 1 ? 'link activo' : 'links activos'}`}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 shrink-0 text-muted-foreground"
                      disabled={accounts.isSaving || seller.disabled}
                      onClick={() => setResetting(seller.username)}
                    >
                      <KeyRound className="h-4 w-4 sm:mr-1.5" />
                      <span className="hidden sm:inline">Nueva contraseña</span>
                    </Button>
                    <Switch
                      checked={!seller.disabled}
                      disabled={accounts.isSaving}
                      aria-label={`Cuenta de ${seller.username} activa`}
                      className="scale-90 data-[state=unchecked]:bg-muted-foreground/30"
                      onCheckedChange={(checked) => {
                        void accounts.setDisabled(seller.username, !checked)
                      }}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <CreateSellerForm isSaving={accounts.isSaving} create={create} />

      <AlertDialog
        open={resetting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setResetting(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Nueva contraseña para {resetting}?</AlertDialogTitle>
            <AlertDialogDescription>
              La contraseña actual deja de funcionar. Sus links siguen activos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (resetting) {
                  void reset(resetting)
                }
              }}
            >
              Crear contraseña
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={access !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAccess(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Datos de acceso de {access?.username}</DialogTitle>
            <DialogDescription>
              Mandáselos ahora: la contraseña no se vuelve a mostrar.
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg bg-muted/60 p-4 text-sm">
            <dt className="text-muted-foreground">Usuario</dt>
            <dd className="font-medium">{access?.username}</dd>
            <dt className="text-muted-foreground">Contraseña</dt>
            <dd className="break-all font-mono font-medium">{access?.password}</dd>
          </dl>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                void copyAccess()
              }}
            >
              <Copy className="mr-1.5 h-4 w-4" />
              Copiar datos de acceso
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CreateSellerForm({
  isSaving,
  create,
}: {
  isSaving: boolean
  create: (username: string) => Promise<boolean>
}) {
  const [username, setUsername] = useState('')
  const normalized = username.trim().toLowerCase()
  const valid = PANEL_USERNAME.test(normalized)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (valid && (await create(normalized))) {
      setUsername('')
    }
  }

  return (
    <Card className="xl:sticky xl:top-6">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Nuevo vendedor</CardTitle>
        <p className="text-xs text-muted-foreground">
          La contraseña se genera sola y se muestra una única vez.
        </p>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-2">
          <Label htmlFor="seller-username">Usuario</Label>
          <div className="flex gap-2">
            <Input
              id="seller-username"
              value={username}
              maxLength={40}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="juan"
            />
            <Button type="submit" disabled={!valid || isSaving} className="shrink-0">
              <UserPlus className="mr-1.5 h-4 w-4" />
              Crear
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Minúsculas, números, guion o guion bajo. Por ejemplo: juan, ana_perez.
          </p>
        </form>
      </CardContent>
    </Card>
  )
}
