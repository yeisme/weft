import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * What the scheduled research of a topic has to say. A watch that is on and did what it should says nothing, because that is
 * how it is meant to be.
 */
export const topicWatchCopy = {
  'zh-CN': {
    'topicWatch.running': '正在调研',
    'topicWatch.paused': '调研暂停了',
    'topicWatch.failed': '调研没成功',
    'topicWatch.needsAttention': '有新简报',
    'topicWatch.aria': '定期调研：{label}',
  },
  en: {
    'topicWatch.running': 'Looking things up',
    'topicWatch.paused': 'Research is paused',
    'topicWatch.failed': 'Research failed',
    'topicWatch.needsAttention': 'New digest',
    'topicWatch.aria': 'Scheduled research: {label}',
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
