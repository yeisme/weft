import { describe, expect, it } from 'vitest'
import {
  formatM13SpatialCopy,
  M13_SPATIAL_EN,
  M13_SPATIAL_ZH_CN,
  type M13SpatialCopyKey,
} from './m13SpatialCopy'

describe('m13SpatialCopy i18n dictionary parity', () => {
  it('maintains 100% key parity between zh-CN and en with non-empty values', () => {
    const enKeys = Object.keys(M13_SPATIAL_EN).sort()
    const zhKeys = Object.keys(M13_SPATIAL_ZH_CN).sort()
    expect(zhKeys).toEqual(enKeys)

    for (const key of enKeys as M13SpatialCopyKey[]) {
      expect(M13_SPATIAL_EN[key].trim().length, `EN missing value for ${key}`).toBeGreaterThan(0)
      expect(M13_SPATIAL_ZH_CN[key].trim().length, `ZH missing value for ${key}`).toBeGreaterThan(0)
    }
  })

  it('interpolates template placeholders cleanly in both locales', () => {
    expect(
      formatM13SpatialCopy('zh-CN', 'zoom.pxTooltip', { px: 236, density: '标准卡片' }),
    ).toBe('236px · 标准卡片')
    expect(
      formatM13SpatialCopy('en', 'zoom.pxTooltip', { px: 140, density: 'Compact sheet' }),
    ).toBe('140px · Compact sheet')
    expect(formatM13SpatialCopy('zh-CN', 'research.unreadCount', { count: 3 })).toBe('3 份没读')
    expect(formatM13SpatialCopy('en', 'filter.activeCount', { count: 2 })).toBe('2 active')
    expect(
      formatM13SpatialCopy('zh-CN', 'canvas.boardHydratedToast', { name: '瑞士排版', count: 5 }),
    ).toBe('已为「瑞士排版」话题画布生成 5 张卡片')
    expect(
      formatM13SpatialCopy('en', 'canvas.exportProjectToast', { title: 'Swiss Kit', count: 4 }),
    ).toBe('Created the document “Swiss Kit” with 4 linked assets')
    expect(formatM13SpatialCopy('zh-CN', 'canvas.autoLayoutToast', { count: 6 })).toBe(
      '已整理 6 张卡片排版',
    )
    expect(
      formatM13SpatialCopy('en', 'canvas.searchMatchRatio', { current: 2, total: 5 }),
    ).toBe('2 / 5')
  })

  it('preserves matching placeholder variables between zh-CN and en', () => {
    const placeholderRe = /\{(\w+)\}/g
    for (const key of Object.keys(M13_SPATIAL_EN) as M13SpatialCopyKey[]) {
      const enVars = Array.from(M13_SPATIAL_EN[key].matchAll(placeholderRe), (m) => m[1]).sort()
      const zhVars = Array.from(M13_SPATIAL_ZH_CN[key].matchAll(placeholderRe), (m) => m[1]).sort()
      expect(zhVars, `Placeholder mismatch for ${key}`).toEqual(enVars)
    }
  })
})
