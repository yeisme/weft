import type { AssetDTO } from '../../../api/types.gen'
import { afterEach, describe, expect, it } from 'vitest'
import { cssUrl, objectPicture, paperTint, vars, viewUrl } from './objectMedia'

const asset = (extra: Partial<AssetDTO['blob']> = {}): AssetDTO => ({
  id: 'asset/one',
  blob: { mime: 'image/png', media_kind: 'image', ...extra },
  thumb_url: '/thumb',
  preview_url: '/preview',
} as AssetDTO)

describe('object media addresses', () => {
  afterEach(() => { Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 }) })

  it('uses the small address until the object needs the larger preview', () => {
    expect(objectPicture(asset(), 100)).toBe('/thumb')
    expect(objectPicture(asset(), 301)).toBe('/preview')
    Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 2 })
    expect(objectPicture(asset({ preview_width: 1000, preview_height: 500 }), 151)).toBe('/preview')
  })

  it('uses an extra view only when the file declares it', () => {
    expect(viewUrl(asset({ facts: { views: ['strip'] } }), 'strip')).toContain('variant=strip')
    expect(viewUrl(asset({ facts: { views: ['strip'] } }), 'turntable')).toBe('')
  })

  it('escapes CSS addresses, preserves custom properties, and gives a stable paper tint', () => {
    expect(cssUrl('a"b')).toBe('url("a%22b")')
    expect(vars({ '--h': '100px' })).toEqual({ '--h': '100px' })
    expect(paperTint('same')).toBe(paperTint('same'))
    expect(paperTint('same')).not.toBe(paperTint('different'))
  })
})
