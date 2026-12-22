import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * Self-contained bilingual copy for the search page's typed empty / error states and the
 * clear button. Kept local to `features/search` (mirrors `features/music/musicMetaCopy.ts`) so the
 * shared `src/i18n/**` dictionaries stay owned by another lane. `searchCopy.test.ts` re-checks
 * zh-CN / en parity at runtime.
 */
export const searchCopy = {
  'zh-CN': {
    'searchCopy.noQueryBody': '可加 tag:、stage: 缩小范围，或从最近的搜索继续。',
    'searchCopy.previewBody': '摘要、标签与封面会显示在这里。',
    'searchCopy.noResultsBody': '换一个关键词，或清除筛选条件后重试。',
    'searchCopy.errorTitle': '搜索失败',
    'searchCopy.errorBody': '索引或网络暂时不可用，请稍后重试。',
    'searchCopy.retry': '重试',
    'searchCopy.clearQuery': '清除搜索',
    'searchCopy.clearFilters': '清除筛选',
    'searchCopy.loading': '正在搜索…',
  },
  en: {
    'searchCopy.noQueryBody': 'Narrow it with tag: or stage:, or continue from a recent search.',
    'searchCopy.previewBody': 'Its summary, tags and cover appear here.',
    'searchCopy.noResultsBody': 'Try another keyword, or clear the filters and search again.',
    'searchCopy.errorTitle': 'Search failed',
    'searchCopy.errorBody': 'The index or network is temporarily unavailable. Please retry.',
    'searchCopy.retry': 'Retry',
    'searchCopy.clearQuery': 'Clear search',
    'searchCopy.clearFilters': 'Clear filters',
    'searchCopy.loading': 'Searching…',
  },
} as const

export type SearchCopyKey = keyof (typeof searchCopy)['zh-CN']
export type SearchCopyT = (key: SearchCopyKey, params?: Record<string, string | number>) => string

export function translateSearchCopy(
  locale: StudioLocale,
  key: SearchCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = searchCopy[locale] ?? searchCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
  }
  return text
}

export function useSearchCopyT(): SearchCopyT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: SearchCopyKey, params?: Record<string, string | number>) =>
      translateSearchCopy(locale, key, params),
    [locale],
  )
}
