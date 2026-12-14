import { describe, expect, it } from 'vitest'
import { tagMergeCopy, translateTagMerge } from './tagMergeCopy'

describe('tagMergeCopy', () => {
  it('keeps zh-CN / en key parity with no empty strings', () => {
    const enKeys = Object.keys(tagMergeCopy.en).sort()
    const zhKeys = Object.keys(tagMergeCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(tagMergeCopy.en[key as keyof typeof tagMergeCopy.en].trim()).not.toBe('')
      expect(tagMergeCopy['zh-CN'][key as keyof (typeof tagMergeCopy)['zh-CN']].trim()).not.toBe('')
    }
  })

  it('interpolates the merge summary', () => {
    expect(
      translateTagMerge('zh-CN', 'tagMerge.body', { sources: '#designs', target: 'design' }),
    ).toContain('合并到 #design')
    expect(
      translateTagMerge('en', 'tagMerge.body', { sources: '#designs', target: 'design' }),
    ).toContain('into #design')
  })
})
