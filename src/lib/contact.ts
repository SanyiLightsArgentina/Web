export function whatsappUrl(phone: string, message: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
}

export const GENERAL_WHATSAPP_MESSAGE =
  'Hola! Me interesa conocer más sobre sus productos de iluminación profesional.\n\nMuchas gracias!'

export function modelWhatsAppMessage(model: string): string {
  return `Hola! Quisiera cotizar el modelo: ${model}\n\nMuchas gracias!`
}

export function modelsWhatsAppMessage(models: ReadonlyArray<string>): string {
  const pretty = models.map((model, index) => `${index + 1}. ${model}`).join('\n')
  return `Hola! Quisiera cotizar los siguientes modelos:\n\n${pretty}\n\nMuchas gracias!`
}

export const PRICE_LIST_INQUIRY_MESSAGE = 'Hola Sanyi Lights, quiero hacer una consulta.'

export function priceListItemMessage(name: string, model: string): string {
  return `Hola Sanyi Lights, quiero consultar por el ${name} (modelo ${model}).`
}
