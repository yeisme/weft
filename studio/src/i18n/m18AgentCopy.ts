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
  // M19 Wave 2A · agent reply → open document, and format-aware prompts
  insertToDoc: 'Insert to doc',
  insertHint: 'Append this reply to “{title}”',
  inserted: 'Inserted into “{title}”',
  insertReadonly: 'This document is read-only',
  insertUnavailable: 'Open a document in Build first',
  insertUndoLabel: 'Insert agent reply',
  presetSvgLabel: 'SVG diagram',
  presetCardLabel: 'Metrics card',
  presetMathLabel: 'LaTeX math',
  presetSvgPrompt:
    'Draw an SVG diagram of the current document’s structure. Reply with one ```svg block: an <svg viewBox="…"> with no scripts, currentColor for lines and text, and style="fill:var(--signal)" for accents.',
  presetCardPrompt:
    'Summarize the key numbers as a streaming ```weft-ui JSON block, e.g. {"type":"metrics","items":[{"label":"…","value":"…","delta":"+12%"}]} (supports "bar-chart", "comparison", "timeline", "cards", "checklist", "select-list") or declarative MDX Intelligent UI tags such as <MetricGrid>, <SelectList>, <Checklist>, or <Timeline>.',
  presetMathPrompt: 'Explain the derivation step by step with LaTeX: inline $…$ and display $$…$$ blocks only.',
  cmdDiagram: 'Draw an SVG diagram',
  cmdChart: 'Make a metrics / chart card',
  cmdMath: 'Explain with LaTeX formulas',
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
  insertToDoc: '插入文档',
  insertHint: '将这条回复追加到「{title}」',
  inserted: '已插入「{title}」',
  insertReadonly: '该文档为只读',
  insertUnavailable: '请先在文档页打开一篇文档',
  insertUndoLabel: '插入 Agent 回复',
  presetSvgLabel: 'SVG 图解',
  presetCardLabel: '指标卡片',
  presetMathLabel: 'LaTeX 公式',
  presetSvgPrompt:
    '把当前文档的结构画成一张 SVG 图解。只用一个 ```svg 代码块回复：带 viewBox 的 <svg>，不含脚本，线条与文字用 currentColor，强调色用 style="fill:var(--signal)"。',
  presetCardPrompt:
    '把关键数字整理成一个可流式渲染的 ```weft-ui JSON 代码块，例如 {"type":"metrics","items":[{"label":"…","value":"…","delta":"+12%"}]}（支持 "bar-chart"、"comparison"、"timeline"、"cards"、"checklist"、"select-list"），或直接输出声明式 MDX 智能 UI 组件（如 <MetricGrid>、<SelectList>、<Checklist>、<Timeline>）。',
  presetMathPrompt: '请用 LaTeX 逐步推导：行内公式用 $…$，独立公式用 $$…$$，不要使用其他分隔符。',
  cmdDiagram: '画一张 SVG 图解',
  cmdChart: '生成指标 / 图表卡片',
  cmdMath: '用 LaTeX 公式讲解',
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
