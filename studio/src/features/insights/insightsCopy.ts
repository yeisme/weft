import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * Self-contained bilingual copy for the Insights page's ordered narrative
 * (Studio Pulse → KPI → 30-day trend → relationship charts) plus its loading skeleton.
 * Kept local to `features/insights` (mirrors `features/music/musicMetaCopy.ts`) so the shared
 * `src/i18n/**` dictionaries stay owned by another lane. Parity is re-checked in the test.
 */
export const insightsCopy = {
  'zh-CN': {
    'insightsCopy.loading': '正在加载洞察数据…',
    'insightsCopy.kpiTitle': '关键指标',
    'insightsCopy.trendTitle': '近 30 天趋势',
    'insightsCopy.relationsTitle': '内容关系图谱',
    'insightsCopy.relationsHint': '点击任意图表，回到具体的素材、标签或阶段。',
  },
  en: {
    'insightsCopy.loading': 'Loading insights…',
    'insightsCopy.kpiTitle': 'Key metrics',
    'insightsCopy.trendTitle': '30-day trend',
    'insightsCopy.relationsTitle': 'Content relationships',
    'insightsCopy.relationsHint': 'Click any chart to jump back to the underlying assets, tags or stages.',
  },
} as const

export type InsightsCopyKey = keyof (typeof insightsCopy)['zh-CN']
export type InsightsCopyT = (key: InsightsCopyKey, params?: Record<string, string | number>) => string

export function translateInsightsCopy(
  locale: StudioLocale,
  key: InsightsCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = insightsCopy[locale] ?? insightsCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
  }
  return text
}

export function useInsightsCopyT(): InsightsCopyT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: InsightsCopyKey, params?: Record<string, string | number>) =>
      translateInsightsCopy(locale, key, params),
    [locale],
  )
}
