import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * Self-contained bilingual copy for the explicit tag-merge confirmation step.
 * Kept local to `features/tags` (mirrors `features/music/musicMetaCopy.ts`) so the shared
 * `src/i18n/**` dictionaries stay owned by another lane. `tagMergeCopy.test.ts` re-checks parity.
 */
export const tagMergeCopy = {
  'zh-CN': {
    'tagMerge.title': '确认合并标签',
    'tagMerge.body': '将 {sources} 合并到 #{target}，所有关联素材与任务会改写到目标标签。',
    'tagMerge.irreversibleHint': '合并后仍可使用 ⌘Z 撤销本次变更。',
    'tagMerge.confirm': '确认合并',
    'tagMerge.cancel': '取消',
    'tagMerge.close': '关闭合并确认',
    'tagMerge.sourceAria': '待合并标签 {tag}',
    'tagMerge.targetAria': '目标标签 {tag}',
  },
  en: {
    'tagMerge.title': 'Confirm tag merge',
    'tagMerge.body': 'Merge {sources} into #{target}. Every linked asset and task moves to the target tag.',
    'tagMerge.irreversibleHint': 'You can still undo this change with ⌘Z.',
    'tagMerge.confirm': 'Merge tags',
    'tagMerge.cancel': 'Cancel',
    'tagMerge.close': 'Close merge confirmation',
    'tagMerge.sourceAria': 'Source tag {tag}',
    'tagMerge.targetAria': 'Target tag {tag}',
  },
} as const

export type TagMergeCopyKey = keyof (typeof tagMergeCopy)['zh-CN']
export type TagMergeT = (key: TagMergeCopyKey, params?: Record<string, string | number>) => string

export function translateTagMerge(
  locale: StudioLocale,
  key: TagMergeCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = tagMergeCopy[locale] ?? tagMergeCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
  }
  return text
}

export function useTagMergeT(): TagMergeT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: TagMergeCopyKey, params?: Record<string, string | number>) =>
      translateTagMerge(locale, key, params),
    [locale],
  )
}
