import type { SupabaseClient } from '@supabase/supabase-js'
import { DIRECT_VIDEO_FILE } from './video-source'
import {
  IMAGE_SIZES,
  PRODUCT_IMAGE_BUCKET,
  STATIC_IMAGE_REQUIRED,
  isStaticImage,
  originalOfVariant,
  resizeProductImage,
  variantPath,
} from './product-images'
import type { ImageSize } from './product-images'

export type MediaTarget =
  | { kind: 'product-image'; model: string }
  | { kind: 'product-content'; model: string }
  | { kind: 'product-video'; model: string }
  | { kind: 'site-video'; section: 'hero' | 'videos' }
  | { kind: 'client-logo'; clientId: string }
  | { kind: 'price-list-image' }

export interface MediaDestination {
  bucket: string
  path: string
  cacheControl: string
}

export type MediaObject = Pick<MediaDestination, 'bucket' | 'path'>

export const mediaObjectKey = ({ bucket, path }: MediaObject): string => `${bucket}/${path}`

export interface MediaStore {
  upload(bucket: string, path: string, file: File, cacheControl: string): Promise<string>
  remove(bucket: string, path: string): Promise<void>
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
export const HERO_VIDEO_RECOMMENDED_MB = 3
export const HERO_VIDEO_MAX_MB = 10
export const BYTES_PER_MB = 1_000_000

const MAX_CLIENT_LOGO_BYTES = 10 * 1024 * 1024

export function sanitizePathSegment(value: string, fallback = 'archivo'): string {
  const normalized = value
    .normalize('NFKD')
    .replaceAll(/[^a-zA-Z0-9._-]/g, '_')
    .replaceAll(/^_+|_+$/g, '')
  return normalized || fallback
}

function extensionOf(file: File, fallback: string): string {
  return (
    file.name
      .split('.')
      .pop()
      ?.toLowerCase()
      .replaceAll(/[^a-z0-9]/g, '') || fallback
  )
}

function logoExtension(file: File): string {
  if (file.type === 'image/png') {
    return 'png'
  }
  if (file.type === 'image/jpeg') {
    return 'jpg'
  }
  return 'webp'
}

export function validateMedia(target: MediaTarget, file: File): string | null {
  if (file.size === 0) {
    return 'El archivo está vacío.'
  }
  if (target.kind === 'client-logo') {
    if (!IMAGE_TYPES.has(file.type)) {
      return 'Usá una imagen PNG, JPG o WebP.'
    }
    if (file.size > MAX_CLIENT_LOGO_BYTES) {
      return 'Usá una imagen de hasta 10 MB.'
    }
    return null
  }
  if (target.kind === 'product-image' || target.kind === 'price-list-image') {
    return isStaticImage(file) ? null : STATIC_IMAGE_REQUIRED
  }
  if (target.kind === 'product-video' || target.kind === 'site-video') {
    if (!file.type.startsWith('video/') && !DIRECT_VIDEO_FILE.test(file.name)) {
      return 'Seleccioná un archivo de video válido.'
    }
  }
  if (
    target.kind === 'site-video' &&
    target.section === 'hero' &&
    file.size > HERO_VIDEO_MAX_MB * BYTES_PER_MB
  ) {
    return `Usá un video de hasta ${HERO_VIDEO_MAX_MB} MB para el hero.`
  }
  return null
}

export function mediaDestination(
  target: MediaTarget,
  file: File,
  id: string = crypto.randomUUID(),
): MediaDestination {
  const fileName = sanitizePathSegment(file.name)
  switch (target.kind) {
    case 'product-image':
      return {
        bucket: PRODUCT_IMAGE_BUCKET,
        path: `products/${sanitizePathSegment(target.model)}/${id}_${fileName}`,
        cacheControl: '31536000',
      }
    case 'product-content':
      return {
        bucket: 'product-content',
        path: `products/${sanitizePathSegment(target.model)}/content/${file.type.startsWith('image/') ? 'images' : 'documents'}/${id}_${fileName}`,
        cacheControl: '3600',
      }
    case 'product-video':
      return {
        bucket: 'product-videos',
        path: `products/${sanitizePathSegment(target.model)}/videos/${id}.${extensionOf(file, 'mp4')}`,
        cacheControl: '3600',
      }
    case 'site-video':
      return {
        bucket: 'product-videos',
        path: `site/${target.section}/${id}.${extensionOf(file, 'mp4')}`,
        cacheControl: '3600',
      }
    case 'client-logo':
      return {
        bucket: PRODUCT_IMAGE_BUCKET,
        path: `clients/${sanitizePathSegment(target.clientId)}/${id}.${logoExtension(file)}`,
        cacheControl: '3600',
      }
    case 'price-list-image':
      return {
        bucket: PRODUCT_IMAGE_BUCKET,
        path: `price-list/${id}.webp`,
        cacheControl: '31536000',
      }
  }
}

/**
 * Whether an object lives in a namespace this site uploads to (see
 * mediaDestination), so publication may retire it once nothing references it.
 * Anything else in the buckets was placed by hand and is never removed.
 */
export function isManagedMediaObject({ bucket, path }: MediaObject): boolean {
  if (path.startsWith('products/')) {
    return ['product-images', 'product-content', 'product-videos'].includes(bucket)
  }
  if (path.startsWith('site/')) {
    return bucket === 'product-videos'
  }
  if (path.startsWith('clients/')) {
    return bucket === PRODUCT_IMAGE_BUCKET
  }
  if (path.startsWith('price-list/')) {
    return bucket === PRODUCT_IMAGE_BUCKET
  }
  return false
}

export function contentTypeFor(file: File): string {
  if (file.name.toLowerCase().endsWith('.mp4')) {
    return 'video/mp4'
  }
  return file.type || 'application/octet-stream'
}

const PUBLIC_OBJECT_MARKER = '/storage/v1/object/public/'
const R2_MEDIA_BUCKETS = new Set(['product-images', 'product-videos', 'product-content'])
const R2_PUBLIC_PREFIX = '/media/'

/**
 * The storage objects behind one public media URL, in either public form:
 * Supabase Storage (`/storage/v1/object/public/<bucket>/<path>`) or the
 * Cloudflare Worker media origin (`/media/<bucket>/<path>`, #102). Product
 * images also own their optimized variants, including the original an
 * optimized URL came from (legacy uploads stored it; new uploads store
 * only the variants).
 */
export function mediaObjectPaths(url: string): Array<MediaObject> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return []
  }
  const markerAt = parsed.pathname.indexOf(PUBLIC_OBJECT_MARKER)
  const publicPathPattern =
    markerAt !== -1
      ? parsed.pathname.slice(markerAt + PUBLIC_OBJECT_MARKER.length)
      : parsed.pathname.startsWith(R2_PUBLIC_PREFIX)
        ? parsed.pathname.slice(R2_PUBLIC_PREFIX.length)
        : null
  if (publicPathPattern === null) {
    return []
  }
  let publicPath: string
  try {
    publicPath = decodeURIComponent(publicPathPattern)
  } catch {
    return []
  }
  const [bucket, ...segments] = publicPath.split('/')
  if (!bucket || segments.length === 0) {
    return []
  }
  if (markerAt === -1 && !R2_MEDIA_BUCKETS.has(bucket)) {
    return []
  }
  const path = segments.join('/')

  const original =
    originalOfVariant(path) ??
    (bucket === PRODUCT_IMAGE_BUCKET && path.startsWith('products/') ? path : null)
  if (!original) {
    return [{ bucket, path }]
  }

  return [
    { bucket, path: original },
    ...IMAGE_SIZES.map((size) => ({ bucket, path: variantPath(original, size) })),
  ]
}

