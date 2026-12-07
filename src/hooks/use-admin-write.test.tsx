import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { AdminWriteProvider, useAdminWrite } from './use-admin-write'

function makeWrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AdminWriteProvider>{children}</AdminWriteProvider>
    </QueryClientProvider>
  )
}

describe('Coordinating admin saves', () => {
  it('refreshes affected data and records the save timestamp when an admin write succeeds', async () => {
    const client = new QueryClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
    const { result } = renderHook(() => useAdminWrite(), { wrapper: makeWrapper(client) })

    let outcome: unknown
    await act(async () => {
      outcome = await result.current.tryRun('price-link', 'Enlace creado', async () => 'tok_1')
    })

    expect(outcome).toEqual({ ok: true, value: 'tok_1' })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['price-list-links'] })
    expect(result.current.lastSaved).toBeInstanceOf(Date)
    expect(result.current.isSaving).toBe(false)
  })

  it('handles failed saves gracefully and ignores duplicate submissions while saving', async () => {
    const client = new QueryClient()
    const { result } = renderHook(() => useAdminWrite(), { wrapper: makeWrapper(client) })

    let failOutcome: unknown
    await act(async () => {
      failOutcome = await result.current.tryRun('price-link', 'Enlace creado', async () => {
        throw new Error('falló')
      })
    })
    expect(failOutcome).toEqual({ ok: false })

    let release!: () => void
    const pending = new Promise<string>((resolve) => {
      release = () => resolve('done')
    })
    const action = vi.fn(() => pending)

    let first!: Promise<unknown>
    let second!: Promise<unknown>
    act(() => {
      first = result.current.tryRun('price-link', 'Ok', action)
      second = result.current.tryRun('price-link', 'Ok', action)
    })

    expect(await second).toEqual({ ok: false })
    expect(action).toHaveBeenCalledOnce()

    await act(async () => {
      release()
      expect(await first).toEqual({ ok: true, value: 'done' })
    })
  })

  it('marks the panel as saving during an exclusive action and forwards its error to the caller', async () => {
    const client = new QueryClient()
    const { result } = renderHook(() => useAdminWrite(), { wrapper: makeWrapper(client) })
    const failure = new Error('falló')
    let released!: () => void
    const pending = new Promise<never>((_resolve, reject) => {
      released = () => reject(failure)
    })

    let outcome!: Promise<unknown>
    act(() => {
      outcome = result.current.serialize(() => pending)
    })
    expect(result.current.isSaving).toBe(true)

    await act(async () => {
      released()
      expect(await outcome).toEqual({ ok: false, error: failure })
    })
    expect(result.current.isSaving).toBe(false)
  })
})
