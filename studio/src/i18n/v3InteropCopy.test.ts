import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import { translateV3Interop, useV3InteropT, v3InteropCopy, type V3InteropKey } from './v3InteropCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('V3 interop copy (zh-CN / en)', () => {
  const zh = v3InteropCopy['zh-CN']
  const en = v3InteropCopy.en

  it('keeps 100% key parity, no empty strings and identical placeholders', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    for (const key of Object.keys(en) as V3InteropKey[]) {
      expect(en[key].trim().length, `empty en.${key}`).toBeGreaterThan(0)
      expect(zh[key].trim().length, `empty zh-CN.${key}`).toBeGreaterThan(0)
      expect(placeholders(zh[key]), `placeholder mismatch for ${key}`).toEqual(placeholders(en[key]))
    }
  })

  it('keeps CJK out of English and the AI-slop / drama vocabulary out of both', () => {
    const banned = /\b(drama|storyboard|promptrepo|subject_kit)\b|剧本|分镜|短剧|定妆|模板市场/i
    const slop = /赋能|全链路|一站式|无缝协同|解锁创意|自动为您/
    for (const key of Object.keys(en) as V3InteropKey[]) {
      expect(/[\u4e00-\u9fff]/.test(en[key]), `CJK in en.${key}`).toBe(false)
      expect(banned.test(en[key]) || banned.test(zh[key]), `banned word in ${key}`).toBe(false)
      expect(slop.test(zh[key]), `slop in zh-CN.${key}`).toBe(false)
    }
  })

  it('interpolates parameters and follows the active locale', () => {
    expect(translateV3Interop('en', 'connect.kicker', { count: 14 })).toBe('Host connect · 14 MCP hosts')
    expect(translateV3Interop('zh-CN', 'eco.summary', { online: 3, total: 5 })).toBe('3 / 5 在线')
    expect(translateV3Interop('en', 'lint.composite')).toBe('Composite {score} / 10')

    setStudioLocale('zh-CN')
    const { result } = renderHook(() => useV3InteropT())
    expect(result.current('lint.pass')).toBe('通过')
    act(() => setStudioLocale('en'))
    expect(result.current('lint.pass')).toBe('Pass')
  })
})
