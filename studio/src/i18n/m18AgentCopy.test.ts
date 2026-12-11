import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import { m18AgentCopy, translateAgentCopy, useAgentT, type M18AgentKey } from './m18AgentCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M18 Lane 6 agent & shortcuts copy', () => {
  const zh = m18AgentCopy['zh-CN']
  const en = m18AgentCopy.en

  it('keeps zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(15)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M18AgentKey[]) {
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
    expect(translateAgentCopy('zh-CN', 'applySelected', { selected: 2, total: 3 })).toBe('应用所选（2/3）')
    expect(translateAgentCopy('en', 'applySelected', { selected: 2, total: 3 })).toBe('Apply selected (2/3)')
    expect(translateAgentCopy('fr' as never, 'beforeLabel')).toBe('Before')
  })

  it('useAgentT follows studio locale with stable function identity per locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useAgentT())
    const first = result.current
    expect(first('sectionGlobal')).toBe('Global')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('sectionGlobal')).toBe('全局')
  })
})
