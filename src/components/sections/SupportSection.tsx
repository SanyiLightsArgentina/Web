import { Link } from '@/components/ui/app-link'
import { Download, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { prefetchRoute } from '@/lib/route-prefetch'
import { Reveal } from '@/components/ui/reveal'

export function SupportSection() {
  return (
    <section className="bg-gradient-to-b from-muted/50 via-muted/30 to-background py-16">
      <div className="container mx-auto flex flex-col justify-between gap-6 px-4 sm:flex-row sm:items-center sm:gap-8">
        <Reveal className="max-w-2xl">
          <div className="flex items-center gap-2 text-primary font-semibold mb-3">
            <Download className="h-5 w-5" aria-hidden="true" />
            Soporte técnico
          </div>
          <h2 className="text-3xl font-bold mb-4 text-balance">
            Todo para poner tus equipos en marcha
          </h2>
          <p className="text-muted-foreground text-lg text-pretty">
            Encontrá manuales, especificaciones y perfiles para consolas en nuestro centro de
            descargas.
          </p>
        </Reveal>
        <Reveal delay={100} className="w-full shrink-0 sm:w-auto">
          <Button asChild size="lg" className="group w-full sm:w-auto">
            <Link
              to="/soporte"
              onMouseEnter={() => prefetchRoute('/soporte')}
              onFocus={() => prefetchRoute('/soporte')}
            >
              Centro de descargas
              <ArrowRight className="ml-2 h-4 w-4 transition-transform duration-200 ease-out group-hover:translate-x-1 motion-reduce:transform-none" />
            </Link>
          </Button>
        </Reveal>
      </div>
    </section>
  )
}
