import { useSiteSettings } from '@/hooks/use-site-settings'
import { parseVideoSource } from '@/lib/video-source'
import { Navigation } from '@/components/ui/navigation'
import { Button } from '@/components/ui/button'
import { Link } from '@/components/ui/app-link'
import { Reveal } from '@/components/ui/reveal'
import { ExternalLink, Play, Video as VideoIcon } from 'lucide-react'
import { Footer } from '@/components/sections/Footer'
import { useSEO } from '@/hooks/useSEO'

const Videos = () => {
  useSEO({
    title: 'Videos',
    description:
      'Videos de demostración de equipos Sanyi: cabezales móviles LED, barras zoom, láser. Ver en acción antes de cotizar.',
  })

  const { settings } = useSiteSettings()
  const videos = settings.videos.items

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <div className="pt-20">
        <div className="container mx-auto px-4 py-8">
          <div className="mb-8">
            <h1 className="text-4xl font-bold mb-4">Videos</h1>
          </div>

          {videos.length === 0 && (
            <div className="rounded-xl border border-dashed bg-muted/10 py-16 px-6 text-center animate-fade-in-scale motion-reduce:animate-none">
              <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-muted ring-1 ring-border">
                <VideoIcon className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
              </div>
              <h2 className="text-xl font-semibold mb-2">Todavía no hay videos publicados</h2>
              <p className="text-muted-foreground mb-6 text-pretty">
                Mientras tanto, podés descargar manuales y fichas técnicas en Soporte.
              </p>
              <Button asChild variant="outline" className="pressable">
                <Link to="/soporte">Ir a Soporte</Link>
              </Button>
            </div>
          )}
          {videos.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {videos.map((video, index) => {
                const source = parseVideoSource(video.url)
                return (
                  <Reveal key={video.id} delay={(index % 3) * 50} className="h-full">
                    <div className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card hover-lift hover:shadow-lg">
                      <div className="relative aspect-video overflow-hidden bg-muted">
                        {source.kind === 'youtube' ? (
                          <>
                            <img
                              src={source.thumbnailUrl}
                              alt={video.title}
                              className="w-full h-full object-cover transition-transform duration-500 ease-out-expo group-hover:scale-105 motion-reduce:transform-none"
                              loading="lazy"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-100 transition-opacity duration-300 group-focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100">
                              <Button
                                size="icon"
                                className="pressable bg-red-600 hover:bg-red-700"
                                aria-label={`Reproducir ${video.title}`}
                                onClick={() =>
                                  window.open(video.url, '_blank', 'noopener,noreferrer')
                                }
                              >
                                <Play className="h-6 w-6" />
                              </Button>
                            </div>
                          </>
                        ) : (
                          <video
                            key={video.url}
                            src={video.url}
                            aria-label={video.title}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-contain"
                          />
                        )}
                      </div>
                      <div className="p-4">
                        <h3 className="font-semibold text-lg mb-2 line-clamp-2">{video.title}</h3>
                      </div>
                    </div>
                  </Reveal>
                )
              })}
            </div>
          )}

          <div className="text-center mt-12">
            <Button
              onClick={() =>
                window.open(settings.videos.channelUrl, '_blank', 'noopener,noreferrer')
              }
              size="lg"
              className="group"
            >
              Ver Más Videos
              <ExternalLink className="ml-2 h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </Button>
          </div>
        </div>
      </div>

      <Footer />
    </div>
  )
}

export default Videos
