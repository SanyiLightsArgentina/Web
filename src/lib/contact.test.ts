import { describe, expect, it } from 'bun:test'
import {
  GENERAL_WHATSAPP_MESSAGE,
  PRICE_LIST_INQUIRY_MESSAGE,
  modelWhatsAppMessage,
  modelsWhatsAppMessage,
  priceListItemMessage,
  whatsappUrl,
} from './contact'

describe('contact URL and message builders', () => {
  it('encodes phone and message into a wa.me URL', () => {
    expect(whatsappUrl('5491122334455', 'Hola & chau')).toBe(
      'https://wa.me/5491122334455?text=Hola%20%26%20chau',
    )
    expect(whatsappUrl('', 'Compartir link')).toBe('https://wa.me/?text=Compartir%20link')
  })

  it('builds consistent messages for models, quote lists and price-list items', () => {
    expect(GENERAL_WHATSAPP_MESSAGE).toContain('iluminación profesional')
    expect(modelWhatsAppMessage('SPL-LED-800')).toContain('SPL-LED-800')
    expect(modelsWhatsAppMessage(['Beam 260', 'Wash 19x40'])).toContain(
      '1. Beam 260\n2. Wash 19x40',
    )
    expect(PRICE_LIST_INQUIRY_MESSAGE).toContain('consulta')
    expect(priceListItemMessage('Beam 260', 'SY-B260')).toBe(
      'Hola Sanyi Lights, quiero consultar por el Beam 260 (modelo SY-B260).',
    )
  })
})
