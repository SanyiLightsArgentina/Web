import paths from './optimized-image-paths.json'

/**
 * Product images are served only as optimized WebP variants stored next to the
 * uploaded original's path: `<original>/optimized-v1/{thumb|card|detail}.webp`.
 * New uploads store only the variants; legacy uploads also kept the original.
 * Upload, delivery and retirement all read the layout from here.
 */
export type ImageSize = 'thumb' | 'card' | 'detail'

export const PRODUCT_IMAGE_BUCKET = 'product-images'
export const IMAGE_SIZES: ReadonlyArray<ImageSize> = ['thumb', 'card', 'detail']

const VARIANT_DIRECTORY = 'optimized-v1'
const MAX_PIXELS: Record<ImageSize, number> = { thumb: 128, card: 640, detail: 1600 }
const WEBP_QUALITY: Record<ImageSize, number> = { thumb: 0.82, card: 0.82, detail: 0.88 }
const VARIANT = new RegExp(`^(.+)/${VARIANT_DIRECTORY}/(?:${IMAGE_SIZES.join('|')})\\.webp$`)

export const STATIC_IMAGE_REQUIRED = 'Seleccioná una imagen estática JPG, PNG o WebP.'

/** Storage path of one optimized variant of an original image path. */
export function variantPath(original: string, size: ImageSize): string {
  return `${original}/${VARIANT_DIRECTORY}/${size}.webp`
}

/** The original image path a variant path hangs off, or null for any other path. */
export function originalOfVariant(path: string): string | null {
  return path.match(VARIANT)?.[1] ?? null
}

/** Whether a file can become optimized variants: animated GIFs cannot. */
export function isStaticImage(file: Pick<File, 'type'>): boolean {
  return file.type.startsWith('image/') && file.type !== 'image/gif'
}

const optimizedLegacyPaths = new Set(paths)
// Match the canonical spelling of legacy paths without decoding on every lookup.
const encodedLegacyPaths = new Set(
  paths.flatMap((path) => {
    const segments = path.split('/')
    return originalOfVariant(path) || segments.includes('.') || segments.includes('..')
      ? []
      : [segments.map(encodeURIComponent).join('/')]
  }),
)
const detailSuffix = variantPath('', 'detail')
const thumbSuffix = variantPath('', 'thumb')
const cardSuffix = variantPath('', 'card')
const publicPath = `/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/`
// Only printable URL characters that serialize unchanged in paths, queries, and fragments.
// oxlint-disable-next-line eslint/no-control-regex -- URL parsing strips ASCII controls.
const needsUrlParsing = /[\u0000- "'<>^\u0060{}\\\u007f-\uffff]/

let configuredUrl: string | undefined
let supabaseOrigin: string | undefined
let supabasePublicPrefix: string | undefined
let mediaOrigin: string | undefined
let mediaPublicPrefix: string | undefined

function refreshImageStorage(rawUrl: string | undefined, rawMediaUrl: string | undefined): void {
  const configured = `${rawUrl ?? ''}\n${rawMediaUrl ?? ''}`
  if (configured === configuredUrl) {
    return
  }
  configuredUrl = configured
  imageUrlCache.clear()
  supabaseOrigin = undefined
  supabasePublicPrefix = undefined
  mediaOrigin = undefined
  mediaPublicPrefix = undefined
  if (rawUrl) {
    try {
      const url = new URL(rawUrl)
      supabaseOrigin = url.origin
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        supabasePublicPrefix = url.origin + publicPath
      }
    } catch {
      // An invalid configuration leaves image URLs untouched.
    }
  }
  // Cloudflare media origin (#102): product images live at
  // <origin>/media/product-images/<path> there, under the same app paths.
  if (rawMediaUrl) {
    try {
      const url = new URL(rawMediaUrl)
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        mediaOrigin = url.origin
        mediaPublicPrefix = `${url.origin}/media/${PRODUCT_IMAGE_BUCKET}/`
      }
    } catch {
      // An invalid configuration leaves image URLs untouched.
    }
  }
}

// Catalog cards reuse the same sources across renders and navigation. Bound the
// cache so browsing or editing many products cannot retain every URL forever,
// but keep it above a full admin list's card and thumb URLs: a sweep larger
// than a FIFO cache misses on every lookup.
const imageUrlCache = new Map<string, string>()
const MAX_CACHED_IMAGE_URLS = 1024

/** The URL to serve for a stored Product image at one size; other URLs pass through. */
export function productImageUrl(source: string | undefined, size: ImageSize): string {
  if (!source) {
    return ''
  }
  refreshImageStorage(import.meta.env.VITE_PUBLIC_SUPABASE_URL, import.meta.env.VITE_MEDIA_ORIGIN)
  const key = `${size}:${source}`
  const cached = imageUrlCache.get(key)
  if (cached !== undefined) {
    return cached
  }
  const result = resolveProductImageUrl(source, size)
  if (imageUrlCache.size >= MAX_CACHED_IMAGE_URLS) {
    for (const oldest of imageUrlCache.keys()) {
      imageUrlCache.delete(oldest)
      break
    }
  }
  imageUrlCache.set(key, result)
  return result
}

