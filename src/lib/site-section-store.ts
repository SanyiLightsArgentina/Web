import { SITE_SECTION_LIMITS } from './site-settings'

const SESSION_PROBLEM = 'No se pudo guardar. Verificá tu sesión y volvé a intentar.'

/**
 * What the admin should read when the Worker rejects a Site section save. Its
 * error texts are matched here; anything unrecognised (network, auth) keeps
 * the session message.
 */
export function siteSectionSaveError(message: string): string {
  if (message === 'Too many clients') {
    return `Podés cargar hasta ${SITE_SECTION_LIMITS.maxClients} empresas.`
  }
  if (message === 'Duplicate client IDs') {
    return 'Hay empresas repetidas. Recargá la página y volvé a intentar.'
  }
  if (message === 'Content too large') {
    return 'La sección tiene demasiado contenido. Quitá elementos y volvé a intentar.'
  }
  if (/^(Invalid|Expected) /.test(message)) {
    return 'El servidor rechazó algunos datos de la sección. Revisá los campos y volvé a intentar.'
  }
  return SESSION_PROBLEM
}
