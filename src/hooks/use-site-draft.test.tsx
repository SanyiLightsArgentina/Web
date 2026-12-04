import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { createMediaPublication } from '@/lib/media-publication'
import { defaultSettings } from '@/lib/site-settings'
import type { SiteSectionUpdate, SiteSettings } from '@/lib/site-settings'
import { backendWrapper } from '@/test/backend'
import { useSiteDraft } from './use-site-draft'

const save = vi.fn(async (update: SiteSectionUpdate) => update)
const event: any = { preventDefault: () => {} }

const origin = 'https://project.supabase.co'
const url = (bucket: string, path: string) => `${origin}/storage/v1/object/public/${bucket}/${path}`

function storage() {
  const store = {
    upload: vi.fn(async (bucket: string, path: string) => url(bucket, path)),
    remove: vi.fn(async (_bucket: string, _path: string) => {}),
  }
  const references = vi.fn(async (): Promise<Array<string>> => [])
  return { store, references, publication: createMediaPublication(store, origin, references) }
}
const logo = (name: string) => new File(['png'], name, { type: 'image/png' })
const withClients = (logos: Array<string>): SiteSettings => ({
  ...defaultSettings,
  clients: logos.map((logo, index) => ({ id: String(index), company: 'Co', logo, link: '' })),
})

function wrapperWith(publication: ReturnType<typeof createMediaPublication>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Inner = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <AdminWriteProvider>{children}</AdminWriteProvider>
    </QueryClientProvider>
  )
  return backendWrapper({ media: publication, siteSections: { save } }, Inner)
}

beforeEach(() => {
  save.mockReset()
  save.mockImplementation(async (update: SiteSectionUpdate) => update)
})

describe('site draft', () => {
  it('saves just the chosen section and adopts the normalized result', async () => {
    const saved: SiteSectionUpdate = {
      key: 'clients',
      value: [{ id: '1', company: 'Company', logo: '', link: '' }],
    }
    save.mockResolvedValueOnce(saved)
    const { result } = renderHook(() => useSiteDraft(defaultSettings, 'clients'), {
      wrapper: wrapperWith(storage().publication),
    })
    act(() =>
      result.current.setDraft((d) => ({
        ...d,
        clients: [{ id: '1', company: ' Company ', logo: '', link: '' }],
      })),
    )
    await act(async () => {
      await result.current.submit(event)
    })
    expect(save).toHaveBeenCalledWith({
      key: 'clients',
      value: [{ id: '1', company: ' Company ', logo: '', link: '' }],
    })
    expect(result.current.draft.clients[0].company).toBe('Company')
    expect(defaultSettings.clients).toEqual([])
  })

  it('preserves the draft on save failure', async () => {
    const { result } = renderHook(() => useSiteDraft(defaultSettings, 'contact'), {
      wrapper: wrapperWith(storage().publication),
    })
    act(() =>
      result.current.setDraft((d) => ({ ...d, contact: { ...d.contact, phone: '123456789' } })),
    )
    save.mockRejectedValueOnce(new Error('offline'))
    await act(async () => {
      await result.current.submit(event)
    })
    expect(result.current.draft.contact.phone).toBe('123456789')
  })

  it('does not save during upload and reorders without mutating the original', async () => {
    const { store, publication } = storage()
    let finishUpload!: () => void
    store.upload.mockImplementationOnce(async (bucket, path) => {
      await new Promise<void>((resolve) => {
        finishUpload = resolve
      })
      return url(bucket, path)
    })
    const { result } = renderHook(() => useSiteDraft(defaultSettings, 'clients'), {
      wrapper: wrapperWith(publication),
    })
    let uploading!: Promise<string | undefined>
    act(() => {
      uploading = result.current.upload(logo('a.png'), { kind: 'client-logo', clientId: '1' })
    })
    expect(result.current.isUploading).toBe(true)
    await act(async () => {
      await result.current.submit(event)
    })
    expect(save).not.toHaveBeenCalled()
    await act(async () => {
      finishUpload()
      await uploading
    })
    expect(result.current.isUploading).toBe(false)

    const items = ['a', 'b', 'c']
    expect(result.current.moved(items, 0, 2)).toEqual(['b', 'c', 'a'])
    expect(items).toEqual(['a', 'b', 'c'])
    expect(result.current.moved(items, 0, -1)).toEqual(items)
  })

  it('retires a replaced client logo and an upload the save did not use', async () => {
    const old = url('product-images', 'clients/0/old.png')
    const { store, publication } = storage()
    const { result } = renderHook(() => useSiteDraft(withClients([old]), 'clients'), {
      wrapper: wrapperWith(publication),
    })
    let kept = ''
    await act(async () => {
      await result.current.upload(logo('unused.png'), { kind: 'client-logo', clientId: '0' })
      kept =
        (await result.current.upload(logo('kept.png'), { kind: 'client-logo', clientId: '0' })) ??
        ''
    })
    act(() =>
      result.current.setDraft((d) => ({ ...d, clients: [{ ...d.clients[0], logo: kept }] })),
    )
    await act(async () => {
      await result.current.submit(event)
    })

    const removed = store.remove.mock.calls.map(([, path]) => path)
    expect(removed).toHaveLength(2)
    expect(removed).toEqual(
      expect.arrayContaining([
        'clients/0/old.png',
        expect.stringMatching(/^clients\/0\/(?!old\.png$).+\.png$/),
      ]),
    )
    expect(store.remove).not.toHaveBeenCalledWith(
      'product-images',
      new URL(kept).pathname.split('/product-images/')[1],
    )
  })

  it('keeps a removed hero video another section still references, and never removes hand-placed media', async () => {
    const shared = url('product-videos', 'site/hero/shared.mp4')
    const manual = url('product-videos', 'manual/intro.mp4')
    const initial: SiteSettings = {
      ...defaultSettings,
      hero: [
        { ...defaultSettings.hero[0], src: shared },
        { ...defaultSettings.hero[0], src: manual },
      ],
    }
    const { store, references, publication } = storage()
    references.mockResolvedValue([shared])
    const { result } = renderHook(() => useSiteDraft(initial, 'hero'), {
      wrapper: wrapperWith(publication),
    })
    act(() => result.current.setDraft((d) => ({ ...d, hero: [defaultSettings.hero[0]] })))
    await act(async () => {
      await result.current.submit(event)
    })
    expect(references).toHaveBeenCalledOnce()
    expect(store.remove).not.toHaveBeenCalled()
  })

  it('releases unsaved uploads when the editor closes', async () => {
    const { store, publication } = storage()
    const { result, unmount } = renderHook(() => useSiteDraft(defaultSettings, 'videos'), {
      wrapper: wrapperWith(publication),
    })
    await act(async () => {
      await result.current.upload(new File(['v'], 'clip.mp4', { type: 'video/mp4' }), {
        kind: 'site-video',
        section: 'videos',
      })
    })
    unmount()
    await waitFor(() => {
      expect(store.remove).toHaveBeenCalledTimes(1)
      expect(store.remove).toHaveBeenCalledWith(
        'product-videos',
        expect.stringMatching(/^site\/videos\/.+\.mp4$/),
      )
    })
    expect(save).not.toHaveBeenCalled()
  })
})
