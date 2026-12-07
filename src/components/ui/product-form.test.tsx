import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { BackendProvider } from '@/hooks/use-backend'
import { ProductAdminProvider, useProductAdmin } from '@/hooks/use-product-admin'
import { CatalogWriteError } from '@/lib/catalog-writes'
import { createMediaPublication } from '@/lib/media-publication'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { ProductForm } from './product-form'

const savedProduct = { id: 1, model: 'Lamp', description: 'Light', category_id: 1, new: false }
const store = { upload: vi.fn(), remove: vi.fn(async () => {}) }
const insertProduct = vi.fn(async (_draft: unknown) => savedProduct)

beforeEach(() => {
  store.upload.mockReset()
  store.remove.mockReset().mockResolvedValue(undefined)
  insertProduct.mockReset().mockResolvedValue(savedProduct)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const origin = new URL(import.meta.env.VITE_PUBLIC_SUPABASE_URL).origin
  store.upload.mockImplementation(
    async (bucket: string, path: string) => `${origin}/storage/v1/object/public/${bucket}/${path}`,
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Editor() {
  const admin = useProductAdmin()
  return admin.isAddingProduct ? (
    <ProductForm
      categories={admin.categories}
      onSubmit={admin.onSaveProduct}
      onCancel={admin.onCancelForm}
      loading={admin.isSaving}
    />
  ) : (
    <button type="button" onClick={admin.onAddProduct}>
      Agregar
    </button>
  )
}

async function submitProductWithFile() {
  const origin = new URL(import.meta.env.VITE_PUBLIC_SUPABASE_URL).origin
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({
    catalog: {
      loadProducts: async () => [],
      loadCategories: async () => [{ id: 1, name: 'Lights' }],
      loadSiteSettings: async () => defaultSettings,
    },
    writes: { insertProduct },
    media: createMediaPublication(store, origin, async () => []),
  })
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <AdminWriteProvider>
          <ProductAdminProvider>
            <Editor />
          </ProductAdminProvider>
        </AdminWriteProvider>
      </QueryClientProvider>
    </BackendProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveTextContent('Lights'))
  fireEvent.change(screen.getByLabelText('Modelo *'), { target: { value: 'Lamp' } })
  fireEvent.change(screen.getByLabelText('Descripción *'), { target: { value: 'Light' } })
  fireEvent.change(screen.getByLabelText('Subir contenidos'), {
    target: { files: [new File(['pdf'], 'manual.pdf')] },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Crear Producto' }))
  await waitFor(() => expect(insertProduct).toHaveBeenCalledOnce())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Crear Producto' })).toBeEnabled())
}

it('reuses already-uploaded Product media when retrying a failed Product save', async () => {
  insertProduct
    .mockRejectedValueOnce(new CatalogWriteError('offline'))
    .mockResolvedValueOnce(savedProduct)
  await submitProductWithFile()

  fireEvent.click(screen.getByRole('button', { name: 'Crear Producto' }))
  await screen.findByRole('button', { name: 'Agregar' })
  expect(insertProduct).toHaveBeenCalledTimes(2)
  expect(store.upload).toHaveBeenCalledOnce()
  expect(insertProduct.mock.calls[1][0]).toEqual(insertProduct.mock.calls[0][0])
  expect(store.remove).not.toHaveBeenCalled()
})

it('deletes draft Product media uploads when the editor cancels after a failed save', async () => {
  insertProduct.mockRejectedValueOnce(new CatalogWriteError('offline'))
  await submitProductWithFile()

  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await screen.findByRole('button', { name: 'Agregar' })
  await waitFor(() => {
    expect(store.remove).toHaveBeenCalledTimes(1)
    expect(store.remove).toHaveBeenCalledWith(
      'product-content',
      expect.stringMatching(/manual\.pdf$/),
    )
  })
})
