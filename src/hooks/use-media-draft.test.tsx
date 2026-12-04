import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import type { MediaTarget } from '@/lib/media'
import { backendWrapper } from '@/test/backend'
import { useMediaDraft } from './use-media-draft'
import { useToast } from './use-toast'

const image = () => new File(['img'], 'logo.png', { type: 'image/png' })
const target: MediaTarget = { kind: 'client-logo', clientId: '1' }

function draftSession() {
  const upload = vi.fn(async (_file: File, _target: MediaTarget) => 'https://example.test/logo.png')
  const publish = vi.fn(
    async (_previousUrls: ReadonlyArray<string>, write: () => Promise<ReadonlyArray<string>>) => {
      await write()
    },
  )
  const discard = vi.fn(async () => {})
  const start = vi.fn(() => ({ upload, publish, discard }))
  return { start, upload, publish, discard }
}

describe('useMediaDraft', () => {
  it('counts concurrent uploads until each settles', async () => {
    const { start, upload } = draftSession()
    const pending: Array<() => void> = []
    upload.mockImplementation(async () => {
      await new Promise<void>((resolve) => {
        pending.push(resolve)
      })
      return 'https://example.test/logo.png'
    })
    const { result } = renderHook(() => useMediaDraft(), {
      wrapper: backendWrapper({ media: { start } }),
    })

    let first!: Promise<string | undefined>
    let second!: Promise<string | undefined>
    act(() => {
      first = result.current.upload(image(), target)
      second = result.current.upload(image(), target)
    })
    expect(result.current.isUploading).toBe(true)

    await act(async () => {
      pending[0]()
      await first
    })
    expect(result.current.isUploading).toBe(true)

    await act(async () => {
      pending[1]()
      await second
    })
    expect(result.current.isUploading).toBe(false)
  })

  it('reports upload failures as a toast and returns no URL', async () => {
    const { start, upload } = draftSession()
    upload.mockRejectedValueOnce(new Error('El archivo está vacío.'))
    const { result } = renderHook(() => ({ draft: useMediaDraft(), toasts: useToast().toasts }), {
      wrapper: backendWrapper({ media: { start } }),
    })

    let url: string | undefined
    await act(async () => {
      url = await result.current.draft.upload(image(), target, 'No se pudo subir el logo')
    })

    expect(url).toBeUndefined()
    expect(result.current.toasts[0]).toMatchObject({
      title: 'No se pudo subir el logo',
      description: 'El archivo está vacío.',
      variant: 'destructive',
    })
    expect(result.current.draft.isUploading).toBe(false)
  })

  it('runs one publish at a time and ignores the second submit', async () => {
    const { start, publish } = draftSession()
    let release!: () => void
    const write = vi.fn(
      () =>
        new Promise<ReadonlyArray<string>>((resolve) => {
          release = () => resolve([])
        }),
    )
    publish.mockImplementation(async (_previousUrls, run) => {
      await run()
    })
    const { result } = renderHook(() => useMediaDraft(), {
      wrapper: backendWrapper({ media: { start } }),
    })

    let first!: Promise<boolean>
    let second!: Promise<boolean>
    act(() => {
      first = result.current.publish([], write)
      second = result.current.publish([], write)
    })
    expect(result.current.isPublishing).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)

    await act(async () => {
      release()
      expect(await first).toBe(true)
      expect(await second).toBe(false)
    })
    expect(result.current.isPublishing).toBe(false)
  })

  it('releases staged uploads when the editor closes', () => {
    const { start, discard } = draftSession()
    const { unmount } = renderHook(() => useMediaDraft(), {
      wrapper: backendWrapper({ media: { start } }),
    })

    unmount()

    expect(discard).toHaveBeenCalledOnce()
  })
})
