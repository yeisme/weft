import type { AssetDTO } from '../../../api/types.gen'
import { describe, expect, it } from 'vitest'
import { objectKind, objectRatio } from './objectKind'

const file = (format: string, extra: Partial<AssetDTO['blob']> = {}, asset: Partial<AssetDTO> = {}): AssetDTO => ({
  id: format,
  original_name: `sample.${format}`,
  blob: { format, mime: 'application/octet-stream', media_kind: 'document', preview: 'ready', ...extra },
  ...asset,
} as AssetDTO)

describe('object kinds', () => {
  it('turns one real file from every family into its wall object', () => {
    const cases: Array<[string, AssetDTO, string]> = [
      ['photo', file('png', { mime: 'image/png', media_kind: 'image' }), 'print'],
      ['vector', file('svg', { mime: 'image/svg+xml', media_kind: 'image' }), 'drawing'],
      ['design', file('psd', { mime: 'image/vnd.adobe.photoshop', media_kind: 'image' }), 'acetate'],
      ['video', file('mp4', { mime: 'video/mp4', media_kind: 'video' }), 'film'],
      ['audio', file('mp3', { mime: 'audio/mpeg', media_kind: 'audio' }), 'sleeve'],
      ['font', file('ttf', { mime: 'font/ttf' }), 'specimen'],
      ['model', file('glb', { mime: 'model/gltf-binary' }), 'turntable'],
      ['book', file('pdf', { mime: 'application/pdf' }), 'booklet'],
      ['slides', file('pptx', { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), 'slides'],
      ['sheet with grid', file('xlsx', { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', facts: { grid: [['a', 'b']] } }), 'ledger'],
      ['sheet without grid', file('csv', { mime: 'text/csv' }), 'sheet'],
      ['code', file('code', { mime: 'text/plain' }), 'code'],
      ['unknown file', file('other', { mime: 'application/octet-stream' }), 'box'],
    ]

    for (const [family, asset, kind] of cases) expect(objectKind(asset), family).toBe(kind)
  })

  it('uses clipping, paper, and box according to links, text, and preview', () => {
    expect(objectKind(file('md', { mime: 'text/markdown' }, { source_url: 'https://example.com/post' }))).toBe('clipping')
    expect(objectKind(file('md', { mime: 'text/markdown' }, { source_url: 'https://example.com/post', display_url: 'https://img.example/post.png' }))).toBe('clipping')
    expect(objectKind(file('md', { mime: 'text/markdown' }, { note: 'Short note' }))).toBe('card')
    expect(objectKind(file('md', { mime: 'text/markdown' }, { note: 'A'.repeat(100) }))).toBe('sheet')
    expect(objectKind(file('other', { mime: 'image/png', preview: 'none' }))).toBe('box')
  })

  it('keeps object ratios inside the promises of their material', () => {
    expect(objectRatio(file('png', { width: 10000, height: 1 }), 'print')).toBeLessThanOrEqual(3.6)
    expect(objectRatio(file('svg'), 'drawing')).toBeGreaterThanOrEqual(0.7)
    expect(objectRatio(file('md', {}, { note: 'A'.repeat(5000) }), 'sheet')).toBeLessThanOrEqual(1.02)
    expect(objectRatio(file('md', {}, { note: 'tiny' }), 'clipping')).toBeGreaterThanOrEqual(0.82)
    expect(objectRatio(file('ttf'), 'specimen')).toBe(1.4)
  })
})
