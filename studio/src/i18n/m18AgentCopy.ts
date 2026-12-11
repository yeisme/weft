import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

const en = {
  saveToCanvasHint: 'Drop this reply onto the Spatial Canvas as a note',
  stepCount: '{count} steps',
  removeContext: 'Remove context: {label}',
  contextProject: 'Project: {title}',
  contextTrack: 'Playing: {title}',
  beforeLabel: 'Before',
  afterLabel: 'After',
  diffRemovedPrefix: 'Removed:',
  diffAddedPrefix: 'Added:',
  applySelected: 'Apply selected ({selected}/{total})',
  selectProposal: 'Select proposal {title}',
  batchAppliedSummary: 'Applied {count} proposals',
  remoteNodesEmptyTitle: 'No paired remote nodes',
  jobsEmptyTitle: 'No agent runs yet',
  shortcutsSearchPlaceholder: 'Filter shortcuts…',
  shortcutsEmpty: 'No matching shortcuts',
  sectionGlobal: 'Global',
  sectionLibrary: 'Library',
  sectionMusic: 'Music',
  sectionBuild: 'Build',
} as const

export type M18AgentKey = keyof typeof en

const zhCN: Record<M18AgentKey, string> = {
  saveToCanvasHint: '将这条回复放到空间画布上作为便签',
  stepCount: '{count} 个步骤',
  removeContext: '移除上下文：{label}',
  contextProject: '项目：{title}',
  contextTrack: '正在播放：{title}',
  beforeLabel: '修改前',
  afterLabel: '修改后',
  diffRemovedPrefix: '删除：',
  diffAddedPrefix: '新增：',
  applySelected: '应用所选（{selected}/{total}）',
  selectProposal: '选择建议 {title}',
  batchAppliedSummary: '已应用 {count} 项建议',
  remoteNodesEmptyTitle: '暂无已配对的远程节点',
  jobsEmptyTitle: '暂无运行记录',
  shortcutsSearchPlaceholder: '搜索快捷键…',
  shortcutsEmpty: '没有匹配的快捷键',
  sectionGlobal: '全局',
  sectionLibrary: '资产库',
  sectionMusic: '音乐',
  sectionBuild: '文档',
}

export const m18AgentCopy = { 'zh-CN': zhCN, en } as const

export type M18AgentParams = Record<string, string | number>
export type M18AgentT = (key: M18AgentKey, params?: M18AgentParams) => string

export function translateAgentCopy(
  locale: StudioLocale,
  key: M18AgentKey,
  params?: M18AgentParams,
): string {
  const raw: string = m18AgentCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useAgentT(): M18AgentT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<M18AgentT>(
    () => (key, params) => translateAgentCopy(locale, key, params),
    [locale],
  )
}
