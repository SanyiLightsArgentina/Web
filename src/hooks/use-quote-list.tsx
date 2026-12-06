import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'

type QuoteListContextValue = {
  items: Array<string>
  has: (model: string) => boolean
  add: (model: string) => void
  remove: (model: string) => void
  toggle: (model: string) => void
  clear: () => void
}

const QuoteListContext = createContext<QuoteListContextValue | undefined>(undefined)

const STORAGE_KEY = 'quote_list_models'

function readStoredItems(): Array<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export const QuoteListProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<Array<string>>(readStoredItems)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      // Storage may be unavailable in private browsing modes.
    }
  }, [items])

  const api = useMemo<QuoteListContextValue>(() => {
    const membership = new Set(items)
    return {
      items,
      has: (model: string) => membership.has(model),
      add: (model: string) => setItems((prev) => (prev.includes(model) ? prev : [...prev, model])),
      remove: (model: string) => setItems((prev) => prev.filter((m) => m !== model)),
      toggle: (model: string) =>
        setItems((prev) =>
          prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model],
        ),
      clear: () => setItems([]),
    }
  }, [items])

  return <QuoteListContext.Provider value={api}>{children}</QuoteListContext.Provider>
}

export const useQuoteList = (): QuoteListContextValue => {
  const ctx = useContext(QuoteListContext)
  if (!ctx) {
    throw new Error('useQuoteList must be used within a QuoteListProvider')
  }
  return ctx
}
