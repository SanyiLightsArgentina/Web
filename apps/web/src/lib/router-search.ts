/**
 * Query strings keep the spelling browsers and existing links use (`+` for
 * spaces, same key order), so every old URL keeps working byte for byte.
 */
export function parseSearch(searchStr: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(searchStr))
}

export function stringifySearch(search: Record<string, string | undefined>): string {
  const query = toSearchParams(search).toString()
  return query ? `?${query}` : ''
}

export function searchText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function toSearchParams(search: Record<string, string | undefined>): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === 'string') {
      params.set(key, value)
    }
  }
  return params
}