/** The Product's first image at one size, or '' when it has none. */
export function primaryProductImage(
  product: { images?: ReadonlyArray<string> | null } | undefined,
  size: ImageSize,
): string {
  return productImageUrl(product?.images?.[0], size)
}

function resolveWithPrefix(source: string, prefix: string, size: ImageSize): string | null {
  if (!source.startsWith(prefix)) {
    return null
  }
  const tail = source.slice(prefix.length)
  if (needsUrlParsing.test(tail)) {
    return null
  }
  const query = tail.indexOf('?')
  const hash = tail.indexOf('#')
  const end = query === -1 ? hash : hash === -1 ? query : Math.min(query, hash)
  const path = end === -1 ? tail : tail.slice(0, end)
  const suffix = end === -1 ? '' : tail.slice(end)
  if (encodedLegacyPaths.has(path)) {
    return prefix + variantPath(path, size) + suffix
  }
  const hasEscapes = path.includes('%')
  if (!path.startsWith('.') && !path.includes('/.') && (!hasEscapes || !/%2e/i.test(path))) {
    const original = encodedOriginalOf(path, hasEscapes)
    return original ? prefix + variantPath(original, size) + suffix : source
  }
  return null
}

function resolveProductImageUrl(source: string, size: ImageSize): string {
  try {
    for (const prefix of [supabasePublicPrefix, mediaPublicPrefix]) {
      if (!prefix) {
        continue
      }
      const resolved = resolveWithPrefix(source, prefix, size)
      if (resolved !== null) {
        return resolved
      }
    }
    const url = new URL(source)
    const mediaPathPrefix = `/media/${PRODUCT_IMAGE_BUCKET}/`
    const basePath =
      url.origin === supabaseOrigin && url.pathname.startsWith(publicPath)
        ? publicPath
        : mediaOrigin && url.origin === mediaOrigin && url.pathname.startsWith(mediaPathPrefix)
          ? mediaPathPrefix
          : null
    if (!basePath) {
      return source
    }
    const encodedOriginal = matchEncodedOriginal(url.pathname.slice(basePath.length))
    if (!encodedOriginal) {
      return source
    }
    url.pathname = basePath + variantPath(encodedOriginal, size)
    return url.href
  } catch {
    return source
  }
}

function encodedOriginalOf(encodedPath: string, hasEscapes: boolean): string | null {
  if (!hasEscapes) {
    if (encodedPath.length > detailSuffix.length && encodedPath.endsWith(detailSuffix)) {
      return encodedPath.slice(0, -detailSuffix.length)
    }
    if (encodedPath.length > thumbSuffix.length && encodedPath.endsWith(thumbSuffix)) {
      return encodedPath.slice(0, -thumbSuffix.length)
    }
    if (encodedPath.length > cardSuffix.length && encodedPath.endsWith(cardSuffix)) {
      return encodedPath.slice(0, -cardSuffix.length)
    }
    return optimizedLegacyPaths.has(encodedPath) ? encodedPath : null
  }
  return matchEncodedOriginal(encodedPath)
}

function matchEncodedOriginal(encodedPath: string): string | null {
  const path = decodeURIComponent(encodedPath)
  // Match the decoded layout, then keep the original escaping in the result.
  return originalOfVariant(path) !== null
    ? originalOfVariant(encodedPath)
    : optimizedLegacyPaths.has(path)
      ? encodedPath
      : null
}

/**
 * Safari shows WebP but cannot write it: its canvas answers with a PNG. Only
 * then is the WebAssembly encoder downloaded.
 */
export async function encodeWebp(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  quality: number,
): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/webp', quality)
  })
  if (blob?.type === 'image/webp') {
    return blob
  }
  const { default: encode } = await import('@jsquash/webp/encode')
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  // The canvas takes 0 to 1; libwebp takes 0 to 100.
  const encoded = await encode(pixels, { quality: Math.round(quality * 100) })
  return new Blob([encoded], { type: 'image/webp' })
}

/** Decode, downscale and re-encode one variant. Runs in the browser (canvas). */
export async function resizeProductImage(file: File, size: ImageSize): Promise<Blob> {
  if (!isStaticImage(file)) {
    throw new Error(STATIC_IMAGE_REQUIRED)
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const scale = Math.min(1, MAX_PIXELS[size] / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('No se pudo procesar la imagen')
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await encodeWebp(canvas, context, WEBP_QUALITY[size])
  } finally {
    bitmap.close()
  }
}
