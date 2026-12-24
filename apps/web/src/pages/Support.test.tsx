import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { RouterProvider } from '@tanstack/react-router'
import { expect, it, vi } from 'bun:test'
import { ProductSpecifications } from '@/components/product/ProductSpecifications'
import { BackendProvider } from '@/hooks/use-backend'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import type { Category } from '@sanyi/core/catalog'
import { defaultSettings } from '@sanyi/core/site-settings'
import type { CatalogProduct } from '@/lib/catalog'
import { testBackend } from '@/test/backend'
import { createTestRouter } from '@/test/router'
import Support from './Support'

it('updates searchable downloads and Category filters when the catalog changes', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const manual = 'https://example.com/manual.pdf'
  const product: CatalogProduct = {
    model: 'LED Wash 800',
    description: 'Professional lighting',
    category_id: 1,
    category_name: 'Wash',
    new: false,
    contents: ['old-file', manual],
  }
  let categories: Array<Category> = [
    { id: 1, name: 'Wash' },
    { id: 2, name: 'Beam' },
  ]
  // Older rows can have NULL in the database even though the local type is optional.
  let products: Array<CatalogProduct> = [
    product,
    { ...product, model: 'Legacy Lamp', contents: null },
  ]

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({
    catalog: {
      loadProducts: async () => products,
      loadCategories: async () => categories,
      loadSiteSettings: async () => defaultSettings,
    },
  })
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider
          router={createTestRouter('/', [
            {
              path: '/',
              element: (
                <QuoteListProvider>
                  <Support />
                </QuoteListProvider>
              ),
            },
          ])}
        />
      </QueryClientProvider>
    </BackendProvider>,
  )
  const input = await waitFor(() =>
    screen.getByRole('textbox', { name: 'Buscar archivos por modelo' }),
  )
  fireEvent.change(input, { target: { value: 'wash' } })
  const categoryButtons = within(screen.getByLabelText('Categorías de descargas'))
  await waitFor(() =>
    expect(categoryButtons.getByRole('button', { name: 'Wash' })).toBeInTheDocument(),
  )
  expect(categoryButtons.queryByRole('button', { name: 'Beam' })).not.toBeInTheDocument()
  expect(
    screen.getByRole('link', { name: 'Abrir Manual / documento técnico 1 de LED Wash 800' }),
  ).toHaveAttribute('href', manual)

  categories = [
    { id: 1, name: 'Wash LED' },
    { id: 2, name: 'Beam' },
  ]
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['categories'] })
  })
  await waitFor(() =>
    expect(categoryButtons.getByRole('button', { name: 'Wash LED' })).toBeInTheDocument(),
  )

  const spec = 'https://example.com/spec.webp'
  products = [
    { ...product, contents: ['ftp://example.com/manual.pdf'] },
    { ...product, model: 'LED Wash 900', category_id: 2, category_name: 'Beam', contents: [spec] },
  ]
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: ['products'] })
  })
  expect(input).toHaveValue('wash')
  await waitFor(() =>
    expect(categoryButtons.queryByRole('button', { name: 'Wash LED' })).not.toBeInTheDocument(),
  )
  expect(categoryButtons.getByRole('button', { name: 'Beam' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'LED Wash 800' })).not.toBeInTheDocument()
  expect(
    screen.getByRole('link', { name: 'Abrir Ficha de especificaciones 1 de LED Wash 900' }),
  ).toHaveAttribute('href', spec)
})

it('shows the same safe downloadable files and formats on Support and Product pages', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const pdf = 'https://example.com/files/manual%2EPDF?token=abc#page=2'
  const image = 'https://example.com/spec.webp#full'
  const other = 'https://example.com/fixture.zip'
  const contents = [pdf, '/legacy.pdf', image, 'javascript:alert(1)', other]
  const backend = testBackend({
    catalog: {
      loadProducts: async () => [
        {
          model: 'Lamp',
          description: 'Light',
          category_id: 1,
          category_name: 'Wash',
          new: false,
          contents,
        },
      ],
      loadCategories: async () => [{ id: 1, name: 'Wash' }],
      loadSiteSettings: async () => defaultSettings,
    },
  })

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider
          router={createTestRouter('/', [
            {
              path: '/',
              element: (
                <QuoteListProvider>
                  <section aria-label="Soporte">
                    <Support />
                  </section>
                  <section aria-label="Especificaciones">
                    <ProductSpecifications contents={contents} />
                  </section>
                </QuoteListProvider>
              ),
            },
          ])}
        />
      </QueryClientProvider>
    </BackendProvider>,
  )

  await waitFor(() => {
    for (const name of ['Soporte', 'Especificaciones']) {
      const panel = within(screen.getByRole('region', { name }))
      const links = panel.getAllByRole('link').map((link) => link.getAttribute('href'))
      expect(links).toEqual(expect.arrayContaining([pdf, image, other]))
      expect(links).not.toContain('/legacy.pdf')
      expect(links).not.toContain('javascript:alert(1)')
      for (const format of ['PDF', 'WEBP', 'ZIP']) {
        expect(panel.getByText(new RegExp('^' + format))).toBeInTheDocument()
      }
    }
  })
})
