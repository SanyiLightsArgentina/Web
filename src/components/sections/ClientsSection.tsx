import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useSiteSettings } from '@/hooks/use-site-settings'
import { isWebUrl } from '@/lib/site-settings'
import { ClientLogo } from '@/components/ui/client-logo'

export function ClientsSection() {
  const { settings } = useSiteSettings()
  const clients = settings.clients
  const track = useRef<HTMLUListElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const updateEdges = useCallback(() => {
    const el = track.current
    if (!el) {
      return
    }
    setEdges({
      start: el.scrollLeft <= 1,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
    })
  }, [])

  useEffect(() => {
    const el = track.current
    if (!el) {
      return
    }
    updateEdges()
    const observer = new ResizeObserver(updateEdges)
    observer.observe(el)
    return () => observer.disconnect()
  }, [updateEdges, clients.length])

  if (!clients.length) {
    return null
  }

  const scrollByPage = (direction: 1 | -1) => {
    const el = track.current
    el?.scrollBy({ left: direction * el.clientWidth, behavior: 'smooth' })
  }

  const arrowClass =
    'absolute top-1/2 -translate-y-1/2 z-10 hidden sm:flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card shadow-sm transition-opacity hover:border-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-0'

  return (
    <section id="clientes" aria-labelledby="clients-title" className="py-16 sm:py-20 bg-background">
      <div className="container mx-auto px-4">
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary mb-3">
            Nuestros clientes
          </p>
          <h2 id="clients-title" className="text-3xl md:text-4xl font-bold mb-4">
            Empresas que trabajan con nosotros
          </h2>
          <p className="text-muted-foreground text-lg">
            Acompañamos a quienes hacen posible cada evento, espectáculo y producción.
          </p>
        </div>
        <div className="relative sm:px-12">
          <button
            type="button"
            aria-label="Clientes anteriores"
            onClick={() => scrollByPage(-1)}
            disabled={edges.start}
            className={`${arrowClass} left-0`}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <ul
            ref={track}
            onScroll={updateEdges}
            aria-label="Clientes"
            className="flex gap-4 sm:gap-6 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {clients.map((client) => {
              const content = (
                <>
                  <div className="h-24 sm:h-28 w-full flex items-center justify-center px-2">
                    <ClientLogo company={client.company} src={client.logo} />
                  </div>
                  <div className="flex items-center justify-center gap-1.5 mt-5">
                    <span className="font-medium text-sm sm:text-base text-center break-words min-w-0">
                      {client.company}
                    </span>
                    {isWebUrl(client.link) && (
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                  </div>
                </>
              )
              const className =
                'h-full flex flex-col items-center justify-center rounded-xl border border-border bg-card px-4 py-6 sm:p-7'
              return (
                <li
                  key={client.id}
                  className="snap-start shrink-0 min-w-0 basis-[calc((100%-2rem)/2.4)] sm:basis-[calc((100%-1.5rem)/2)] md:basis-[calc((100%-3rem)/3)] lg:basis-[calc((100%-4.5rem)/4)]"
                >
                  {isWebUrl(client.link) ? (
                    <a
                      href={client.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${client.company} (abre en una nueva pestaña)`}
                      className={`${className} transition-colors hover:border-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary`}
                    >
                      {content}
                    </a>
                  ) : (
                    <div className={className}>{content}</div>
                  )}
                </li>
              )
            })}
          </ul>
          <button
            type="button"
            aria-label="Más clientes"
            onClick={() => scrollByPage(1)}
            disabled={edges.end}
            className={`${arrowClass} right-0`}
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  )
}
