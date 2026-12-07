import { describe, expect, it, vi } from 'bun:test'
import {
  createProductMediaPublishing,
  productMedia,
  ProductMediaUploadError,
  resolveProductMedia,
} from './product-media'
import { createMediaPublication } from './media-publication'

describe('Resolving Product media drafts', () => {
  it('resolves mixed media URLs and pending files in field order without mutating the draft', async () => {
    const file = new File(['image'], 'lamp.png', { type: 'image/png' })
    const draft = productMedia()
    draft.images = [
      { type: 'url', value: 'existing' },
      { type: 'file', value: file },
    ]
    const upload = vi.fn().mockResolvedValue('uploaded')
    expect(await resolveProductMedia(draft, 'Lamp', upload)).toEqual({
      images: ['existing', 'uploaded'],
      contents: [],
      videos: [],
    })
    expect(upload).toHaveBeenCalledWith(file, { kind: 'product-image', model: 'Lamp' })
    expect(draft.images[1]).toEqual({ type: 'file', value: file })
  })

  it('keeps pending files intact when an upload fails so the admin can retry', async () => {
    const draft = productMedia()
    const file = new File(['video'], 'lamp.mp4')
    draft.videos = [{ type: 'file', value: file }]
    await expect(
      resolveProductMedia(draft, 'Lamp', vi.fn().mockRejectedValue(new Error('offline'))),
    ).rejects.toThrow('offline')
    expect(draft.videos[0].value).toBe(file)
    await expect(resolveProductMedia(draft, 'Lamp', vi.fn().mockResolvedValue(''))).rejects.toThrow(
      'No se pudo subir',
    )
  })

  it('limits concurrent file uploads while preserving the original draft order', async () => {
    const draft = productMedia()
    draft.images = [
      { type: 'url', value: 'existing' },
      ...['a', 'b', 'c'].map((name) => ({
        type: 'file' as const,
        value: new File([name], `${name}.png`, { type: 'image/png' }),
      })),
    ]
    draft.contents = [{ type: 'file', value: new File(['pdf'], 'd.pdf') }]
    let active = 0
    let peak = 0
    const delays = new Map([
      ['a.png', 15],
      ['b.png', 1],
      ['c.png', 5],
      ['d.pdf', 1],
    ])
    const upload = vi.fn(async (file: File) => {
      peak = Math.max(peak, ++active)
      await new Promise((resolve) => {
        setTimeout(resolve, delays.get(file.name) ?? 0)
      })
      active -= 1
      return `uploaded-${file.name}`
    })
    expect(await resolveProductMedia(draft, 'Lamp', upload)).toEqual({
      images: ['existing', 'uploaded-a.png', 'uploaded-b.png', 'uploaded-c.png'],
      contents: ['uploaded-d.pdf'],
      videos: [],
    })
    expect(peak).toBe(2)
  })

  it('stops queuing new uploads after an error and reports the earliest failure in draft order', async () => {
    const draft = productMedia()
    draft.images = ['a', 'b', 'c', 'd'].map((name) => ({
      type: 'file' as const,
      value: new File([name], `${name}.png`, { type: 'image/png' }),
    }))
    const settled: Array<string> = []
    const upload = vi.fn(async (file: File) => {
      // b fails first; a is still in flight and fails later.
      await new Promise((resolve) => {
        setTimeout(resolve, file.name === 'a.png' ? 10 : 1)
      })
      settled.push(file.name)
      throw new Error(`failed ${file.name}`)
    })
    await expect(resolveProductMedia(draft, 'Lamp', upload)).rejects.toThrow('failed a.png')
    expect(upload.mock.calls.map(([file]) => file.name)).toEqual(['a.png', 'b.png'])
    expect(settled).toEqual(['b.png', 'a.png'])
  })

  it('rejects blank media URLs before uploading any pending files', async () => {
    const draft = productMedia()
    draft.images = [
      { type: 'file', value: new File(['image'], 'lamp.png', { type: 'image/png' }) },
      { type: 'url', value: '' },
    ]
    const upload = vi.fn().mockResolvedValue('uploaded')
    await expect(resolveProductMedia(draft, 'Lamp', upload)).rejects.toThrow('No se pudo subir')
    expect(upload).not.toHaveBeenCalled()
  })
})

const origin = 'https://project.supabase.co'
const url = (bucket: string, path: string) => `${origin}/storage/v1/object/public/${bucket}/${path}`
const details = { model: 'Lamp', description: 'Light', category_id: 1, new: false }

function publishing() {
  const store = {
    upload: vi.fn(async (bucket: string, path: string) => url(bucket, path)),
    remove: vi.fn(async (_bucket: string, _path: string) => {}),
  }
  const references = vi.fn(async (): Promise<Array<string>> => [])
  const resize = vi.fn(async () => new Blob(['resized'], { type: 'image/webp' }))
  return {
    store,
    references,
    media: createProductMediaPublishing(createMediaPublication(store, origin, references, resize)),
  }
}

