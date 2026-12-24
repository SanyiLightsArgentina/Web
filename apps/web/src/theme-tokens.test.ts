// shadcn draws input, select and textarea borders, outline buttons and other edges with
// `--input`. When it matches the surface it sits on, those edges disappear.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'bun:test'

const css = readFileSync(resolve(import.meta.dir, 'index.css'), 'utf8')

function lightness(block: string, token: string): number {
  const value = block.match(new RegExp(`--${token}:\\s*[\\d.]+ [\\d.]+% ([\\d.]+)%`))?.[1]
  if (value === undefined) {
    throw new Error(`--${token} not found`)
  }
  return Number(value)
}

const themes = {
  light: css.match(/:root\s*\{([^}]+)\}/)?.[1] ?? '',
  dark: css.match(/\.dark\s*\{([^}]+)\}/)?.[1] ?? '',
}

describe('Theme contrast accessibility', () => {
  for (const [name, block] of Object.entries(themes)) {
    it(`${name} theme keeps input borders visibly distinct from page and card backgrounds`, () => {
      const input = lightness(block, 'input')
      for (const surface of ['background', 'card']) {
        expect(Math.abs(input - lightness(block, surface))).toBeGreaterThanOrEqual(4)
      }
    })
  }
})
