import { ArrowUpRight } from 'lucide-react'
import { useSiteSettings } from '@/hooks/use-site-settings'
import type { SiteClient } from '@/lib/site-settings'
import { isWebUrl } from '@/lib/site-settings'
import { ClientLogo } from '@/components/ui/client-logo'
import { Reveal } from '@/components/ui/reveal'

// Up to 4 logos fit across on desktop; with more, the row scrolls on its own.
const VISIBLE = 4

// Marquee slots are sized against the strip's width; a still row wraps and centers instead.
const SLOT = {
  moving:
    'shrink-0 pr-4 sm:pr-6 w-[calc((100cqw+1rem)/2.4)] sm:w-[calc((100cqw+1.5rem)/3)] lg:w-[calc((100cqw+1.5rem)/4)]',
  still: 'w-1/2 sm:w-1/3 lg:w-1/4 px-2 sm:px-3',
}

function ClientItem({
  client,
  copy,
  slot,
}: {
  client: SiteClient
  copy: boolean
  slot: keyof typeof SLOT
}) {
  const linked = isWebUrl(client.link)
  const tile = (
    <>
      <div className="mx-auto w-[min(100%,156px)] aspect-square flex items-center justify-center overflow-hidden rounded-xl bg-card shadow-[0_1px_2px_rgb(0_0_0/0.06),0_8px_24px_-12px_rgb(0_0_0/0.25)] transition-[transform,box-shadow] duration-200 ease-out group-hover:-translate-y-1 group-hover:shadow-[0_2px_4px_rgb(0_0_0/0.08),0_16px_32px_-14px_rgb(0_0_0/0.32)] motion-reduce:transform-none">
        <ClientLogo company={client.company} src={client.logo} />
      </div>
      <span className="flex items-center justify-center gap-1 mt-3 text-sm font-medium text-muted-foreground transition-colors duration-150 group-hover:text-foreground">
        <span className="truncate">{client.company}</span>
        {linked && <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      </span>
    </>
  )
  return (
    <li
      aria-hidden={copy || undefined}
      className={`${SLOT[slot]} ${copy ? 'motion-reduce:hidden' : ''}`}
    >
      {linked ? (
        <a
          href={client.link}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={copy ? -1 : undefined}
          aria-label={`${client.company} (abre en una nueva pestaña)`}
          className="group block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {tile}
        </a>
      ) : (
        <div className="group">{tile}</div>
      )}
    </li>
  )
}

export function ClientsSection() {
  const { settings } = useSiteSettings()
  const clients = settings.clients
  if (!settings.clients_visible || !clients.length) {
    return null
  }
  // A second, hidden copy makes the loop seamless; with few clients the row stays still.
  const moving = clients.length > VISIBLE

  return (
    <section id="clientes" aria-labelledby="clients-title" className="py-16 sm:py-20 bg-background">
      <div className="container mx-auto px-4">
        <Reveal className="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary mb-3">
            Nuestros clientes
          </p>
          <h2 id="clients-title" className="text-3xl md:text-4xl font-bold mb-4 text-balance">
            Empresas que trabajan con nosotros
          </h2>
          <p className="text-muted-foreground text-lg text-pretty">
            Acompañamos a quienes hacen posible cada evento, espectáculo y producción.
          </p>
        </Reveal>
        <div
          className={
            moving
              ? // overflow-clip (not hidden) so focus can't leave the moving strip offset. Keyboard
                // focus stops the strip and makes it scrollable, so the focused logo scrolls into
                // view. With reduced motion the row stands still and keeps its scrollbar.
                'group/marquee [container-type:inline-size] overflow-x-auto py-2 motion-safe:overflow-clip motion-safe:has-[:focus-visible]:overflow-x-auto motion-safe:has-[:focus-visible]:[mask-image:none] motion-safe:[mask-image:linear-gradient(to_right,transparent,#000_10%,#000_90%,transparent)]'
              : 'py-2'
          }
          onBlur={(event) => {
            // Back to the start when focus leaves, so the loop resumes without a gap.
            if (
              !event.currentTarget.contains(event.relatedTarget) &&
              !matchMedia('(prefers-reduced-motion: reduce)').matches
            ) {
              event.currentTarget.scrollLeft = 0
            }
          }}
        >
          <ul
            aria-label="Clientes"
            className={
              moving
                ? 'flex w-max motion-safe:animate-marquee group-hover/marquee:[animation-play-state:paused] group-focus-within/marquee:[animation-play-state:paused] group-has-[:focus-visible]/marquee:animate-none'
                : 'flex flex-wrap justify-center gap-y-8'
            }
            style={moving ? { animationDuration: `${clients.length * 3.5}s` } : undefined}
          >
            {clients.map((client) => (
              <ClientItem
                key={client.id}
                client={client}
                copy={false}
                slot={moving ? 'moving' : 'still'}
              />
            ))}
            {moving &&
              clients.map((client) => (
                <ClientItem key={`copy-${client.id}`} client={client} copy={true} slot="moving" />
              ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
