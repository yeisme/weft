import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import { m18ShellCopy, translateShell, useShellT, type M18ShellKey } from './m18ShellCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M18 shell copy', () => {
  const zh = m18ShellCopy['zh-CN']
  const en = m18ShellCopy.en

  it('keeps zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(40)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M18ShellKey[]) {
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
    expect(translateShell('zh-CN', 'queryTimingMs', { ms: '0.42' })).toBe('本次查询 0.42 ms')
    expect(translateShell('en', 'queryTimingMs', { ms: '0.42' })).toBe('Query took 0.42 ms')
    expect(translateShell('fr' as never, 'displayTitle')).toBe('Display')
  })

  it('useShellT follows studio locale with stable function identity per locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useShellT())
    const first = result.current
    expect(first('toastDismiss')).toBe('Dismiss notification')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('toastDismiss')).toBe('关闭通知')
  })
})
