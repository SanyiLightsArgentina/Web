import { Button } from '@/components/ui/button'
import { FileText } from 'lucide-react'
import { productDownloads } from '@/lib/product-downloads'

export function ProductSpecifications({ contents }: { contents: Array<string> }) {
  const downloads = productDownloads(contents)
  if (!downloads.length) {
    return null
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100">
        <h2 className="text-lg font-semibold text-gray-900">Especificaciones</h2>
      </div>
      <ul className="divide-y divide-gray-100">
        {downloads.map(({ href, kind, format }, index) => {
          const title =
            kind === 'pdf' ? 'Manual Técnico' : kind === 'image' ? 'Especificaciones' : 'Archivo'
          const subtitle =
            kind === 'pdf'
              ? 'Documento PDF'
              : kind === 'image'
                ? 'Imagen de especificaciones'
                : 'Documento del producto'
          return (
            <li
              key={`${href}-${index}`}
              className="flex items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-gray-50"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                  <FileText className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{title}</p>
                  <p className="text-sm text-gray-600 truncate">
                    {format} · {subtitle}
                  </p>
                </div>
              </div>
              <Button
                asChild
                size="sm"
                className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white"
              >
                <a href={href} target="_blank" rel="noopener noreferrer">
                  Descargar
                </a>
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
