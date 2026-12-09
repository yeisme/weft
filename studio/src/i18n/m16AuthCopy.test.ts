import { describe, expect, it } from 'vitest'
import { authCopy } from './m16AuthCopy'

describe('M16 auth copy', () => {
  it('keeps the bilingual dictionaries at 100% key parity', () => {
    const zhKeys = Object.keys(authCopy['zh-CN']).sort()
    const enKeys = Object.keys(authCopy.en).sort()
    expect(zhKeys).toEqual(enKeys)
    expect(zhKeys.length).toBeGreaterThan(50)
  })
})
