import { render, screen } from '@testing-library/react'
import { expect, it } from 'bun:test'
import { ProductImageGallery } from './ProductImageGallery'

it('loads the main image eagerly with high priority and keeps thumbnails lazy', () => {
  render(
    <ProductImageGallery
      images={['https://example.com/front.webp', 'https://example.com/side.webp']}
      productDescription="SPL LED 800"
    />,
  )

  const main = screen.getByRole('img', { name: 'SPL LED 800 - Imagen 1' })
  expect(main).toHaveAttribute('loading', 'eager')
  expect(main).toHaveAttribute('fetchpriority', 'high')

  expect(screen.getByRole('img', { name: 'Thumbnail 2' })).toHaveAttribute('loading', 'lazy')
  expect(screen.getByRole('img', { name: 'Thumbnail 2' })).not.toHaveAttribute('fetchpriority')
})
