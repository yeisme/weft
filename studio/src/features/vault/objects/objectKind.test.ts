import type { AssetDTO } from '../../../api/types.gen'
import { describe, expect, it } from 'vitest'
import { objectKind, objectRatio, objectText } from './objectKind'

const file = (format: string, extra: Partial<AssetDTO['blob']> = {}, asset: Partial<AssetDTO> = {}): AssetDTO => ({
  id: format,
  original_name: `sample.${format}`,
  blob: { format, mime: 'application/octet-stream', media_kind: 'document', preview: 'ready', ...extra },
  ...asset,
} as AssetDTO)

describe('object kinds', () => {
  it('turns one real file from every family into its wall object', () => {
    const cases: Array<[string, AssetDTO, string]> = [
      ['photo', file('png', { mime: 'image/png', media_kind: 'image' }), 'photo'],
      ['vector', file('svg', { mime: 'image/svg+xml', media_kind: 'image' }), 'vector'],
      ['design', file('psd', { mime: 'image/vnd.adobe.photoshop', media_kind: 'image' }), 'design'],
      ['video', file('mp4', { mime: 'video/mp4', media_kind: 'video' }), 'video'],
      ['audio', file('mp3', { mime: 'audio/mpeg', media_kind: 'audio' }), 'audio'],
      ['font', file('ttf', { mime: 'font/ttf' }), 'font'],
      ['model', file('glb', { mime: 'model/gltf-binary' }), 'model'],
      ['book', file('pdf', { mime: 'application/pdf' }), 'book'],
      ['slides', file('pptx', { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), 'slides'],
      ['sheet with grid', file('xlsx', { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', facts: { grid: [['a', 'b']] } }), 'table'],
      ['sheet without grid', file('csv', { mime: 'text/csv' }), 'note'],
      ['code', file('code', { mime: 'text/plain' }), 'code'],
      ['unknown file', file('other', { mime: 'application/octet-stream' }), 'file'],
    ]

    for (const [family, asset, kind] of cases) expect(objectKind(asset), family).toBe(kind)
  })

  it('uses links and text according to the current wall materials', () => {
    expect(objectKind(file('md', { mime: 'text/markdown' }, { source_url: 'https://example.com/post' }))).toBe('link')
    expect(objectKind(file('md', { mime: 'text/markdown' }, { source_url: 'https://example.com/post', display_url: 'https://img.example/post.png' }))).toBe('link')
    expect(objectKind(file('md', { mime: 'text/markdown' }, { note: 'Short note' }))).toBe('quote')
    expect(objectKind(file('md', { mime: 'text/markdown' }, { note: 'A'.repeat(100) }))).toBe('note')
    expect(objectKind(file('other', { mime: 'image/png', preview: 'none' }))).toBe('file')
  })

  it('shows of a page what a visitor reads, and never its source', () => {
    const page = (excerpt: string, summary = '') => file('html', { mime: 'text/html', media_kind: 'interactive' }, { excerpt, summary })
    expect(objectText(page('<!doctype html><html><head><style>body{margin:0;padding:24px'))).toBe('')
    expect(objectText(page('<!doctype html><html><head><style>body{margin:0;padding:24px', '一张可以调颜色的样张'))).toBe('一张可以调颜色的样张')
    expect(objectText(page('<body><h1>Warm paper</h1><p>Twelve columns.</p>'))).toBe('Warm paper · Twelve columns.')
    expect(objectText(file('md', { mime: 'text/markdown' }, { excerpt: 'a < b' }))).toBe('a < b')
  })

  it('keeps object ratios inside the promises of their material', () => {
    expect(objectRatio(file('png', { width: 10000, height: 1 }), 'photo')).toBeLessThanOrEqual(3.6)
    expect(objectRatio(file('svg'), 'vector')).toBeGreaterThanOrEqual(0.7)
    expect(objectRatio(file('md', {}, { note: 'A'.repeat(5000) }), 'note')).toBeLessThanOrEqual(1.2)
    expect(objectRatio(file('md', {}, { note: 'tiny' }), 'link')).toBeGreaterThanOrEqual(1)
    expect(objectRatio(file('ttf'), 'font')).toBe(1.4)
  })
})
