import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import { m18CraftCopy, translateCraft, useCraftT, type M18CraftKey } from './m18CraftCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M18 shared craft copy', () => {
  const zh = m18CraftCopy['zh-CN']
  const en = m18CraftCopy.en

  it('keeps zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(15)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M18CraftKey[]) {
      expect(en[key].trim().length, `empty en.${key}`).toBeGreaterThan(0)
      expect(zh[key].trim().length, `empty zh-CN.${key}`).toBeGreaterThan(0)
      expect(placeholders(zh[key]), `placeholder mismatch for ${key}`).toEqual(
        placeholders(en[key]),
      )
    }
  })

  it('does not leak CJK characters into the English dictionary', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(/[\u4e00-\u9fff]/.test(value), `CJK in en.${key}`).toBe(false)
    }
  })

  it('interpolates parameters and falls back to English for unknown locales', () => {
    expect(translateCraft('zh-CN', 'copiedValue', { value: '#ab5a4a' })).toBe('已复制 #ab5a4a')
    expect(translateCraft('en', 'copiedValue', { value: '#ab5a4a' })).toBe('Copied #ab5a4a')
    expect(translateCraft('en', 'shortcutHint')).toBe('Shortcut {keys}')
    expect(translateCraft('fr' as never, 'loading')).toBe('Loading…')
  })

  it('useCraftT follows studio locale with stable function identity per locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useCraftT())
    const first = result.current
    expect(first('clearFilters')).toBe('Clear filters')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('clearFilters')).toBe('清除条件')
  })
})
