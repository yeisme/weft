import { describe, expect, it } from 'vitest'
import { formats } from '../formats/registry'
import { familyName } from './formatCopy'

describe('names of the file families', () => {
  it('has one in both languages for every family that a search can ask for', () => {
    // Film and sound share their names with the media kinds; `other` is what nobody can name.
    const known = new Set(Object.values(formats).map((f) => f.family).filter((id) => !['video', 'audio', 'other'].includes(id)))
    expect(known.size).toBeGreaterThan(10)
    for (const id of known) {
      expect(familyName(id, 'zh-CN'), id).toMatch(/[\u4e00-\u9fff]/)
      expect(familyName(id, 'en'), id).toMatch(/^[A-Z0-9]/)
    }
    expect(familyName('nothing', 'en')).toBeUndefined()
  })
})
