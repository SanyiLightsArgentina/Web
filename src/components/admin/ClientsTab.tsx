import type { SetStateAction } from 'react'
import { ArrowDown, ArrowUp, Building2, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Reveal } from '@/components/ui/reveal'
import { ClientLogo } from '@/components/ui/client-logo'
import { Switch } from '@/components/ui/switch'
import { useSaveSiteSection, useSiteSettings } from '@/hooks/use-site-settings'
import { useSiteDraft } from '@/hooks/use-site-draft'
import { SITE_SECTION_LIMITS } from '@/lib/site-settings'
import type { SiteClient, SiteSettings } from '@/lib/site-settings'

export function ClientsTab() {
  const { settings, isLoading, isError, refetch } = useSiteSettings()
  if (isLoading) {
    return <p role="status">Cargando clientes...</p>
  }
  if (isError) {
    return (
      <div role="alert">
        No se pudieron cargar los clientes. <Button onClick={() => refetch()}>Reintentar</Button>
      </div>
    )
  }
  return (
    <div className="space-y-6">
      <ClientsVisibility
        visible={settings.clients_visible}
        hasClients={settings.clients.length > 0}
      />
      <ClientsEditor initial={settings} />
    </div>
  )
}

function ClientsVisibility({ visible, hasClients }: { visible: boolean; hasClients: boolean }) {
  const save = useSaveSiteSection()
  const toggle = async (value: boolean) => {
    try {
      await save.mutateAsync({ key: 'clients_visible', value })
    } catch {
      // The save session already reported the failure.
    }
  }
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-4 p-4 sm:p-6">
        <div className="space-y-1">
          <Label htmlFor="clients-visible" className="text-base font-semibold">
            Mostrar en el inicio
          </Label>
          <p className="text-sm text-muted-foreground">
            {visible
              ? hasClients
                ? 'La sección de clientes se ve en el inicio.'
                : 'Se va a ver en el inicio cuando cargues al menos una empresa.'
              : 'La sección de clientes está oculta. Podés seguir cargando empresas.'}
          </p>
        </div>
        <Switch
          id="clients-visible"
          checked={visible}
          disabled={save.isPending}
          onCheckedChange={(value) => void toggle(value)}
        />
      </CardContent>
    </Card>
  )
}

function ClientsEditor({ initial }: { initial: SiteSettings }) {
  const { draft, setDraft, submit, busy, isSaving, isUploading, upload, moved } = useSiteDraft(
    initial,
    'clients',
  )
  const clients = draft.clients
  const setClients = (action: SetStateAction<Array<SiteClient>>) =>
    setDraft((previous) => ({
      ...previous,
      clients: typeof action === 'function' ? action(previous.clients) : action,
    }))
  const update = (id: string, updates: Partial<SiteClient>) =>
    setClients((items) => items.map((item) => (item.id === id ? { ...item, ...updates } : item)))
  const move = (index: number, direction: number) =>
    setClients((items) => moved(items, index, index + direction))

  const uploadLogo = async (id: string, file?: File) => {
    if (!file || busy) {
      return
    }
    const logo = await upload(
      file,
      { kind: 'client-logo', clientId: id },
      'No se pudo subir el logo',
    )
    if (logo) {
      update(id, { logo })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Empresas que trabajan con nosotros</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-6">
          <p className="text-sm text-muted-foreground">
            Agregá las empresas, sus logos y el enlace a sus sitios. El orden de esta lista se usa
            en el inicio cuando la sección está visible.
          </p>
          <fieldset disabled={busy} className="space-y-4">
            {clients.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-10 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Building2 className="h-6 w-6" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <p className="font-medium text-foreground">Todavía no agregaste clientes</p>
                  <p className="text-sm text-muted-foreground">
                    Agregá la primera empresa para que aparezca en el inicio.
                  </p>
                </div>
              </div>
            )}
            {clients.map((client, index) => (
              <Reveal key={client.id} delay={index * 40}>
                <div className="rounded-lg border p-4 sm:p-5 space-y-4 transition-colors hover:border-primary/30">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-semibold">Empresa {index + 1}</h3>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`Subir empresa ${index + 1}`}
                        disabled={index === 0 || busy}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`Bajar empresa ${index + 1}`}
                        disabled={index === clients.length - 1 || busy}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`Eliminar empresa ${index + 1}`}
                        onClick={() =>
                          setClients((items) => items.filter((item) => item.id !== client.id))
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <Label className="grid gap-2">
                    Nombre de la empresa
                    <Input
                      value={client.company}
                      maxLength={SITE_SECTION_LIMITS.maxCompanyLength}
                      required
                      placeholder="Nombre de la empresa"
                      onChange={(event) => update(client.id, { company: event.target.value })}
                    />
                  </Label>
                  <div className="grid gap-4 sm:grid-cols-[120px_1fr] sm:items-center">
                    <div className="h-28 rounded-lg border bg-white flex items-center justify-center p-3">
                      <ClientLogo company={client.company || 'la empresa'} src={client.logo} />
                    </div>
                    <div className="space-y-4">
                      <Label className="grid gap-2">
                        URL del logo
                        <Input
                          type="url"
                          value={client.logo}
                          placeholder="https://empresa.com/logo.png"
                          onChange={(event) => update(client.id, { logo: event.target.value })}
                        />
                      </Label>
                      <Label className="grid gap-2">
                        O subir logo (PNG, JPG, WebP)
                        <Input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(event) => {
                            void uploadLogo(client.id, event.target.files?.[0])
                            event.target.value = ''
                          }}
                        />
                      </Label>
                    </div>
                  </div>
                  <Label className="grid gap-2">
                    Link de la empresa (opcional)
                    <Input
                      type="url"
                      value={client.link}
                      placeholder="https://empresa.com"
                      onChange={(event) => update(client.id, { link: event.target.value })}
                    />
                  </Label>
                </div>
              </Reveal>
            ))}
            <Button
              type="button"
              variant="outline"
              disabled={clients.length >= SITE_SECTION_LIMITS.maxClients}
              onClick={() =>
                setClients((items) => [
                  ...items,
                  { id: crypto.randomUUID(), company: '', logo: '', link: '' },
                ])
              }
            >
              <Plus className="mr-2 h-4 w-4" />
              Agregar empresa
            </Button>
          </fieldset>
          <Button type="submit" disabled={busy}>
            {isUploading ? 'Subiendo logo...' : isSaving ? 'Guardando...' : 'Guardar clientes'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
