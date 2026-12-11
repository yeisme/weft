import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import {
  m18MusicCopy,
  translateM18Music,
  useM18MusicT,
  type M18MusicKey,
} from './m18MusicCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M18 music copy', () => {
  const zh = m18MusicCopy['zh-CN']
  const en = m18MusicCopy.en

  it('keeps the zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThan(25)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M18MusicKey[]) {
      expect(en[key].trim().length, `empty en.${key}`).toBeGreaterThan(0)
      expect(zh[key].trim().length, `empty zh-CN.${key}`).toBeGreaterThan(0)
      expect(placeholders(zh[key]), `placeholder mismatch for ${key}`).toEqual(
        placeholders(en[key]),
      )
    }
  })

  it('does not let CJK leak into the English dictionary', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(/[\u4e00-\u9fff]/.test(value), `CJK in en.${key}`).toBe(false)
    }
  })

  it('interpolates params and falls back to English for unknown locales', () => {
    expect(translateM18Music('zh-CN', 'sleepRemaining', { minutes: 15 })).toBe('还剩 15 分钟')
    expect(translateM18Music('en', 'sleepRemaining', { minutes: 15 })).toBe('15 min left')
    expect(translateM18Music('fr' as never, 'listenNow')).toBe('Listen Now')
  })

  it('useM18MusicT follows the studio locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useM18MusicT())
    const first = result.current
    expect(first('vinyl')).toBe('Vinyl')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('vinyl')).toBe('黑胶')
  })
})
