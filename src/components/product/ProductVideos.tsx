import { parseVideoSource } from '@/lib/video-source'
import { Reveal } from '@/components/ui/reveal'

interface ProductVideosProps {
  videos: Array<string>
  productModel: string
}

export const ProductVideos = ({ videos, productModel }: ProductVideosProps) => {
  if (!videos || videos.length === 0) {
    return null
  }

  return (
    <div className="mt-8 sm:mt-12">
      {videos.length > 1 && (
        <Reveal className="mb-6">
          <h2 className="text-xl sm:text-2xl font-bold text-gray-900">Videos del Producto</h2>
          <p className="text-sm sm:text-base text-gray-600 mt-2">
            Conoce más sobre {productModel} a través de nuestros videos
          </p>
        </Reveal>
      )}

      <div
        className={`grid gap-4 ${
          videos.length === 1
            ? 'grid-cols-1 max-w-2xl mx-auto'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-2'
        }`}
      >
        {videos.map((video, index) => {
          const source = parseVideoSource(video)

          return (
            <Reveal key={index} delay={index * 50} className="h-full">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden h-full flex flex-col transition-transform duration-300 hover:-translate-y-1 hover:shadow-lg">
                <div className="p-3 sm:p-4 border-b border-gray-100 flex-shrink-0">
                  <h3 className="text-base sm:text-lg font-semibold text-gray-800">
                    {videos.length > 1 ? `Video ${index + 1}` : 'Video del Producto'}
                  </h3>
                </div>
                <div className="p-3 sm:p-4 flex-1 flex flex-col">
                  <div className="relative aspect-video bg-gray-50 rounded-lg overflow-hidden shadow-sm border border-gray-200 flex-1">
                    {source.kind === 'youtube' ? (
                      <iframe
                        src={source.embedUrl}
                        title={`Video ${index + 1} de ${productModel}`}
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : (
                      <video
                        src={video}
                        controls
                        className="w-full h-full object-cover"
                        preload="metadata"
                      >
                        Tu navegador no soporta el elemento de video.
                      </video>
                    )}
                  </div>
                  {videos.length > 1 && (
                    <p className="text-xs text-gray-600 text-center mt-2">
                      Video {index + 1} de {videos.length}
                    </p>
                  )}
                </div>
              </div>
            </Reveal>
          )
        })}
      </div>
    </div>
  )
}
