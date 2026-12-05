export type Renderer = 'react-dom' | 'redact'

export const DEFAULT_RENDERER: Renderer = 'react-dom'

export function resolveRenderer(value: unknown): Renderer {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_RENDERER
  }
  if (value === 'react-dom' || value === 'redact') {
    return value
  }
  throw new Error(`RENDERER must be "react-dom" or "redact", received "${String(value)}"`)
}
