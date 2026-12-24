import { describe, expect, it } from 'bun:test'
import { productWritePayload } from './catalog-writes'
import type { ProductDraft } from './catalog-writes'

// Shaped like a row read back from the database, including server-managed fields.
const draft = {
  id: 7,
  created_at: '2026-01-01',
  updated_at: '2026-01-02',
  model: 'SPL-LED-800',
  description: 'LED moving head',
  category_id: 2,
  images: ['https://example.com/a.webp'],
  contents: [],
  videos: [],
  new: true,
} as ProductDraft & { created_at: string; updated_at: string }

describe('Preparing a Product to save', () => {
  it('strips database identity and server-managed timestamps before saving a Product', () => {
    const payload = productWritePayload(draft)
    expect(payload).not.toHaveProperty('id')
    expect(payload).not.toHaveProperty('created_at')
    expect(payload).not.toHaveProperty('updated_at')
    expect(payload).toEqual({
      model: 'SPL-LED-800',
      description: 'LED moving head',
      category_id: 2,
      images: ['https://example.com/a.webp'],
      contents: [],
      videos: [],
      new: true,
    })
  })
})
