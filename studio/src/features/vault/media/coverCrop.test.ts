import { describe, expect, it } from 'vitest'
import type { BlobDTO } from '../../../api/types.gen'
import { coverCrop } from './mediaKind'

const asset = (media_kind: BlobDTO['media_kind'], mime: string) => ({ blob: { sha256: 'a', size: 1, mime, media_kind, created_at: '' } })

describe('how a cover fills a small frame', () => {
  it('keeps the head of a page and the middle of a picture', () => {
    expect(coverCrop(asset('document', 'application/pdf'))).toContain('object-top')
    expect(coverCrop(asset('image', 'image/jpeg'))).not.toContain('object-top')
    expect(coverCrop(asset('video', 'video/mp4'))).not.toContain('object-top')
  })
})
