import { describe, expect, it } from 'bun:test'
import { PANEL_USERNAME, normalizePanelUsername } from './auth'

describe('Seller usernames', () => {
  it('normalizes Seller usernames before validation and enforces length and character limits', () => {
    expect(normalizePanelUsername('  Vendedor_1 ')).toBe('vendedor_1')
    expect(PANEL_USERNAME.test(normalizePanelUsername(' Vendedor_1 '))).toBe(true)
    expect(PANEL_USERNAME.test('a')).toBe(false)
    expect(PANEL_USERNAME.test('a'.repeat(40))).toBe(true)
    expect(PANEL_USERNAME.test('a'.repeat(41))).toBe(false)
    expect(PANEL_USERNAME.test('juan.perez')).toBe(false)
    expect(PANEL_USERNAME.test('Juan')).toBe(false)
  })
})
