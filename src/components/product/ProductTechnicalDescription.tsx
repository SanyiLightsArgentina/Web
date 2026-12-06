import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ProductTechnicalDescriptionProps {
  technical_description: string
}

/** Collapse only genuinely long blocks; short ones render full, no toggle. */
const COLLAPSE_LINE_THRESHOLD = 8

export const ProductTechnicalDescription = ({
  technical_description,
}: ProductTechnicalDescriptionProps) => {
  const [expanded, setExpanded] = useState(false)

  if (!technical_description || technical_description.trim() === '') {
    return null
  }

  const isLong = technical_description.split('\n').length > COLLAPSE_LINE_THRESHOLD

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="p-6 border-b border-gray-100">
        <h2 className="text-2xl font-bold text-gray-900">Descripción Técnica</h2>
        <p className="text-gray-600 mt-2">Especificaciones detalladas del producto</p>
      </div>
      <div className="p-6">
        {/* El contenido siempre se renderiza completo; el clamp es solo visual. */}
        <div
          className={cn(
            'prose prose-gray whitespace-pre-line',
            isLong && !expanded && 'line-clamp-8',
          )}
        >
          {technical_description}
        </div>
        {isLong && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((value) => !value)}
            className="mt-3 text-primary"
            aria-expanded={expanded}
          >
            {expanded ? (
              <>
                <ChevronUp />
                Ver menos
              </>
            ) : (
              <>
                <ChevronDown />
                Ver más
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  )
}
