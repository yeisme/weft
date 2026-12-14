import { describe, expect, it } from 'vitest'
import { searchCopy, translateSearchCopy } from './searchCopy'

describe('searchCopy', () => {
  it('keeps zh-CN / en key parity with no empty strings', () => {
    const enKeys = Object.keys(searchCopy.en).sort()
    const zhKeys = Object.keys(searchCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(searchCopy.en[key as keyof typeof searchCopy.en].trim()).not.toBe('')
      expect(searchCopy['zh-CN'][key as keyof (typeof searchCopy)['zh-CN']].trim()).not.toBe('')
    }
  })

  it('resolves the typed empty/error states in both locales', () => {
    expect(translateSearchCopy('zh-CN', 'searchCopy.errorTitle')).toBe('搜索失败')
    expect(translateSearchCopy('en', 'searchCopy.noResultsBody')).toContain('filters')
    expect(translateSearchCopy('de' as never, 'searchCopy.retry')).toBe('Retry')
  })
})
