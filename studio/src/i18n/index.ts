import { create } from 'zustand'
import { en, type TranslationDict, type TranslationKey } from './en'
import { zhCN } from './zh-CN'

export type StudioLocale = 'zh-CN' | 'en'
export type { TranslationKey }

const LOCALE_STORAGE_KEY = 'weft-studio-locale'

const DICTS: Record<StudioLocale, TranslationDict> = {
  'zh-CN': zhCN,
  en,
}

export function loadInitialLocale(): StudioLocale {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY)
      if (saved === 'en' || saved === 'zh-CN') return saved
    }
  } catch {
    // Ignore storage access failures.
  }
  return 'zh-CN'
}

function persistLocale(locale: StudioLocale): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale)
    }
  } catch {
    // Ignore storage access failures.
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale
  }
}

export function formatTranslation(
  locale: StudioLocale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = DICTS[locale] ?? DICTS['zh-CN']
  const raw = dict[key] ?? en[key] ?? key
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (_, token: string) =>
    params[token] !== undefined ? String(params[token]) : `{${token}}`,
  )
}

interface I18nState {
  locale: StudioLocale
  setLocale: (locale: StudioLocale) => void
  toggleLocale: () => void
}

export const useI18nStore = create<I18nState>((set, get) => ({
  locale: loadInitialLocale(),
  setLocale: (locale) => {
    persistLocale(locale)
    set({ locale })
  },
  toggleLocale: () => {
    const next: StudioLocale = get().locale === 'zh-CN' ? 'en' : 'zh-CN'
    get().setLocale(next)
  },
}))

export function setStudioLocale(locale: StudioLocale): void {
  useI18nStore.getState().setLocale(locale)
}

export function translate(
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  return formatTranslation(useI18nStore.getState().locale, key, params)
}

export function useI18n() {
  const locale = useI18nStore((s) => s.locale)
  const setLocale = useI18nStore((s) => s.setLocale)
  const toggleLocale = useI18nStore((s) => s.toggleLocale)

  const t = (key: TranslationKey, params?: Record<string, string | number>) =>
    formatTranslation(locale, key, params)

  return { locale, setLocale, toggleLocale, t }
}
