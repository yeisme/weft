import { describe, expect, it } from 'vitest'
import {
  formatLibraryCraftCopy,
  LIBRARY_CRAFT_EN,
  LIBRARY_CRAFT_ZH_CN,
  localizeMediaBadge,
  type LibraryCraftCopyKey,
} from './libraryCraftCopy'

function extractPlaceholders(str: string): string[] {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
}

describe('libraryCraftCopy zh-CN / en dictionary parity & localized media badges', () => {
  it('maintains 100% key and placeholder parity between EN and ZH_CN', () => {
    const enKeys = Object.keys(LIBRARY_CRAFT_EN).sort() as LibraryCraftCopyKey[]
    const zhKeys = Object.keys(LIBRARY_CRAFT_ZH_CN).sort() as LibraryCraftCopyKey[]

    expect(zhKeys).toEqual(enKeys)

    for (const key of enKeys) {
      expect(LIBRARY_CRAFT_EN[key].trim().length, `empty EN key ${key}`).toBeGreaterThan(0)
      expect(LIBRARY_CRAFT_ZH_CN[key].trim().length, `empty ZH key ${key}`).toBeGreaterThan(0)
      expect(
        extractPlaceholders(LIBRARY_CRAFT_ZH_CN[key]),
        `placeholder mismatch for ${key}`,
      ).toEqual(extractPlaceholders(LIBRARY_CRAFT_EN[key]))
    }
  })

  it('interpolates parameters cleanly in both locales', () => {
    expect(
      formatLibraryCraftCopy('zh-CN', 'tags.dragMergeOverlay', { target: 'design' }),
    ).toBe('松开合并至 #design')
    expect(
      formatLibraryCraftCopy('en', 'tags.dragMergeOverlay', { target: 'design' }),
    ).toBe('Drop to merge into #design')
  })

  it('localizes every media kind without leaking raw uppercase English enums in zh-CN', () => {
    expect(localizeMediaBadge('zh-CN', 'image')).toBe('图片')
    expect(localizeMediaBadge('zh-CN', 'video')).toBe('视频')
    expect(localizeMediaBadge('zh-CN', 'audio')).toBe('音频')
    expect(localizeMediaBadge('zh-CN', 'interactive')).toBe('交互')
    expect(localizeMediaBadge('zh-CN', 'document')).toBe('文档')
    expect(localizeMediaBadge('zh-CN', 'document', true)).toBe('代码')

    expect(localizeMediaBadge('en', 'image')).toBe('Image')
    expect(localizeMediaBadge('en', 'video')).toBe('Video')
    expect(localizeMediaBadge('en', 'audio')).toBe('Audio')
    expect(localizeMediaBadge('en', 'interactive')).toBe('HTML')
    expect(localizeMediaBadge('en', 'document')).toBe('Doc')
    expect(localizeMediaBadge('en', 'document', true)).toBe('Code')
  })
})
