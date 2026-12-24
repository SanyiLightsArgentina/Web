import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { BackendProvider } from '@/hooks/use-backend'
import type { Category } from '@sanyi/core/catalog'
import { defaultSettings } from '@sanyi/core/site-settings'
import type { SiteSectionUpdate, SiteSettings } from '@sanyi/core/site-settings'
import { testBackend } from '@/test/backend'
import { CategoryManager } from './category-manager'

const initialCategories: Array<Category> = [
  { id: 1, name: 'Lights' },
  { id: 2, name: 'Effects' },
]

function renderManager(
  options: {
    loadCategories?: () => Promise<Array<Category>>
    loadSiteSettings?: () => Promise<SiteSettings>
  } = {},
) {
  const writes = {
    insertCategory: vi.fn(async (name: string) => ({ id: 99, name })),
    updateCategory: vi.fn(async (id: number, name: string) => ({ id, name })),
    deleteCategory: vi.fn(async () => {}),
  }
  const saveSection = vi.fn(async (update: SiteSectionUpdate) => update)
  const loadCategories = options.loadCategories ?? vi.fn(async () => initialCategories)
  const loadSiteSettings = options.loadSiteSettings ?? vi.fn(async () => defaultSettings)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({
    catalog: {
      loadProducts: async () => [],
      loadCategories,
      loadSiteSettings,
    },
    writes,
    siteSections: { save: saveSection },
  })
  const view = render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <AdminWriteProvider>
          <CategoryManager />
        </AdminWriteProvider>
      </QueryClientProvider>
    </BackendProvider>,
  )
  return { view, writes, saveSection, loadCategories, queryClient }
}

describe('Managing Categories', () => {
  it('saves a renamed Category only when confirmed, ignoring blur or cancel', async () => {
    const user = userEvent.setup()
    const { writes } = renderManager()
    await user.click(await screen.findByRole('button', { name: 'Editar Lights' }))
    const input = screen.getByRole('textbox', { name: 'Nombre de la categoría' })
    await user.clear(input)
    await user.type(input, ' Wash ')
    await user.click(screen.getByRole('button', { name: 'Cancelar edición' }))
    expect(writes.updateCategory).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Editar Lights' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Wash ' } })
    await user.click(screen.getByRole('button', { name: 'Guardar categoría' }))
    expect(writes.updateCategory).toHaveBeenCalledTimes(1)
    expect(writes.updateCategory).toHaveBeenCalledWith(1, 'Wash')
  })

  it('keeps an edited Category name open so the admin can retry with Enter after a save error', async () => {
    const { writes } = renderManager()
    writes.updateCategory.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Lights' }))
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Wash' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(input).toBeEnabled())
    expect(input).toHaveValue('Wash')
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
    expect(writes.updateCategory).toHaveBeenCalledTimes(2)
  })

  it('keeps the Category deletion dialog open while saving or after an error, closing only on success', async () => {
    let reject!: (error: Error) => void
    const { writes } = renderManager()
    writes.deleteCategory.mockImplementationOnce(
      () =>
        new Promise((_resolve, rejectPromise) => {
          reject = rejectPromise
        }),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Lights' }))
    const dialog = screen.getByRole('alertdialog')
    const confirmButton = within(dialog).getByRole('button', { name: 'Eliminar Categoría' })
    const cancelButton = within(dialog).getByRole('button', { name: 'Cancelar' })
    fireEvent.click(confirmButton)
    expect(dialog).toBeInTheDocument()
    expect(cancelButton).toBeDisabled()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).toBeInTheDocument()
    expect(writes.deleteCategory).toHaveBeenCalledTimes(1)
    await act(async () => {
      reject(new Error('offline'))
    })
    expect(confirmButton).toBeEnabled()
    await act(async () => {
      fireEvent.click(confirmButton)
    })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(writes.deleteCategory).toHaveBeenCalledTimes(2)
  })

  it('avoids showing the empty Category state while loading or after a load error', async () => {
    let rejectFirst!: (error: Error) => void
    const loadCategories = vi
      .fn<() => Promise<Array<Category>>>()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject
          }),
      )
      .mockResolvedValueOnce([])
    renderManager({ loadCategories })
    expect(screen.getByRole('status')).toHaveTextContent('Cargando categorías')
    expect(screen.queryByText('No hay categorías definidas')).not.toBeInTheDocument()
    await act(async () => {
      rejectFirst(new Error('offline'))
    })
    const retry = await screen.findByRole('button', { name: 'Reintentar' })
    expect(screen.queryByText('No hay categorías definidas')).not.toBeInTheDocument()
    fireEvent.click(retry)
    await screen.findByText('No hay categorías definidas')
    expect(loadCategories).toHaveBeenCalledTimes(2)
  })
})

it('blocks reordering Categories until the saved order has loaded', async () => {
  const user = userEvent.setup()
  const [lights, effects] = initialCategories
  const spots = { id: 3, name: 'Spots' }
  let resolveSettings!: (settings: SiteSettings) => void
  const { saveSection } = renderManager({
    loadCategories: async () => [effects, lights, spots],
    loadSiteSettings: () =>
      new Promise<SiteSettings>((resolve) => {
        resolveSettings = resolve
      }),
  })

  const move = await screen.findByRole('button', { name: 'Subir Lights' })
  expect(move).toBeDisabled()
  await user.click(move)
  expect(saveSection).not.toHaveBeenCalled()

  await act(async () => {
    resolveSettings({ ...defaultSettings, category_order: [3, 2, 1] })
  })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Subir Lights' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Subir Lights' }))
  expect(saveSection).toHaveBeenCalledTimes(1)
  expect(saveSection).toHaveBeenCalledWith({ key: 'category_order', value: [3, 1, 2] })
})
