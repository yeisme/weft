import { afterEach, describe, expect, it } from 'vitest'
import { en } from './en'
import { formatTranslation, loadInitialLocale, setStudioLocale, useI18nStore } from './index'
import { zhCN } from './zh-CN'

afterEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
})

describe('Zero-dep bilingual i18n (zh-CN default + EN toggle)', () => {
  it('defaults to zh-CN when localStorage has no saved locale', () => {
    localStorage.clear()
    expect(loadInitialLocale()).toBe('zh-CN')
    expect(useI18nStore.getState().locale).toBe('zh-CN')
  })

  it('maintains 100% key parity between zh-CN and en dictionaries', () => {
    const enKeys = Object.keys(en).sort()
    const zhKeys = Object.keys(zhCN).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(zhCN[key as keyof typeof zhCN].trim().length).toBeGreaterThan(0)
      expect(en[key as keyof typeof en].trim().length).toBeGreaterThan(0)
    }
  })

  it('toggles locale, persists to localStorage, and interpolates parameters cleanly', () => {
    setStudioLocale('zh-CN')
    expect(formatTranslation('zh-CN', 'designer.siblingFixtures', { locale: 'zh-CN', count: 10 })).toBe(
      '同角色其他语言用例 · zh-CN (10)',
    )
    expect(formatTranslation('en', 'designer.siblingFixtures', { locale: 'zh-CN', count: 10 })).toBe(
      'Sibling locale cases · zh-CN (10)',
    )

    useI18nStore.getState().toggleLocale()
    expect(useI18nStore.getState().locale).toBe('en')
    expect(localStorage.getItem('weft-studio-locale')).toBe('en')

    useI18nStore.getState().toggleLocale()
    expect(useI18nStore.getState().locale).toBe('zh-CN')
    expect(localStorage.getItem('weft-studio-locale')).toBe('zh-CN')
  })
})
