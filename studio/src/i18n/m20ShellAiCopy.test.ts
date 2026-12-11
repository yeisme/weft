import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import {
  m20ShellAiCopy,
  translateM20ShellAi,
  useM20ShellAiT,
  type M20ShellAiKey,
} from './m20ShellAiCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M20 Lane 4 shell/music/ai/monetize/sync copy', () => {
  const zh = m20ShellAiCopy['zh-CN']
  const en = m20ShellAiCopy.en

  it('keeps zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(60)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M20ShellAiKey[]) {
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
    expect(translateM20ShellAi('zh-CN', 'budgetTokens', { tokens: 120 })).toBe('约 120 tok')
    expect(translateM20ShellAi('en', 'budgetTokens', { tokens: 120 })).toBe('~120 tok')
    expect(translateM20ShellAi('fr' as never, 'eqTitle')).toBe('Equalizer')
  })

  it('useM20ShellAiT follows studio locale with stable function identity per locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useM20ShellAiT())
    const first = result.current
    expect(first('pomodoroTitle')).toBe('Focus Timer')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('pomodoroTitle')).toBe('专注计时')
  })
})
