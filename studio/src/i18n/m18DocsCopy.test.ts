import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from './index'
import { m18DocsCopy, revisionReasonLabel, translateDocs, useDocsT, type M18DocsKey } from './m18DocsCopy'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  setStudioLocale('zh-CN')
})

describe('M18 Lane 4 docs copy', () => {
  const zh = m18DocsCopy['zh-CN']
  const en = m18DocsCopy.en

  it('keeps zh-CN and en dictionaries at 100% key parity', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(en).length).toBeGreaterThanOrEqual(60)
  })

  it('has no empty strings and identical {placeholder} sets in both locales', () => {
    for (const key of Object.keys(en) as M18DocsKey[]) {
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

  it('never starts a label with an emoji', () => {
    for (const value of [...Object.values(en), ...Object.values(zh)]) {
      expect(/^[\p{Extended_Pictographic}]/u.test(value), `emoji prefix: ${value}`).toBe(false)
    }
  })

  it('interpolates parameters and falls back to English for unknown locales', () => {
    expect(translateDocs('zh-CN', 'statusChars', { count: '1,204' })).toBe('1,204 字')
    expect(translateDocs('en', 'statusChars', { count: '1,204' })).toBe('1,204 chars')
    expect(translateDocs('en', 'statusReadTime')).toBe('~{min} min')
    expect(translateDocs('fr' as never, 'outlineRailLabel')).toBe('Document outline')
  })

  it('localises revision reason codes without leaking the raw enum', () => {
    expect(revisionReasonLabel('zh-CN', 'manual')).toBe('手动保存')
    expect(revisionReasonLabel('zh-CN', 'autosave')).toBe('自动保存')
    expect(revisionReasonLabel('en', 'restore')).toBe('Restore')
    expect(revisionReasonLabel('en', 'AGENT')).toBe('Agent')
    expect(revisionReasonLabel('en', 'something_new')).toBe('Revision')
  })

  it('useDocsT follows studio locale with stable function identity per locale', () => {
    setStudioLocale('en')
    const { result, rerender } = renderHook(() => useDocsT())
    const first = result.current
    expect(first('zenExitButton')).toBe('Exit Zen mode')

    rerender()
    expect(result.current).toBe(first)

    act(() => setStudioLocale('zh-CN'))
    expect(result.current).not.toBe(first)
    expect(result.current('zenExitButton')).toBe('退出专注模式')
  })
})
