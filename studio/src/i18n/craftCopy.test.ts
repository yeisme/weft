import { describe, expect, it } from 'vitest'
import {
  buildGumroadXListingMarkdown,
  buildTierSummaryLine,
} from '../features/monetize/monetizeCopy'
import { CRAFT_EN, CRAFT_ZH_CN, formatCraftCopy, type CraftCopyKey } from './craftCopy'

function extractPlaceholders(str: string): string[] {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
}

describe('craftCopy zh-CN / en dictionary parity & localization', () => {
  it('maintains 100% key and placeholder parity between CRAFT_EN and CRAFT_ZH_CN', () => {
    const enKeys = Object.keys(CRAFT_EN).sort() as CraftCopyKey[]
    const zhKeys = Object.keys(CRAFT_ZH_CN).sort() as CraftCopyKey[]

    expect(zhKeys).toEqual(enKeys)

    for (const key of enKeys) {
      expect(CRAFT_EN[key].trim().length, `empty EN key ${key}`).toBeGreaterThan(0)
      expect(CRAFT_ZH_CN[key].trim().length, `empty ZH key ${key}`).toBeGreaterThan(0)
      expect(
        extractPlaceholders(CRAFT_ZH_CN[key]),
        `placeholder mismatch for ${key}`,
      ).toEqual(extractPlaceholders(CRAFT_EN[key]))
    }
  })

  it('interpolates parameters cleanly in both locales', () => {
    expect(formatCraftCopy('zh-CN', 'bilingual.translatedTokens', { count: 4 })).toBe(
      '已翻译 · 无损保留 4 处代码与引用',
    )
    expect(formatCraftCopy('en', 'bilingual.translatedTokens', { count: 4 })).toBe(
      'Translated · 4 code & ref tokens preserved',
    )
    expect(formatCraftCopy('zh-CN', 'monetize.readyRatio', { done: 4, total: 5 })).toBe(
      '4/5 就绪',
    )
    expect(formatCraftCopy('en', 'monetize.readyRatio', { done: 4, total: 5 })).toBe('4/5 ready')
    expect(formatCraftCopy('zh-CN', 'build.switcherCount', { count: 3 })).toBe('3 个项目')
    expect(formatCraftCopy('en', 'build.switcherCount', { count: 3 })).toBe('3 projects')
    expect(
      formatCraftCopy('zh-CN', 'charts.velocityCumCount', { date: '2026-12-07', count: 28 }),
    ).toBe('2026-12-07 · 累计 28')
    expect(
      formatCraftCopy('en', 'charts.velocityCumCount', { date: '2026-12-07', count: 28 }),
    ).toBe('2026-12-07 · 28 total')
  })

  it('localizes monetize tier summary & listing markdown without English leaks in zh-CN', () => {
    const sampleProject = {
      id: 'prj_zh',
      slug: 'editorial-kit',
      title: '暖纸排版套件',
      summary: '面向桌面创作工具的排版与图表合集',
      stage: 'monetized' as const,
      markdown_doc: '# 使用说明',
      license_tier: 'commercial' as const,
      price_cents: 4900,
      currency: 'USD',
      sales_count: 1,
      revenue_cents: 4900,
      export_count: 2,
      revision: 1,
      created_at: '',
      updated_at: '',
    }

    const zhTier = buildTierSummaryLine(sampleProject, 'zh-CN')
    expect(zhTier).toBe('个人版 $25 · 商用版 $49 · 团队版 $123')
    expect(zhTier).not.toContain('Personal')
    expect(zhTier).not.toContain('Commercial')

    const zhListing = buildGumroadXListingMarkdown(sampleProject, 'zh-CN')
    expect(zhListing).toContain('## 内容清单')
    expect(zhListing).toContain('## 授权与定价')
    expect(zhListing).not.toContain('What You Get')
    expect(zhListing).not.toContain('Just shipped')
  })
})
