import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { defaultSettings } from '@sanyi/core/site-settings'
import type { SiteSectionUpdate } from '@sanyi/core/site-settings'
import { backendWrapper } from '@/test/backend'
import { useCategoryAdmin } from './use-category-admin'

const categories = [
  { id: 1, name: 'Lights' },
  { id: 2, name: 'Effects' },
]

function harness() {
  const writes = {
    insertCategory: vi.fn(async (name: string) => ({ id: 99, name })),
    updateCategory: vi.fn(async (id: number, name: string) => ({ id, name })),
    deleteCategory: vi.fn(async () => {}),
  }
  const saveSection = vi.fn(async (update: SiteSectionUpdate) => update)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Inner = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <AdminWriteProvider>{children}</AdminWriteProvider>
    </QueryClientProvider>
  )
  const wrapper = backendWrapper(
    {
      catalog: {
        loadProducts: async () => [],
        loadCategories: async () => categories,
        loadSiteSettings: async () => ({ ...defaultSettings, category_order: [1, 2] }),
      },
      writes,
      siteSections: { save: saveSection },
    },
    Inner,
  )
  return { writes, saveSection, wrapper }
}

it('prevents duplicate deletions, premature cancellation, and overlapping reorders while saving a Category', async () => {
  const { writes, saveSection, wrapper } = harness()
  let finish!: () => void
  writes.deleteCategory.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  const { result } = renderHook(useCategoryAdmin, { wrapper })
  await waitFor(() => {
    expect(result.current.categories).toHaveLength(2)
    expect(result.current.canReorder).toBe(true)
  })
  act(() => result.current.handleDeleteCategory(categories[0]))
  let pending!: Promise<void>
  act(() => {
    pending = result.current.confirmDeleteCategory()
    void result.current.confirmDeleteCategory()
    result.current.cancelDeleteCategory()
    void result.current.moveCategory(2, -1)
    result.current.startAdding()
  })
  expect(writes.deleteCategory).toHaveBeenCalledOnce()
  expect(saveSection).not.toHaveBeenCalled()
  expect(result.current.deleteConfirmation).toEqual(categories[0])
  expect(result.current.isAddingCategory).toBe(false)
  await act(async () => {
    finish()
    await pending
  })
  expect(result.current.deleteConfirmation).toBeNull()
  expect(result.current.busy).toBe(false)
  await act(async () => {
    await result.current.moveCategory(2, -1)
  })
  expect(saveSection).toHaveBeenCalledTimes(1)
  expect(saveSection).toHaveBeenCalledWith({ key: 'category_order', value: [2, 1] })
})

it('keeps a new Category draft on save failure, blocks duplicate submits, and clears only on success', async () => {
  const { writes, wrapper } = harness()
  writes.insertCategory.mockRejectedValueOnce(new Error('offline'))
  const { result } = renderHook(useCategoryAdmin, { wrapper })
  await waitFor(() => {
    expect(result.current.categories).toHaveLength(2)
    expect(result.current.canReorder).toBe(true)
  })
  act(() => {
    result.current.startAdding()
    result.current.setNewCategoryName(' Wash ')
  })
  await act(async () => {
    await result.current.handleAddCategory()
  })
  expect(result.current.newCategoryName).toBe(' Wash ')
  expect(result.current.isAddingCategory).toBe(true)
  await act(async () => {
    await Promise.all([result.current.handleAddCategory(), result.current.handleAddCategory()])
  })
  expect(writes.insertCategory.mock.calls).toEqual([['Wash'], ['Wash']])
  expect(result.current.isAddingCategory).toBe(false)
  expect(result.current.newCategoryName).toBe('')
})
