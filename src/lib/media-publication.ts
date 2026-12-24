import { isManagedMediaObject } from '@sanyi/core/media'
import type { MediaObject } from '@sanyi/core/media'
import { createMediaUploadSession, mediaObjectKey } from './media'
import type { MediaStore, MediaTarget } from './media'
import { IMAGE_SIZES, PRODUCT_IMAGE_BUCKET, originalOfVariant, variantPath } from './product-images'

const PUBLIC_OBJECT_MARKER = '/storage/v1/object/public/'
// These paths require WHATWG URL normalization before decoding the storage key.
const PATH_NEEDS_NORMALIZATION = /[^a-zA-Z0-9_./%~-]|(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i

function publicObjectPath(url: string, origin: string, prefix: string | null): string | null {
  if (prefix && url.startsWith(prefix)) {
    const suffix = url.indexOf('?', prefix.length)
    const hash = url.indexOf('#', prefix.length)
    const end = Math.min(suffix === -1 ? url.length : suffix, hash === -1 ? url.length : hash)
    const path = url.slice(prefix.length, end)
    if (!PATH_NEEDS_NORMALIZATION.test(path)) {
      return path
    }
  }
  // Cloudflare media form (#102): <media origin>/media/<bucket>/<path>.
  const mediaPrefix = `${origin}/media/`
  if (url.startsWith(mediaPrefix)) {
    const suffix = url.indexOf('?', mediaPrefix.length)
    const hash = url.indexOf('#', mediaPrefix.length)
    const end = Math.min(suffix === -1 ? url.length : suffix, hash === -1 ? url.length : hash)
    const path = url.slice(mediaPrefix.length, end)
    if (!PATH_NEEDS_NORMALIZATION.test(path)) {
      return path
    }
  }
  if (!url.includes(':')) {
    return null
  }
  try {
    const parsed = new URL(url)
    if (parsed.origin !== origin) {
      return null
    }
    const pathname = parsed.pathname
    const markerAt = pathname.indexOf(PUBLIC_OBJECT_MARKER)
    if (markerAt !== -1) {
      return pathname.slice(markerAt + PUBLIC_OBJECT_MARKER.length)
    }
    return pathname.startsWith('/media/') ? pathname.slice('/media/'.length) : null
  } catch {
    return null
  }
}

function addManagedObject(objects: Map<string, MediaObject>, bucket: string, path: string) {
  const object = { bucket, path }
  if (isManagedMediaObject(object)) {
    objects.set(mediaObjectKey(object), object)
  }
}

/**
 * Lifetime of uploaded media for any owner (a Product, a Site section, a Price list).
 * Uploads are staged until a write publishes them; whatever the write stops
 * referencing, and whatever was uploaded but never published, is retired once
 * nothing else in the catalog references it.
 */
export interface MediaPublication {
  start: () => MediaPublicationSession
  /** Retire an owner's media after `write` removes the owner. */
  remove: (previousUrls: ReadonlyArray<string>, write: () => Promise<void>) => Promise<void>
}

export interface MediaPublicationSession {
  upload: (file: File, target: MediaTarget) => Promise<string>
  /**
   * Run `write`, which resolves to the media URLs the owner now references,
   * then retire what `previousUrls` referenced and the write dropped, plus
   * staged uploads it did not use. Cleanup failures never fail the publish.
   */
  publish: (
    previousUrls: ReadonlyArray<string>,
    write: () => Promise<ReadonlyArray<string>>,
  ) => Promise<void>
  /** Release staged uploads; call when the editor is abandoned. */
  discard: () => Promise<void>
}

export function createMediaPublication(
  store: MediaStore,
  storageOrigin: string,
  readReferencedUrls: () => Promise<ReadonlyArray<string>>,
  resize?: Parameters<typeof createMediaUploadSession>[1],
): MediaPublication {
  let storagePublicPrefix: string | null = null
  try {
    const parsed = new URL(storageOrigin)
    if (
      parsed.origin === storageOrigin &&
      (parsed.protocol === 'https:' || parsed.protocol === 'http:')
    ) {
      storagePublicPrefix = storageOrigin + PUBLIC_OBJECT_MARKER
    }
  } catch {
    // Noncanonical origins still use the same origin comparison as before.
  }

  function managedObjects(urls: ReadonlyArray<string>, candidates?: ReadonlySet<string>) {
    const objects = new Map<string, MediaObject>()
    for (const url of urls) {
      let publicPath = publicObjectPath(url, storageOrigin, storagePublicPrefix)
      if (publicPath === null) {
        continue
      }
      if (publicPath.includes('%')) {
        try {
          publicPath = decodeURIComponent(publicPath)
        } catch {
          continue
        }
      }
      const separator = publicPath.indexOf('/')
      if (separator <= 0) {
        continue
      }
      const bucket = publicPath.slice(0, separator)
      const path = publicPath.slice(separator + 1)
      const original =
        (path.endsWith('.webp') ? originalOfVariant(path) : null) ??
        (bucket === PRODUCT_IMAGE_BUCKET && path.startsWith('products/') ? path : null)
      if (candidates && !candidates.has(`${bucket}/${original ?? path}`)) {
        continue
      }
      if (original === null) {
        addManagedObject(objects, bucket, path)
      } else {
        addManagedObject(objects, bucket, original)
        for (const size of IMAGE_SIZES) {
          addManagedObject(objects, bucket, variantPath(original, size))
        }
      }
    }
    return objects
  }

  async function finish(
    before: ReadonlyArray<string>,
    after: ReadonlyArray<string>,
    staged?: Map<string, MediaObject>,
    ambiguousWrite = false,
  ) {
    const retained = new Set(managedObjects(after).keys())
    const retired = Array.from(managedObjects(before)).filter(([key]) => !retained.has(key))
    let references: Map<string, MediaObject> | null = null
    if (retired.length || (ambiguousWrite && staged?.size)) {
      try {
        const referencedUrls = await readReferencedUrls()
        // Only families that could be removed need to be retained.
        const candidates = new Set<string>()
        for (const [key, { bucket, path }] of [...retired, ...(staged ?? [])]) {
          candidates.add(key)
          const original = originalOfVariant(path)
          if (original !== null) {
            candidates.add(`${bucket}/${original}`)
          }
        }
        references = managedObjects(referencedUrls, candidates)
      } catch {
        references = null
      }
    }
    for (const key of references?.keys() ?? []) {
      retained.add(key)
    }

    // A failed response can follow a successful write. Protect published URLs if
    // we cannot establish what the catalog currently references.
    const removable = new Map(references ? retired : [])
    if (staged && (!ambiguousWrite || references)) {
      for (const [key, object] of staged) {
        removable.set(key, object)
      }
      staged.clear()
    }
    await Promise.allSettled(
      Array.from(removable)
        .filter(([key]) => !retained.has(key))
        .map(async ([, { bucket, path }]) => store.remove(bucket, path)),
    )
  }

  return {
    start() {
      const staged = new Map<string, MediaObject>()
      const rawUpload = createMediaUploadSession(store, resize, (object) =>
        staged.set(mediaObjectKey(object), object),
      )
      const inFlight = new Set<Promise<unknown>>()
      let ambiguousWrite = false

      const track = <T>(work: Promise<T>): Promise<T> => {
        inFlight.add(work)
        const settled = work.finally(() => {
          inFlight.delete(work)
        })
        // Prevent unhandled rejection on the cleanup tracker; callers await `work`.
        settled.catch(() => undefined)
        return work
      }

      return {
        upload(file, target) {
          return track(rawUpload(file, target))
        },
        publish(previousUrls, write) {
          return track(
            (async () => {
              let after: ReadonlyArray<string>
              try {
                after = await write()
              } catch (error) {
                ambiguousWrite = true
                throw error
              }
              await finish(previousUrls, after, staged, ambiguousWrite)
            })(),
          )
        },
        async discard() {
          // Wait for any in-flight uploads (including resizing) and publish to settle
          // so we neither delete a file about to be committed nor miss a late upload.
          while (inFlight.size > 0) {
            await Promise.allSettled(Array.from(inFlight))
          }
          await finish([], [], staged, ambiguousWrite)
        },
      }
    },
    async remove(previousUrls, write) {
      await write()
      await finish(previousUrls, [])
    },
  }
}
