import { create } from 'zustand'
import { en, type TranslationDict, type TranslationKey } from './en'
import { zhCN } from './zh-CN'

export type StudioLocale = 'zh-CN' | 'en'
export type { TranslationKey }
export type TranslatorFn = (key: TranslationKey, params?: Record<string, string | number>) => string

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

const BUILTIN_SMART_FOLDER_KEYS: Record<string, { defaultEn: string; key: TranslationKey }> = {
  col_smart_high_rated: { defaultEn: 'High Rated', key: 'smartFolder.highRated' },
  col_smart_untagged: { defaultEn: 'Untagged', key: 'smartFolder.untagged' },
  col_smart_ai_captures: { defaultEn: 'AI Captures', key: 'smartFolder.aiCaptures' },
  col_smart_ready_monetize: { defaultEn: 'Ready to Monetize', key: 'smartFolder.readyMonetize' },
}

export function localizeSmartFolderName(
  folder: { id: string; name: string },
  t: TranslatorFn,
): string {
  const builtin = BUILTIN_SMART_FOLDER_KEYS[folder.id]
  if (!builtin) return folder.name
  // Respect custom user renames while localizing default seeded English labels.
  if (folder.name === builtin.defaultEn || !folder.name.trim()) {
    return t(builtin.key)
  }
  return folder.name
}

const BUILTIN_SKILL_KEYS: Record<string, { nameKey: TranslationKey; descKey: TranslationKey }> = {
  'distill-sparks': { nameKey: 'skill.distillSparks.name', descKey: 'skill.distillSparks.desc' },
  'auto-tagger': { nameKey: 'skill.autoTagger.name', descKey: 'skill.autoTagger.desc' },
  'realize-blueprint': {
    nameKey: 'skill.realizeBlueprint.name',
    descKey: 'skill.realizeBlueprint.desc',
  },
  'monetize-pack': { nameKey: 'skill.monetizePack.name', descKey: 'skill.monetizePack.desc' },
  'ai-session-digest': {
    nameKey: 'skill.aiSessionDigest.name',
    descKey: 'skill.aiSessionDigest.desc',
  },
}

export function localizeSkillMeta(
  skill: { slug: string; name: string; description: string; builtin?: boolean },
  t: TranslatorFn,
): { name: string; description: string } {
  if (!skill.builtin) {
    return { name: skill.name, description: skill.description }
  }
  const mapped = BUILTIN_SKILL_KEYS[skill.slug]
  if (!mapped) {
    return { name: skill.name, description: skill.description }
  }
  return {
    name: t(mapped.nameKey),
    description: t(mapped.descKey),
  }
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

  const t: TranslatorFn = (key, params) => formatTranslation(locale, key, params)

  return { locale, setLocale, toggleLocale, t }
}
