import { Award, Users, Truck, Shield } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Reveal } from '@/components/ui/reveal'

const benefits: Array<{
  icon: LucideIcon
  title: string
  description: string
}> = [
  {
    icon: Award,
    title: '23+ años de experiencia',
    description: 'En la fabricación de iluminación escénica profesional',
  },
  {
    icon: Users,
    title: 'Equipo local experto',
    description: 'Soporte técnico, garantía y asistencia al cliente',
  },
  {
    icon: Truck,
    title: 'Entrega rápida',
    description: 'Directamente desde nuestra sucursal en Argentina',
  },
  {
    icon: Shield,
    title: 'Soluciones de vanguardia',
    description: 'Iluminación de alto rendimiento y tecnología avanzada',
  },
  {
    icon: Shield,
    title: 'Garantía',
    description: 'Respaldamos todos nuestros productos con garantía oficial',
  },
]

export const WhyChooseUs = () => {
  return (
    <div className="py-16 bg-muted/30">
      <div className="container mx-auto px-4">
        <Reveal className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-bold text-balance">
            ¿Por qué elegir Sanyi Lights?
          </h2>
        </Reveal>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-5">
          {benefits.map((benefit, index) => {
            const Icon = benefit.icon
            return (
              <Reveal key={benefit.title} delay={Math.min(index, 4) * 50} className="h-full">
                <div className="hover-lift group h-full rounded-2xl border border-border/60 bg-card/70 p-6 text-center shadow-sm hover:shadow-md">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 transition-transform duration-200 ease-out group-hover:scale-105 motion-reduce:transform-none">
                    <Icon className="h-8 w-8 text-primary" aria-hidden="true" />
                  </div>
                  <h3 className="mb-2 text-lg font-semibold text-balance">{benefit.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
                    {benefit.description}
                  </p>
                </div>
              </Reveal>
            )
          })}
        </div>
      </div>
    </div>
  )
}
