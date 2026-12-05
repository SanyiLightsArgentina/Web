import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'bun:test'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import { presentProduct } from '@/lib/product-presentation'
import { renderRoutes } from '@/test/router'
import { ProductCard } from './product-card'

// A non-Storage image URL passes through unchanged for every size.
const presentation = presentProduct({
  model: 'SPL LED 800',
  description: 'LED moving head',
  category_id: 2,
  category_name: 'Moving Head',
  images: ['https://example.com/card.webp'],
  contents: [],
  videos: [],
  new: true,
})

function renderCard(onNavigate?: () => void, priority?: boolean) {
  return renderRoutes('/', [
    {
      path: '/',
      element: (
        <QuoteListProvider>
          <ProductCard product={presentation} onNavigate={onNavigate} priority={priority} />
        </QuoteListProvider>
      ),
    },
  ])
}

describe('ProductCard', () => {
  it('links to the encoded product route and renders the view model', async () => {
    await renderCard()
    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('href', `/producto/${encodeURIComponent('SPL LED 800')}`)
    expect(screen.getByRole('heading', { name: 'SPL LED 800' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'LED moving head' })).toHaveAttribute(
      'src',
      'https://example.com/card.webp',
    )
    expect(screen.getByText('Nuevo')).toBeInTheDocument()
  })

  it('prioritizes the card image only when the route asks for it', async () => {
    const prioritized = await renderCard(undefined, true)
    expect(screen.getByRole('img', { name: 'LED moving head' })).toHaveAttribute(
      'fetchpriority',
      'high',
    )
    expect(screen.getByRole('img', { name: 'LED moving head' })).toHaveAttribute('loading', 'eager')
    prioritized.unmount()

    await renderCard()
    expect(screen.getByRole('img', { name: 'LED moving head' })).toHaveAttribute('loading', 'lazy')
    expect(screen.getByRole('img', { name: 'LED moving head' })).not.toHaveAttribute(
      'fetchpriority',
    )
  })

  it('toggles the quote list from the card', async () => {
    const user = userEvent.setup()
    await renderCard()

    await user.click(screen.getByRole('button', { name: 'Cotizar' }))
    expect(screen.getByRole('button', { name: 'Quitar' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Quitar' }))
    expect(screen.getByRole('button', { name: 'Cotizar' })).toBeInTheDocument()
  })

  it('notifies the surface when navigation starts', async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    await renderCard(onNavigate)
    await user.click(screen.getByRole('heading', { name: 'SPL LED 800' }))
    expect(onNavigate).toHaveBeenCalledOnce()
  })
})