describe('Publishing and cleaning up Product media', () => {
  it('resumes a partial image upload on retry, publishes once, and keeps all uploaded variants', async () => {
    const { store, media } = publishing()
    const draft = productMedia()
    draft.images = [{ type: 'file', value: new File(['image'], 'lamp.png', { type: 'image/png' }) }]
    const upload = store.upload.getMockImplementation()
    if (!upload) {
      throw new Error('missing upload mock implementation')
    }
    store.upload.mockImplementation(async (bucket, path) => {
      if (path.endsWith('card.webp') && store.upload.mock.calls.length === 2) {
        throw new Error('offline')
      }
      return upload(bucket, path)
    })
    const write = vi.fn(async () => {})
    const edit = media.start()

    await expect(edit.publish(details, draft, write)).rejects.toBeInstanceOf(
      ProductMediaUploadError,
    )
    expect(write).not.toHaveBeenCalled()
    await edit.publish(details, draft, write)

    expect(store.upload).toHaveBeenCalledTimes(4)
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith({
      ...details,
      images: [expect.stringMatching(/detail\.webp$/)],
      contents: [],
      videos: [],
    })
    expect(store.remove).not.toHaveBeenCalled()
  })

  it('keeps newly uploaded media on cancel if a rejected Product save actually committed', async () => {
    const { store, media, references } = publishing()
    const draft = productMedia()
    draft.contents = ['kept.pdf', 'unused.pdf'].map((name) => ({
      type: 'file',
      value: new File(['pdf'], name),
    }))
    const edit = media.start()
    await expect(
      edit.publish(details, draft, async (saved) => {
        // The request reported failure even though another Product now references this object.
        const [shared] = saved.contents ?? []
        references.mockResolvedValueOnce([`${shared}?shared=1`])
        throw new Error('lost response')
      }),
    ).rejects.toThrow('lost response')

    expect(store.remove).not.toHaveBeenCalled()
    await edit.discard()
    expect(references).toHaveBeenCalledOnce()
    expect(store.remove).toHaveBeenCalledTimes(1)
    expect(store.remove).toHaveBeenCalledWith(
      'product-content',
      expect.stringMatching(/unused\.pdf$/),
    )
  })

  it('removes partially uploaded files when the Product editor is cancelled', async () => {
    const { store, media, references } = publishing()
    const draft = productMedia()
    draft.contents = ['first.pdf', 'second.pdf'].map((name) => ({
      type: 'file',
      value: new File(['pdf'], name),
    }))
    const write = vi.fn()
    store.upload.mockImplementationOnce(async (bucket, path) => url(bucket, path))
    store.upload.mockRejectedValueOnce(new Error('offline'))
    const edit = media.start()

    await expect(edit.publish(details, draft, write)).rejects.toThrow('offline')
    await edit.discard()

    expect(write).not.toHaveBeenCalled()
    expect(references).not.toHaveBeenCalled()
    expect(store.remove.mock.calls.map(([, path]) => path)).toEqual([
      expect.stringMatching(/first\.pdf$/),
      expect.stringMatching(/second\.pdf$/),
    ])
  })

  it('keeps staged uploads when neither the save outcome nor published references can be verified', async () => {
    const { store, media, references } = publishing()
    const draft = productMedia()
    draft.contents = [{ type: 'file', value: new File(['pdf'], 'manual.pdf') }]
    const edit = media.start()
    await expect(
      edit.publish(details, draft, async () => {
        throw new Error('offline')
      }),
    ).rejects.toThrow('offline')
    references.mockRejectedValueOnce(new Error('offline'))

    await edit.discard()
    expect(store.remove).not.toHaveBeenCalled()
  })

  it('keeps shared image variants intact and treats a committed Product edit as saved even if cleanup fails', async () => {
    const { store, media, references } = publishing()
    const original = url('product-images', 'products/Lamp/image.png')
    const previous = {
      ...details,
      id: 1,
      images: [original + '/optimized-v1/detail.webp'],
      contents: [
        url('product-content', 'products/Lamp/manual.pdf'),
        url('product-content', 'products/Lamp/remote.pdf').replace(origin, 'https://other.example'),
      ],
    }
    const write = vi.fn(async () => {})
    references.mockResolvedValueOnce([original])
    store.remove.mockRejectedValueOnce(new Error('offline'))

    await expect(
      media.start(previous).publish(details, productMedia(), write),
    ).resolves.toBeUndefined()
    expect(write).toHaveBeenCalledOnce()
    expect(store.remove).toHaveBeenCalledTimes(1)
    expect(store.remove).toHaveBeenCalledWith('product-content', 'products/Lamp/manual.pdf')
  })

  it('deletes unreferenced Product media only after the Product is deleted', async () => {
    const { store, media } = publishing()
    const previous = {
      ...details,
      id: 1,
      contents: [url('product-content', 'products/Lamp/manual.pdf')],
    }
    const write = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined)

    await expect(media.remove(previous, write)).rejects.toThrow('offline')
    expect(store.remove).not.toHaveBeenCalled()
    await media.remove(previous, write)
    expect(store.remove).toHaveBeenCalledTimes(1)
    expect(store.remove).toHaveBeenCalledWith('product-content', 'products/Lamp/manual.pdf')
  })
})
