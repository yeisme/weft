import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * Lane C private copy (M19 plan §3.4): AI auto-classify & semantic group management
 * for `/tags`. Consumed by `features/tags/**` only — never add these keys to the
 * shared `i18n/zh-CN.ts` / `en.ts` dictionaries.
 *
 * Keys follow the group prefix convention so the drawer, toolbar button, toasts and
 * test ids stay in lock-step:
 *   tagsAi.button*   — entry points (toolbar + page actions)
 *   tagsAi.drawer*   — modal chrome, summary chips, footer actions
 *   tagsAi.groups*   — semantic tag group section
 *   tagsAi.merges*   — merge / normalize section
 *   tagsAi.assets*   — untagged asset proposals section
 *   tagsAi.toast*    — success / error toasts
 *   tagsAi.kind*     — merge-kind labels
 */
export const tagsAiCopy = {
  'zh-CN': {
    // Entry points
    'tagsAi.button': 'AI 智能整理',
    'tagsAi.buttonAria': '扫描标签并智能分组、合并与补标',
    'tagsAi.buttonTitle': '智能分类与分组整理：扫描无标签素材与碎片标签，提出可逐项勾选的整理方案',
    'tagsAi.pinnedLabel': '已置顶',

    // Drawer chrome
    'tagsAi.drawerTitle': 'AI 智能整理',
    'tagsAi.drawerSubtitleLocal': '本地语义分析 · 零联网也不会失败',
    'tagsAi.drawerSubtitleLLM': '{provider} 已参与语义聚类',
    'tagsAi.close': '关闭智能整理',
    'tagsAi.reanalyze': '重新分析',
    'tagsAi.analyzing': '正在扫描标签图…',
    'tagsAi.skeletonGroups': '正在生成分组方案',
    'tagsAi.skeletonMerges': '正在检测碎片标签',
    'tagsAi.skeletonAssets': '正在为无标签素材匹配标签',
    'tagsAi.loadError': '分析失败，请重试',
    'tagsAi.retry': '重试',
    'tagsAi.selectSection': '全选本节',
    'tagsAi.selectAll': '全选',
    'tagsAi.clearAll': '清空',

    // Summary chips
    'tagsAi.summaryTags': '{count} 个标签',
    'tagsAi.summaryUngrouped': '{count} 个未分组',
    'tagsAi.summaryUntagged': '{count} 项无标签素材',
    'tagsAi.summaryMerge': '{count} 组可合并',
    'tagsAi.summaryAnalyzed': '已分析 {count} 项',
    'tagsAi.modeLocal': '本地启发式',
    'tagsAi.modeLLM': 'AI 增强',
    'tagsAi.emptyAll': '当前标签结构已经很整洁，没有需要整理的地方。',

    // Groups section
    'tagsAi.groupsTitle': '语义标签分组',
    'tagsAi.groupsHint': '按创作领域归类，并分配 Weft 纸感色。',
    'tagsAi.groupsCount': '{count} 个分组 · {tags} 个标签',
    'tagsAi.groupMembers': '{count} 个标签 · {assets} 项素材',
    'tagsAi.groupReuse': '归入已有分组「{name}」',
    'tagsAi.groupCreate': '新建分组',
    'tagsAi.groupAria': '选择分组 {name}',
    'tagsAi.groupEmpty': '没有新的分组建议。',

    // Merges section
    'tagsAi.mergesTitle': '合并与规范化',
    'tagsAi.mergesHint': '大小写、单复数、分隔符与同义碎片标签合并为一个。',
    'tagsAi.mergesCount': '{count} 组合并 · 影响 {affected} 项素材',
    'tagsAi.mergeInto': '合并至',
    'tagsAi.mergeAffected': '{count} 项素材',
    'tagsAi.mergeAria': '合并 {sources} 到 #{target}',
    'tagsAi.mergesEmpty': '没有检测到重复或碎片标签。',

    // Assets section
    'tagsAi.assetsTitle': '无标签素材补标',
    'tagsAi.assetsHint': '优先复用库中已有标签，避免制造新碎片。',
    'tagsAi.assetsCount': '{count} 项素材 · {tags} 个标签',
    'tagsAi.assetAria': '为 {title} 添加标签',
    'tagsAi.assetOpen': '在素材库查看',
    'tagsAi.assetsEmpty': '所有素材都已经有标签了。',

    // Merge kinds
    'tagsAi.kindCase': '大小写',
    'tagsAi.kindPlural': '单复数',
    'tagsAi.kindSeparator': '分隔符',
    'tagsAi.kindPrefix': '前缀变体',
    'tagsAi.kindSynonym': '同义词',
    'tagsAi.kindOther': '近似',

    // Footer
    'tagsAi.selected': '已选 {count} 项',
    'tagsAi.selectedBreakdown': '{groups} 组 · {merges} 合并 · {assets} 补标',
    'tagsAi.apply': '应用所选方案',
    'tagsAi.applying': '正在应用…',
    'tagsAi.applyNone': '请先勾选至少一项',
    'tagsAi.cancel': '取消',
    'tagsAi.undoHint': '已写入撤销记录，可按 ⌘Z 撤销',
    'tagsAi.confirmTitle': '确认应用这份整理方案？',
    'tagsAi.confirmBody': '将新建 {groups} 个分组、合并 {merges} 组标签、为 {assets} 项素材补标；每项都会写入撤销记录。',
    'tagsAi.confirmApply': '确认应用',
    'tagsAi.confirmBack': '返回调整',

    // Toasts
    'tagsAi.toastTitle': '智能整理已应用',
    'tagsAi.toastBody': '{groups} 个分组 · {merges} 组合并 · {assets} 项素材补标',
    'tagsAi.toastWarnings': '{count} 项被跳过',
    'tagsAi.toastError': '智能整理应用失败',
    'tagsAi.undoSummary': 'AI 整理：{groups} 组 · {merges} 合并 · {assets} 补标',
  },
  en: {
    // Entry points
    'tagsAi.button': 'Auto-Organize',
    'tagsAi.buttonAria': 'Scan tags to propose groups, merges and missing tags',
    'tagsAi.buttonTitle': 'Smart classify & group: scans untagged assets and fragment tags, then proposes a reviewable plan',
    'tagsAi.pinnedLabel': 'Pinned',

    // Drawer chrome
    'tagsAi.drawerTitle': 'Auto-Organize',
    'tagsAi.drawerSubtitleLocal': 'Local semantic analysis · works fully offline',
    'tagsAi.drawerSubtitleLLM': '{provider} contributed semantic clusters',
    'tagsAi.close': 'Close auto-organize',
    'tagsAi.reanalyze': 'Re-analyze',
    'tagsAi.analyzing': 'Scanning the tag graph…',
    'tagsAi.skeletonGroups': 'Drafting group proposals',
    'tagsAi.skeletonMerges': 'Detecting fragment tags',
    'tagsAi.skeletonAssets': 'Matching tags to untagged assets',
    'tagsAi.loadError': 'Analysis failed — try again.',
    'tagsAi.retry': 'Retry',
    'tagsAi.selectSection': 'Select whole section',
    'tagsAi.selectAll': 'Select all',
    'tagsAi.clearAll': 'Clear',

    // Summary chips
    'tagsAi.summaryTags': '{count} tags',
    'tagsAi.summaryUngrouped': '{count} ungrouped',
    'tagsAi.summaryUntagged': '{count} untagged assets',
    'tagsAi.summaryMerge': '{count} mergeable',
    'tagsAi.summaryAnalyzed': '{count} analyzed',
    'tagsAi.modeLocal': 'Local heuristics',
    'tagsAi.modeLLM': 'AI enhanced',
    'tagsAi.emptyAll': 'Your tag structure is already tidy — nothing to organize.',

    // Groups section
    'tagsAi.groupsTitle': 'Semantic tag groups',
    'tagsAi.groupsHint': 'Clustered by creator domain and assigned a Weft paper swatch.',
    'tagsAi.groupsCount': '{count} groups · {tags} tags',
    'tagsAi.groupMembers': '{count} tags · {assets} assets',
    'tagsAi.groupReuse': 'Joins existing group “{name}”',
    'tagsAi.groupCreate': 'New group',
    'tagsAi.groupAria': 'Select group {name}',
    'tagsAi.groupEmpty': 'No new group proposals.',

    // Merges section
    'tagsAi.mergesTitle': 'Merge & normalize',
    'tagsAi.mergesHint': 'Collapse case, plural, separator and synonym variants into one tag.',
    'tagsAi.mergesCount': '{count} merges · {affected} assets affected',
    'tagsAi.mergeInto': 'into',
    'tagsAi.mergeAffected': '{count} assets',
    'tagsAi.mergeAria': 'Merge {sources} into #{target}',
    'tagsAi.mergesEmpty': 'No duplicate or fragment tags detected.',

    // Assets section
    'tagsAi.assetsTitle': 'Tag untagged assets',
    'tagsAi.assetsHint': 'Reuses existing vault tags first to avoid new fragments.',
    'tagsAi.assetsCount': '{count} assets · {tags} tags',
    'tagsAi.assetAria': 'Add tags to {title}',
    'tagsAi.assetOpen': 'Open in library',
    'tagsAi.assetsEmpty': 'Every asset already has a tag.',

    // Merge kinds
    'tagsAi.kindCase': 'case',
    'tagsAi.kindPlural': 'plural',
    'tagsAi.kindSeparator': 'separator',
    'tagsAi.kindPrefix': 'prefix',
    'tagsAi.kindSynonym': 'synonym',
    'tagsAi.kindOther': 'variant',

    // Footer
    'tagsAi.selected': '{count} selected',
    'tagsAi.selectedBreakdown': '{groups} groups · {merges} merges · {assets} tagging',
    'tagsAi.apply': 'Apply selected',
    'tagsAi.applying': 'Applying…',
    'tagsAi.applyNone': 'Select at least one item first',
    'tagsAi.cancel': 'Cancel',
    'tagsAi.undoHint': 'Undo record kept — press ⌘Z to revert',
    'tagsAi.confirmTitle': 'Apply this organization plan?',
    'tagsAi.confirmBody': 'Creates {groups} groups, merges {merges} tags and tags {assets} assets. Every item is recorded for undo.',
    'tagsAi.confirmApply': 'Confirm apply',
    'tagsAi.confirmBack': 'Back to edit',

    // Toasts
    'tagsAi.toastTitle': 'Auto-organize applied',
    'tagsAi.toastBody': '{groups} groups · {merges} merges · {assets} assets tagged',
    'tagsAi.toastWarnings': '{count} skipped',
    'tagsAi.toastError': 'Auto-organize failed',
    'tagsAi.undoSummary': 'AI organize: {groups} groups · {merges} merges · {assets} tagged',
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
