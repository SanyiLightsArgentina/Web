import { useSiteSettings } from '@/hooks/use-site-settings'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Phone, Mail, MapPin, Clock, Facebook, Instagram } from 'lucide-react'

import logo from '@/assets/logo.png'

const CURRENT_YEAR = new Date().getFullYear()

// Underline that grows from the start of the text on row hover (transform only).
const growUnderline =
  "relative inline-block after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-gray-400 after:transition-transform after:duration-200 after:ease-out after:content-[''] group-hover:after:scale-x-100"

export const Footer = () => {
  const {
    settings: { contact },
  } = useSiteSettings()
  const currentYear = CURRENT_YEAR

  return (
    <footer id="contacto" className="relative bg-gray-900 text-white">
      <div
        aria-hidden="true"
        className="h-px w-full bg-gradient-to-r from-transparent via-primary/60 to-transparent"
      />
      <div className="container mx-auto px-4 py-10 md:py-14">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-10 lg:grid-cols-4">
          <div className="space-y-4">
            <div className="flex items-center space-x-3">
              <img
                src={logo}
                alt="Sanyi Lights Argentina"
                className="w-8 h-8 object-contain"
                loading="lazy"
              />
              <div>
                <h3 className="text-lg lg:text-xl font-bold">Sanyi Lights</h3>
                <p className="text-xs text-gray-400">Argentina</p>
              </div>
            </div>
            <p className="text-gray-300 text-sm leading-relaxed text-pretty">
              Especialistas en iluminación profesional para eventos, espectáculos y producciones
              audiovisuales. Más de 23 años de experiencia en el mercado.
            </p>
            <div className="flex space-x-3">
              <Button
                asChild
                variant="ghost"
                size="icon"
                className="text-gray-400 hover:text-white h-10 w-10 transition-transform duration-200 ease-out hover:-translate-y-0.5 motion-reduce:transform-none"
              >
                <a
                  href={contact.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook de Sanyi Lights"
                >
                  <Facebook className="h-5 w-5" />
                </a>
              </Button>
              <Button
                asChild
                variant="ghost"
                size="icon"
                className="text-gray-400 hover:text-white h-10 w-10 transition-transform duration-200 ease-out hover:-translate-y-0.5 motion-reduce:transform-none"
              >
                <a
                  href={contact.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram de Sanyi Lights"
                >
                  <Instagram className="h-5 w-5" />
                </a>
              </Button>
            </div>
          </div>

          <div className="space-y-3 md:space-y-4">
            <h4 className="text-base lg:text-lg font-semibold">WhatsApp</h4>
            <div className="group flex items-center space-x-3">
              <Phone className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium">
                  <span className={growUnderline}>{contact.phoneLabel}</span>
                </p>
                <p className="text-xs text-gray-400">Contacto directo</p>
              </div>
            </div>
          </div>

          <div className="space-y-3 md:space-y-4">
            <h4 className="text-base lg:text-lg font-semibold">Email</h4>
            <div className="group flex items-center space-x-3">
              <Mail className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  <span className={`${growUnderline} break-all`}>{contact.email}</span>
                </p>
                <p className="text-xs text-gray-400">Consultas comerciales</p>
              </div>
            </div>
          </div>

          <div className="space-y-3 md:space-y-4">
            <h4 className="text-base lg:text-lg font-semibold">Ubicación</h4>
            <div className="space-y-3">
              <div className="group flex items-center space-x-3">
                <MapPin className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium">
                    <span className={growUnderline}>{contact.address}</span>
                  </p>
                  <p className="text-xs text-gray-400">{contact.city}</p>
                </div>
              </div>
              <div className="group flex items-center space-x-3">
                <Clock className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium">
                    <span className={growUnderline}>{contact.hours}</span>
                  </p>
                  <p className="text-xs text-gray-400">Horario comercial</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <Separator className="my-8 bg-gray-700" />

        <div className="text-xs md:text-sm text-gray-400 text-center text-pretty">
          © {currentYear} Sanyi Lights Argentina. Todos los derechos reservados.
        </div>
      </div>
    </footer>
  )
}
