import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * Self-contained bilingual copy for the research-watch status label shown on topic cards.
 * Kept local to `features/topics` on purpose (mirrors `features/music/musicMetaCopy.ts`): the
 * shared `src/i18n/**` dictionaries are owned by another lane. `topicWatchCopy.test.ts` re-checks
 * zh-CN / en parity at runtime.
 *
 * The four states are the product vocabulary for a scheduled watch:
 *   running        — enabled and healthy (visible label "研究监控运行中")
 *   paused         — the watch was switched off
 *   failed         — the last run errored
 *   needsAttention — a fresh digest is waiting to be read
 * Every state always renders a visible text label next to the dot, never colour alone.
 */
export const topicWatchCopy = {
  'zh-CN': {
    'topicWatch.running': '研究监控运行中',
    'topicWatch.paused': '研究监控已暂停',
    'topicWatch.failed': '研究监控出错',
    'topicWatch.needsAttention': '有新简报待查看',
    'topicWatch.aria': '研究监控状态：{label}',
  },
  en: {
    'topicWatch.running': 'Research watch active',
    'topicWatch.paused': 'Research watch paused',
    'topicWatch.failed': 'Research watch error',
    'topicWatch.needsAttention': 'New digests to review',
    'topicWatch.aria': 'Research watch status: {label}',
  },
} as const

export type TopicWatchCopyKey = keyof (typeof topicWatchCopy)['zh-CN']
export type TopicWatchT = (key: TopicWatchCopyKey, params?: Record<string, string | number>) => string

export function translateTopicWatch(
  locale: StudioLocale,
  key: TopicWatchCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = topicWatchCopy[locale] ?? topicWatchCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
  }
  return text
}

export function useTopicWatchT(): TopicWatchT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: TopicWatchCopyKey, params?: Record<string, string | number>) =>
      translateTopicWatch(locale, key, params),
    [locale],
  )
}
