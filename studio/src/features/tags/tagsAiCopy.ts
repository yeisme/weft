import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/** The words of tidying up the tags. */
export const tagsAiCopy = {
  'zh-CN': {
    'tagsAi.button': '整理标签',
    'tagsAi.drawerTitle': '整理标签',
    'tagsAi.looked': '看过 {tags} 个标签和 {assets} 个没有标签的素材。',
    'tagsAi.lookedTags': '看过 {tags} 个标签。',
    'tagsAi.byModel': '{provider} 也帮了忙。',
    'tagsAi.byRule': '只在这台电脑上比对，没有联网。',
    'tagsAi.reanalyze': '重新看一遍',
    'tagsAi.analyzing': '正在看所有标签',
    'tagsAi.loadError': '没能看完，请再试一次。',
    'tagsAi.retry': '再试一次',
    'tagsAi.selectAll': '全选',
    'tagsAi.clearAll': '全不选',
    'tagsAi.emptyAll': '标签已经很整齐，没有要整理的。',
    'tagsAi.assets': '{count} 个素材',
    'tagsAi.groupsTitle': '分组',
    'tagsAi.groupsCount': '{count} 个分组，{tags} 个标签',
    'tagsAi.groupReuse': '放进已有的「{name}」',
    'tagsAi.groupCreate': '新分组',
    'tagsAi.groupAria': '选择分组 {name}',
    'tagsAi.mergesTitle': '合并',
    'tagsAi.mergesCount': '{count} 组，关系到 {affected} 个素材',
    'tagsAi.mergeAria': '把 {sources} 合并到 {target}',
    'tagsAi.assetsTitle': '补标签',
    'tagsAi.assetsCount': '{count} 个素材，{tags} 个标签',
    'tagsAi.assetAria': '给 {title} 加标签',
    'tagsAi.assetOpen': '在素材库里看',
    'tagsAi.kindCase': '只是大小写不同',
    'tagsAi.kindPlural': '只是单复数不同',
    'tagsAi.kindSeparator': '只是连接符不同',
    'tagsAi.kindPrefix': '一个是另一个的开头',
    'tagsAi.kindSynonym': '意思相同',
    'tagsAi.kindOther': '很相近',
    'tagsAi.selected': '选了 {count} 项',
    'tagsAi.apply': '应用',
    'tagsAi.applying': '正在应用',
    'tagsAi.applyNone': '先勾选至少一项',
    'tagsAi.cancel': '取消',
    'tagsAi.undoHint': '应用以后可以撤销',
    'tagsAi.confirmTitle': '应用这些建议？',
    'tagsAi.confirmBody': '会整理 {groups} 个分组、合并 {merges} 组标签、给 {assets} 个素材补标签。每一步都可以撤销。',
    'tagsAi.confirmApply': '确认应用',
    'tagsAi.confirmBack': '再改改',
    'tagsAi.toastTitle': '标签整理好了',
    'tagsAi.toastBody': '{groups} 个分组，{merges} 组合并，{assets} 个素材补了标签',
    'tagsAi.toastWarnings': '{count} 项没有做',
    'tagsAi.toastError': '没能整理标签',
    'tagsAi.undoSummary': '整理标签：{groups} 个分组，{merges} 组合并，{assets} 个素材',
  },
  en: {
    'tagsAi.button': 'Tidy up',
    'tagsAi.drawerTitle': 'Tidy up the tags',
    'tagsAi.looked': 'Looked at {tags} tags and {assets} assets without a tag.',
    'tagsAi.lookedTags': 'Looked at {tags} tags.',
    'tagsAi.byModel': '{provider} helped.',
    'tagsAi.byRule': 'Compared on this computer only, without the internet.',
    'tagsAi.reanalyze': 'Look again',
    'tagsAi.analyzing': 'Looking at all tags',
    'tagsAi.loadError': 'Could not finish looking. Try again.',
    'tagsAi.retry': 'Try again',
    'tagsAi.selectAll': 'Select all',
    'tagsAi.clearAll': 'Select none',
    'tagsAi.emptyAll': 'The tags are tidy. There is nothing to do.',
    'tagsAi.assets': '{count} assets',
    'tagsAi.groupsTitle': 'Groups',
    'tagsAi.groupsCount': '{count} groups, {tags} tags',
    'tagsAi.groupReuse': 'into “{name}”',
    'tagsAi.groupCreate': 'new group',
    'tagsAi.groupAria': 'Select the group {name}',
    'tagsAi.mergesTitle': 'Merges',
    'tagsAi.mergesCount': '{count} merges on {affected} assets',
    'tagsAi.mergeAria': 'Merge {sources} into {target}',
    'tagsAi.assetsTitle': 'Missing tags',
    'tagsAi.assetsCount': '{count} assets, {tags} tags',
    'tagsAi.assetAria': 'Tag {title}',
    'tagsAi.assetOpen': 'Show in the library',
    'tagsAi.kindCase': 'only the case differs',
    'tagsAi.kindPlural': 'only the plural differs',
    'tagsAi.kindSeparator': 'only the hyphen differs',
    'tagsAi.kindPrefix': 'one begins like the other',
    'tagsAi.kindSynonym': 'they mean the same',
    'tagsAi.kindOther': 'very close',
    'tagsAi.selected': '{count} selected',
    'tagsAi.apply': 'Apply',
    'tagsAi.applying': 'Applying',
    'tagsAi.applyNone': 'Select at least one first',
    'tagsAi.cancel': 'Cancel',
    'tagsAi.undoHint': 'It can be undone afterwards',
    'tagsAi.confirmTitle': 'Apply these proposals?',
    'tagsAi.confirmBody': 'Sorts {groups} groups, merges {merges} sets of tags and tags {assets} assets. Every step can be undone.',
    'tagsAi.confirmApply': 'Yes, apply',
    'tagsAi.confirmBack': 'Back to edit',
    'tagsAi.toastTitle': 'The tags are tidy',
    'tagsAi.toastBody': '{groups} groups, {merges} merges, {assets} assets tagged',
    'tagsAi.toastWarnings': '{count} not done',
    'tagsAi.toastError': 'Could not tidy the tags',
    'tagsAi.undoSummary': 'Tidied tags: {groups} groups, {merges} merges, {assets} assets',
  },
} as const

export type TagsAiCopyKey = keyof typeof tagsAiCopy['zh-CN']
export type TagsAiParams = Record<string, string | number>

export function translateTagsAi(
  locale: StudioLocale,
  key: TagsAiCopyKey,
  params?: TagsAiParams,
): string {
  const dict = tagsAiCopy[locale] ?? tagsAiCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v))
    }
  }
  return text
}

export function useTagsAiT() {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: TagsAiCopyKey, params?: TagsAiParams) => translateTagsAi(locale, key, params),
    [locale],
  )
}
