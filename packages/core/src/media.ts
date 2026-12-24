const MEDIA_BUCKETS: ReadonlySet<string> = new Set([
  'product-images',
  'product-videos',
  'product-content',
])
export const isMediaBucket = (bucket: string): boolean => MEDIA_BUCKETS.has(bucket)

/** One stored file: its public URL is `/media/<bucket>/<path>`. */
export interface MediaObject {
  bucket: string
  path: string
}

/**
 * Whether an object lives in a namespace this site uploads to (see
 * mediaDestination), so publication may retire it once nothing references it.
 * Anything else in the buckets was placed by hand and is never removed.
 */
export function isManagedMediaObject({ bucket, path }: MediaObject): boolean {
  if (path.startsWith('products/')) {
    return isMediaBucket(bucket)
  }
  if (path.startsWith('site/')) {
    return bucket === 'product-videos'
  }
  if (path.startsWith('clients/')) {
    return bucket === 'product-images'
  }
  if (path.startsWith('price-list/')) {
    return bucket === 'product-images'
  }
  return false
}
