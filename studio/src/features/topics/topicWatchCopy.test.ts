import { describe, expect, it } from 'vitest'
import { topicWatchCopy, translateTopicWatch } from './topicWatchCopy'

describe('topicWatchCopy', () => {
  it('keeps zh-CN / en key parity with no empty strings', () => {
    const enKeys = Object.keys(topicWatchCopy.en).sort()
    const zhKeys = Object.keys(topicWatchCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(topicWatchCopy.en[key as keyof typeof topicWatchCopy.en].trim()).not.toBe('')
      expect(
        topicWatchCopy['zh-CN'][key as keyof (typeof topicWatchCopy)['zh-CN']].trim(),
      ).not.toBe('')
    }
  })

  it('covers all four research-watch states in both locales', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const key of [
        'topicWatch.running',
        'topicWatch.paused',
        'topicWatch.failed',
        'topicWatch.needsAttention',
      ] as const) {
        expect(translateTopicWatch(locale, key).length).toBeGreaterThan(0)
      }
    }
  })

  it('interpolates the aria label parameter', () => {
    expect(translateTopicWatch('zh-CN', 'topicWatch.aria', { label: '正在调研' })).toBe(
      '定期调研：正在调研',
    )
    expect(translateTopicWatch('en', 'topicWatch.aria', { label: 'Paused' })).toBe(
      'Scheduled research: Paused',
    )
  })

  it('falls back to the en dictionary for unknown locales', () => {
    expect(translateTopicWatch('de' as never, 'topicWatch.paused')).toBe('Research is paused')
  })
})
