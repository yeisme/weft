import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import {
  m18SpacesCopy,
  translateM18Spaces,
  useM18SpacesT,
  type M18SpacesKey,
} from './m18SpacesCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M18 spaces copy (Lane 5)', () => {
  const zh = m18SpacesCopy['zh-CN']
  const en = m18SpacesCopy.en

  it('keeps the zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M18SpacesKey[]) {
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
    expect(translateM18Spaces('zh-CN', 'nodesRemovedToast', { count: 3 })).toBe('从画布上拿走了 3 张卡片')
    expect(translateM18Spaces('en', 'nodesRemovedToast', { count: 3 })).toBe('Took 3 cards off the board')
    expect(translateM18Spaces('fr' as never, 'zoomIslandAria')).toBe('Zoom & minimap')
  })

  it('useM18SpacesT follows the studio locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useM18SpacesT())
    const first = result.current
    expect(first('heatmapTitle')).toBe('Last 30 days')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('heatmapTitle')).toBe('近 30 天活跃')
  })
})
