import { describe, expect, it } from 'bun:test'
import { PANEL_USERNAME, normalizePanelUsername } from './auth.ts'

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

describe('panel username rules', () => {
  it('allows 2 to 40 lowercase letters, numbers, hyphens and underscores', () => {
    expect(normalizePanelUsername('  Juan.Perez ')).toBe('juan.perez')
    expect(PANEL_USERNAME.test(normalizePanelUsername('Juan_1-2'))).toBe(true)
    expect(PANEL_USERNAME.test('a')).toBe(false)
    expect(PANEL_USERNAME.test('with space')).toBe(false)
    expect(PANEL_USERNAME.test('x'.repeat(41))).toBe(false)
  })
})
