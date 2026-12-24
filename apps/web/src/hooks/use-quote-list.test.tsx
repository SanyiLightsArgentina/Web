import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'bun:test'
import { QuoteListProvider, useQuoteList } from './use-quote-list'

it('restores saved quote items and tracks exact Product model membership across updates', () => {
  localStorage.setItem('quote_list_models', JSON.stringify(['SPL 800', 'SPL 800', 'B']))
  const { result } = renderHook(useQuoteList, { wrapper: QuoteListProvider })

  expect(result.current.items).toEqual(['SPL 800', 'SPL 800', 'B'])
  expect(result.current.has('SPL 800')).toBe(true)
  expect(result.current.has('SPL%20800')).toBe(false)

  act(() => {
    result.current.remove('SPL 800')
    result.current.add('C')
    result.current.toggle('B')
  })
  expect(result.current.has('SPL 800')).toBe(false)
  expect(result.current.has('B')).toBe(false)
  expect(result.current.has('C')).toBe(true)
  expect(result.current.items).toEqual(['C'])

  act(() => result.current.clear())
  expect(result.current.has('C')).toBe(false)
})
