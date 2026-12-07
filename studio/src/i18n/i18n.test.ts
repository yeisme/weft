import { afterEach, describe, expect, it } from 'vitest'
import { en } from './en'
import { formatTranslation, loadInitialLocale, setStudioLocale, useI18nStore } from './index'
import { zhCN } from './zh-CN'

afterEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
})

describe('Bilingual i18n (zh-CN default + EN toggle + de-dramatization guard)', () => {
  it('defaults to zh-CN when localStorage has no saved locale', () => {
    localStorage.clear()
    expect(loadInitialLocale()).toBe('zh-CN')
    expect(useI18nStore.getState().locale).toBe('zh-CN')
  })

  it('maintains 100% key parity between zh-CN and en dictionaries with zero drama/template copy', () => {
    const enKeys = Object.keys(en).sort()
    const zhKeys = Object.keys(zhCN).sort()
    expect(zhKeys).toEqual(enKeys)
    const bannedRe = /\b(drama|storyboard|promptrepo|subject_kit)\b|剧本|分镜|短剧|定妆|模板市场/i
    for (const key of enKeys) {
      const zhVal = zhCN[key as keyof typeof zhCN]
      const enVal = en[key as keyof typeof en]
      expect(zhVal.trim().length).toBeGreaterThan(0)
      expect(enVal.trim().length).toBeGreaterThan(0)
      expect(bannedRe.test(zhVal)).toBe(false)
      expect(bannedRe.test(enVal)).toBe(false)
    }
  })

  it('toggles locale, persists to localStorage, and interpolates parameters cleanly', () => {
    setStudioLocale('zh-CN')
    expect(formatTranslation('zh-CN', 'library.selectedCount', { count: 12 })).toBe('已选 12 项')
    expect(formatTranslation('en', 'library.selectedCount', { count: 12 })).toBe('12 selected')

    useI18nStore.getState().toggleLocale()
    expect(useI18nStore.getState().locale).toBe('en')
    expect(localStorage.getItem('weft-studio-locale')).toBe('en')

    useI18nStore.getState().toggleLocale()
    expect(useI18nStore.getState().locale).toBe('zh-CN')
  })
})
