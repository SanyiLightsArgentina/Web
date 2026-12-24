import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { inMemoryMediaPublication, testBackend } from '@/test/backend'
import { createMediaPublication } from '@/lib/media-publication'
import type { Backend } from '@/lib/backend'
import type { PriceListLink, PriceListItem } from '@sanyi/core/price-list'
import { PriceListTab } from './PriceListTab'

const link = (id: string, revoked_at: string | null): PriceListLink => ({
  id,
  token: `t-${id}`,
  label: `Cliente ${id}`,
  created_at: '2026-12-01T12:00:00Z',
  revoked_at,
  invalidated: false,
  expires_at: null,
  seller: null,
})

const equipment = (fields: Partial<PriceListItem> = {}): PriceListItem => ({
  id: 1,
  sector: 'Iluminación',
  family: 'Beam',
  name: 'Equipo',
  model: 'M-1',
  price: 100,
  price_per: '',
  pack_type: '',
  pack_qty: null,
  pack_area: null,
  is_new: false,
  image: '',
  ...fields,
})

function renderTab(backend: Backend) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <AdminWriteProvider>
          <PriceListTab />
        </AdminWriteProvider>
      </QueryClientProvider>
    </BackendProvider>,
  )
}

describe('Publishing a new Price list', () => {
  it('warns that publishing invalidates active Price-list links and marks them revoked afterward', async () => {
    let links = [link('a', null), link('b', null), link('c', '2026-12-02T12:00:00Z')]
    const replaceAll = vi.fn(async () => {
      links = links.map((entry) => ({ ...entry, revoked_at: entry.revoked_at ?? 'now' }))
      return 1
    })
    const backend = testBackend({
      priceList: {
        loadItems: async () => [],
        loadSettings: async () => ({ updated_on: '2026-12-01', sectors: [] }),
        loadLinks: async () => links,
        loadItemImages: async () => [],
        replaceAll,
      },
      metrics: { loadLinks: async () => [] },
      media: inMemoryMediaPublication(),
    })
    renderTab(backend)

    expect(await screen.findByText('Cliente a')).toBeTruthy()
    const csv = new File(['sector,familia,nombre,precio\nLuces,Beam,A,100'], 'lista.csv')
    fireEvent.change(screen.getByLabelText('Elegir planilla'), { target: { files: [csv] } })

    expect(await screen.findByText(/Al publicar se dan de baja los 2 links activos/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Publicar lista' }))

    await waitFor(() => expect(replaceAll).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryAllByText(/Desactivado/).length).toBe(3))
  })
})

describe('Editing a Price list item', () => {
  it('removes the replaced item photo from storage after saving a new one', async () => {
    const origin = 'https://cdn.test'
    const oldImage = origin + '/media/product-images/price-list/old.webp'
    let newImage = ''
    const removed: Array<string> = []
    const saved = equipment({ name: 'Beam', image: oldImage })
    const saveItem = vi.fn(async () => {})
    const media = createMediaPublication(
      {
        async upload(bucket, path) {
          newImage = `${origin}/media/${bucket}/${path}`
          return newImage
        },
        async remove(bucket, path) {
          removed.push(`${origin}/media/${bucket}/${path}`)
        },
      },
      origin,
      async () => [newImage],
      async () => new Blob(['webp'], { type: 'image/webp' }),
    )
    const backend = testBackend({
      priceList: {
        loadItems: async () => [saved],
        loadSettings: async () => ({ updated_on: '2026-12-01', sectors: [] }),
        loadLinks: async () => [],
        saveItem,
      },
      metrics: { loadLinks: async () => [] },
      media,
    })
    renderTab(backend)

    fireEvent.click(await screen.findByLabelText('Editar Beam'))
    const photo = new File(['img'], 'photo.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Elegir foto'), { target: { files: [photo] } })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Guardar' }).hasAttribute('disabled')).toBe(false)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(screen.queryByLabelText('Elegir foto')).toBeNull())
    expect(newImage).toContain('/media/product-images/price-list/')
    expect(saveItem).toHaveBeenCalledWith({ ...saved, image: newImage })
    expect(removed).toEqual([oldImage])
  })
})
