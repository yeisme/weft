import { describe, expect, it } from 'vitest'
import { tagsAiCopy, translateTagsAi } from './tagsAiCopy'

describe('tagsAiCopy', () => {
  it('keeps zh-CN / en key parity with no empty strings', () => {
    const enKeys = Object.keys(tagsAiCopy.en).sort()
    const zhKeys = Object.keys(tagsAiCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(tagsAiCopy.en[key as keyof typeof tagsAiCopy.en].trim()).not.toBe('')
      expect(tagsAiCopy['zh-CN'][key as keyof (typeof tagsAiCopy)['zh-CN']].trim()).not.toBe('')
    }
  })

  it('describes the two-step apply confirmation in both locales', () => {
    expect(translateTagsAi('zh-CN', 'tagsAi.confirmApply')).toBe('确认应用')
    expect(translateTagsAi('en', 'tagsAi.confirmBack')).toBe('Back to edit')
    expect(
      translateTagsAi('en', 'tagsAi.confirmBody', { groups: 1, merges: 1, assets: 0 }),
    ).toContain('Creates 1 groups')
  })
})
