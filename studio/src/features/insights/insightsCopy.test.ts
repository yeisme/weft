import { describe, expect, it } from 'vitest'
import { insightsCopy, translateInsightsCopy } from './insightsCopy'

describe('insightsCopy', () => {
  it('keeps zh-CN / en key parity with no empty strings', () => {
    const enKeys = Object.keys(insightsCopy.en).sort()
    const zhKeys = Object.keys(insightsCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(insightsCopy.en[key as keyof typeof insightsCopy.en].trim()).not.toBe('')
      expect(insightsCopy['zh-CN'][key as keyof (typeof insightsCopy)['zh-CN']].trim()).not.toBe('')
    }
  })

  it('labels the ordered narrative sections', () => {
    expect(translateInsightsCopy('zh-CN', 'insightsCopy.trendTitle')).toBe('近 30 天趋势')
    expect(translateInsightsCopy('en', 'insightsCopy.relationsTitle')).toBe('Content relationships')
    expect(translateInsightsCopy('de' as never, 'insightsCopy.kpiTitle')).toBe('Key metrics')
  })
})
