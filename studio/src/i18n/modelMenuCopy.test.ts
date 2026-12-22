import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import { modelMenuCopy, translateModelMenu, useModelMenuT, type ModelMenuKey } from './modelMenuCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('model menu copy', () => {
  const zh = modelMenuCopy['zh-CN']
  const en = modelMenuCopy.en

  it('keeps zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as ModelMenuKey[]) {
      expect(en[key].trim().length, `empty en.${key}`).toBeGreaterThan(0)
      expect(zh[key].trim().length, `empty zh-CN.${key}`).toBeGreaterThan(0)
      expect(placeholders(zh[key]), `placeholder mismatch for ${key}`).toEqual(placeholders(en[key]))
    }
  })

  it('interpolates params and leaves unknown placeholders intact', () => {
    expect(translateModelMenu('en', 'useCustom', { id: 'm-2' })).toBe('Use “m-2”')
    expect(translateModelMenu('en', 'useCustomOn', { id: 'm-2' })).toBe('Use “m-2” on {provider}')
  })

  it('follows the active locale', () => {
    setStudioLocale('en')
    const { result } = renderHook(() => useModelMenuT())
    expect(result.current('historyShare')).toBe('Share and send')
    act(() => setStudioLocale('zh-CN'))
    expect(result.current('historyShare')).toBe('共享并发送')
  })
})
