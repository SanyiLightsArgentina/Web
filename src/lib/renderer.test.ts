import { describe, expect, it } from 'bun:test'
import { DEFAULT_RENDERER, resolveRenderer } from './renderer'

describe('resolveRenderer', () => {
  it('defaults to React DOM, the measured winner in docs/perf/renderer-decision.md', () => {
    expect(DEFAULT_RENDERER).toBe('react-dom')
    expect(resolveRenderer(undefined)).toBe('react-dom')
    expect(resolveRenderer(null)).toBe('react-dom')
    expect(resolveRenderer('')).toBe('react-dom')
  })

  it('keeps both renderers available through the build switch', () => {
    expect(resolveRenderer('react-dom')).toBe('react-dom')
    expect(resolveRenderer('redact')).toBe('redact')
  })

  it('rejects anything that is not a renderer name', () => {
    expect(() => resolveRenderer('Redact')).toThrow(/RENDERER must be/)
    expect(() => resolveRenderer('stylex')).toThrow(/RENDERER must be/)
    expect(() => resolveRenderer(1)).toThrow(/RENDERER must be/)
  })
})