/** Progress belongs to this editor session, never to persisted or published media. */
export function createMediaUploadSession(
  store: MediaStore,
  resize: (file: File, size: ImageSize) => Promise<Blob> = resizeProductImage,
  onAttempt?: (object: MediaObject) => void,
) {
  const files = new WeakMap<
    File,
    Map<
      string,
      {
        destination: MediaDestination
        completed: Map<string, string>
        pending?: Promise<string>
      }
    >
  >()

  return async (file: File, target: MediaTarget): Promise<string> => {
    const problem = validateMedia(target, file)
    if (problem) {
      throw new Error(problem)
    }
    const identity =
      'model' in target
        ? target.model
        : 'section' in target
          ? target.section
          : 'clientId' in target
            ? target.clientId
            : 'price-list'
    const key = `${target.kind}:${identity}`
    let targets = files.get(file)
    if (!targets) {
      targets = new Map()
      files.set(file, targets)
    }
    let progress = targets.get(key)
    if (!progress) {
      progress = { destination: mediaDestination(target, file), completed: new Map() }
      targets.set(key, progress)
    }
    if (progress.pending !== undefined) {
      return progress.pending
    }
    const { destination, completed } = progress
    const put = async (path: string, data: File) => {
      const existing = completed.get(path)
      if (existing) {
        return existing
      }
      onAttempt?.({ bucket: destination.bucket, path })
      const url = await store.upload(destination.bucket, path, data, destination.cacheControl)
      if (!url) {
        throw new Error('No se pudo subir el archivo. Volvé a intentar.')
      }
      completed.set(path, url)
      return url
    }
    const run = async () => {
      if (target.kind === 'price-list-image') {
        const existing = completed.get(destination.path)
        if (existing) {
          return existing
        }
        const resized = await resize(file, 'card')
        return put(destination.path, new File([resized], 'card.webp', { type: 'image/webp' }))
      }
      if (target.kind !== 'product-image') {
        return put(destination.path, file)
      }
      // Variants upload together, so detail can finish while another failed:
      // only skip the work once every variant is stored.
      const paths = IMAGE_SIZES.map((size) => variantPath(destination.path, size))
      const detailPath = variantPath(destination.path, 'detail')
      if (paths.every((path) => completed.has(path))) {
        const existing = completed.get(detailPath)
        if (existing) {
          return existing
        }
      }
      // Only the optimized variants are stored: the catalog never serves the
      // uploaded original, and keeping it would multiply Storage use ~20x.
      // The original path remains the key the variants hang off.
      // Decode before uploading, so unsupported images leave no upload behind.
      const variants = await Promise.all(IMAGE_SIZES.map((size) => resize(file, size)))
      // Upload the variants together; settle all of them before reporting a
      // failure so no attempt is still in flight when the editor cleans up.
      const uploads = await Promise.allSettled(
        IMAGE_SIZES.map((size, index) =>
          put(paths[index], new File([variants[index]], `${size}.webp`, { type: 'image/webp' })),
        ),
      )
      const failed = uploads.find((result) => result.status === 'rejected')
      if (failed) {
        throw failed.reason
      }
      const detail = uploads[IMAGE_SIZES.indexOf('detail')]
      if (detail.status !== 'fulfilled') {
        throw new Error('No se pudo subir el archivo. Volvé a intentar.')
      }
      return detail.value
    }
    progress.pending = run()
    try {
      return await progress.pending
    } finally {
      progress.pending = undefined
    }
  }
}

