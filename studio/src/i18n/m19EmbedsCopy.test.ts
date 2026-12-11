import { describe, expect, it } from 'vitest'
import { embedsCopy, translateEmbeds, type EmbedsKey } from './m19EmbedsCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('M19 Wave 2A embeds copy', () => {
  const keys = Object.keys(embedsCopy.en) as EmbedsKey[]

  it('has the same keys, no blanks and the same placeholders in zh-CN and en', () => {
    expect(Object.keys(embedsCopy['zh-CN']).sort()).toEqual([...keys].sort())
    for (const key of keys) {
      expect(embedsCopy.en[key].trim(), `en ${key}`).not.toBe('')
      expect(embedsCopy['zh-CN'][key].trim(), `zh-CN ${key}`).not.toBe('')
      expect(placeholders(embedsCopy['zh-CN'][key]), `placeholders ${key}`).toEqual(placeholders(embedsCopy.en[key]))
    }
  })

  it('is genuinely translated: every zh-CN string is Chinese except a short list of format names', () => {
    const FORMAT_NAMES = new Set<EmbedsKey>(['svg.badge'])
    for (const key of keys) {
      if (FORMAT_NAMES.has(key)) continue
      expect(embedsCopy['zh-CN'][key], key).toMatch(/\p{Script=Han}/u)
      expect(embedsCopy['zh-CN'][key], key).not.toBe(embedsCopy.en[key])
    }
  })

  it('interpolates and leaves unknown placeholders visible rather than swallowing them', () => {
    expect(translateEmbeds('en', 'svg.sanitized', { count: 3 })).toBe('Removed 3 unsafe part(s)')
    expect(translateEmbeds('en', 'svg.sanitized')).toBe('Removed {count} unsafe part(s)')
    expect(translateEmbeds('en', 'video.speedOption', { rate: 1.25 })).toBe('Play at 1.25×')
  })
})
