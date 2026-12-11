import { describe, expect, it } from 'vitest'
import {
  formatM20EditorCopy,
  M20_EDITOR_EN,
  M20_EDITOR_ZH_CN,
  type M20EditorCopyKey,
} from './m20EditorCopy'

function extractPlaceholders(str: string): string[] {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
}

describe('m20EditorCopy zh-CN / en dictionary parity', () => {
  it('maintains 100% key and placeholder parity between EN and ZH_CN', () => {
    const enKeys = Object.keys(M20_EDITOR_EN).sort() as M20EditorCopyKey[]
    const zhKeys = Object.keys(M20_EDITOR_ZH_CN).sort() as M20EditorCopyKey[]

    expect(zhKeys).toEqual(enKeys)

    for (const key of enKeys) {
      expect(M20_EDITOR_EN[key].trim().length, `empty EN key ${key}`).toBeGreaterThan(0)
      expect(M20_EDITOR_ZH_CN[key].trim().length, `empty ZH key ${key}`).toBeGreaterThan(0)
      expect(
        extractPlaceholders(M20_EDITOR_ZH_CN[key]),
        `placeholder mismatch for ${key}`,
      ).toEqual(extractPlaceholders(M20_EDITOR_EN[key]))
    }
  })

  it('interpolates parameters cleanly in both locales', () => {
    expect(formatM20EditorCopy('zh-CN', 'find.replacedCount', { count: 3 })).toBe('已替换 3 处')
    expect(formatM20EditorCopy('en', 'find.replacedCount', { count: 3 })).toBe('Replaced 3 matches')
    expect(formatM20EditorCopy('zh-CN', 'outline.tasksProgress', { done: 2, total: 5 })).toBe('2/5 任务')
    expect(formatM20EditorCopy('en', 'outline.tasksProgress', { done: 2, total: 5 })).toBe('2/5 tasks')
  })
})
