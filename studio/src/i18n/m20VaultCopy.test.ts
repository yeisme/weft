import { describe, expect, it } from 'vitest'
import { m20VaultCopy, translateM20Vault, type M20VaultKey } from './m20VaultCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('M20 Lane 2 Vault copy', () => {
  const keys = Object.keys(m20VaultCopy.en) as M20VaultKey[]

  it('has the same keys, no blanks, and matching placeholders in zh-CN and en', () => {
    expect(Object.keys(m20VaultCopy['zh-CN']).sort()).toEqual([...keys].sort())
    for (const key of keys) {
      expect(m20VaultCopy.en[key].trim(), `en ${key}`).not.toBe('')
      expect(m20VaultCopy['zh-CN'][key].trim(), `zh-CN ${key}`).not.toBe('')
      expect(placeholders(m20VaultCopy['zh-CN'][key]), `placeholders ${key}`).toEqual(
        placeholders(m20VaultCopy.en[key]),
      )
    }
  })

  it('has genuine Chinese translations for every zh-CN key', () => {
    for (const key of keys) {
      expect(m20VaultCopy['zh-CN'][key], key).toMatch(/\p{Script=Han}/u)
      expect(m20VaultCopy['zh-CN'][key], key).not.toBe(m20VaultCopy.en[key])
    }
  })

  it('interpolates variables and preserves unknown placeholders', () => {
    expect(translateM20Vault('en', 'zip.exporting', { done: 2, total: 5 })).toBe('Packing 2/5…')
    expect(translateM20Vault('zh-CN', 'zip.exporting', { done: 2, total: 5 })).toBe('正在打包 2/5…')
    expect(translateM20Vault('en', 'zip.exportDone')).toBe('Exported {count} assets to ZIP')
  })
})