/**
 * Media writes through the Cloudflare Worker (#102): PUT/DELETE
 * `/media/<bucket>/<path>` on the public media origin, authorized with the
 * signed-in panel admin's access token. Public reads and URLs keep the
 * Supabase bucket names, so stored URLs only change origin.
 */
export type MediaFetch = (input: string, init?: RequestInit) => Promise<Response>

export function createR2MediaStore(
  origin: string,
  accessToken: () => Promise<string | null>,
  fetchImpl: MediaFetch = (input, init) => fetch(input, init),
): MediaStore {
  const base = origin.replace(/\/+$/, '')
  const urlFor = (bucket: string, path: string) =>
    `${base}/media/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`
  const authorized = async (): Promise<Record<string, string>> => {
    const token = await accessToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
  }
  return {
    async upload(bucket, path, file, cacheControl) {
      const response = await fetchImpl(urlFor(bucket, path), {
        method: 'PUT',
        headers: {
          ...(await authorized()),
          'Content-Type': contentTypeFor(file),
          'X-Cache-Control': cacheControl,
        },
        body: file,
      })
      if (!response.ok) {
        throw new Error(`No se pudo subir el archivo (${response.status}). Volvé a intentar.`)
      }
      return urlFor(bucket, path)
    },

    async remove(bucket, path) {
      const response = await fetchImpl(urlFor(bucket, path), {
        method: 'DELETE',
        headers: await authorized(),
      })
      if (!response.ok && response.status !== 404) {
        throw new Error(`No se pudo borrar el archivo (${response.status}).`)
      }
    },
  }
}

export function createSupabaseMediaStore(client: SupabaseClient): MediaStore {
  return {
    async upload(bucket, path, file, cacheControl) {
      const { error } = await client.storage.from(bucket).upload(path, file, {
        cacheControl,
        contentType: contentTypeFor(file),
        upsert: false,
      })
      if (error) {
        throw new Error(error.message)
      }

      const { data } = client.storage.from(bucket).getPublicUrl(path)
      return data.publicUrl
    },

    async remove(bucket, path) {
      const { error } = await client.storage.from(bucket).remove([path])
      if (error) {
        throw new Error(error.message)
      }
    },
  }
}
