import { describe, expect, it } from 'vitest'
import {
  formatMdBuildCopy,
  MD_BUILD_EN,
  MD_BUILD_ZH_CN,
  type MdBuildCopyKey,
} from './mdBuildCopy'

function extractPlaceholders(str: string): string[] {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
}

describe('mdBuildCopy zh-CN / en dictionary parity', () => {
  it('maintains 100% key and placeholder parity between EN and ZH_CN', () => {
    const enKeys = Object.keys(MD_BUILD_EN).sort() as MdBuildCopyKey[]
    const zhKeys = Object.keys(MD_BUILD_ZH_CN).sort() as MdBuildCopyKey[]

    expect(zhKeys).toEqual(enKeys)

    for (const key of enKeys) {
      expect(MD_BUILD_EN[key].trim().length, `empty EN key ${key}`).toBeGreaterThan(0)
      expect(MD_BUILD_ZH_CN[key].trim().length, `empty ZH key ${key}`).toBeGreaterThan(0)
      expect(
        extractPlaceholders(MD_BUILD_ZH_CN[key]),
        `placeholder mismatch for ${key}`,
      ).toEqual(extractPlaceholders(MD_BUILD_EN[key]))
    }
  })

  it('interpolates parameters cleanly in both locales', () => {
    expect(formatMdBuildCopy('zh-CN', 'build.syncTasksSuccess', { count: 4 })).toBe(
      '已同步 4 条清单至任务中心',
    )
    expect(formatMdBuildCopy('en', 'build.syncTasksSuccess', { count: 4 })).toBe(
      'Synced 4 checklist items to Tasks',
    )
    expect(formatMdBuildCopy('zh-CN', 'chip.openTag', { tag: '排版' })).toBe(
      '按 #排版 筛选素材',
    )
    expect(formatMdBuildCopy('en', 'chip.openTag', { tag: 'grid' })).toBe(
      'Filter library by #grid',
    )
  })
})
