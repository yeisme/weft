import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Copy for the unified Agent · provider · model menu (composer popover), the inline
 * history-sharing strip and the catalogue-backed model selects in the provider / agent forms.
 */
const en = {
  switchLabel: 'Switch agent and model',
  menuTitle: 'Agent and model',
  searchPlaceholder: 'Search, or type a model ID…',
  agentSelect: 'Agent',
  agentInThread: 'This thread',
  agentDefault: 'Agent default',
  agentDefaultHint: 'Let the agent pick its own model',
  localTools: 'Local tools (offline)',
  localToolsHint: 'No provider is configured, so only built-in tools run',
  localToolsShort: 'Local tools',
  defaultShort: 'Default',
  modelShort: 'Model',
  defaultTag: 'Default',
  noKey: 'No API key',
  disabledProvider: 'Disabled',
  loading: 'Loading models…',
  liveFallback: 'Couldn’t load the live model list. Showing saved and suggested models.',
  probeFallback: 'This agent didn’t report its models, so it will use its own default.',
  retry: 'Retry',
  useCustom: 'Use “{id}”',
  useCustomOn: 'Use “{id}” on {provider}',
  customHint: 'Not listed? Type a model ID above and press Enter.',
  noMatches: 'No matching models',
  selfSelects: 'This agent chooses its own model.',
  manageAgents: 'Manage agents',
  manageProviders: 'Manage providers',
  scopeNote: 'Applies to this thread. History sharing is confirmed before switching provider or agent.',
  historyTitle: 'Share this thread’s history with {target}?',
  historySummary: '{count} earlier messages from {previous} would be sent to the new destination.',
  historyScopesLabel: 'Includes',
  historyCancel: 'Cancel',
  historyFresh: 'New thread without history',
  historyShare: 'Share and send',
  fetchModels: 'Fetch models',
  refreshModels: 'Refresh',
  modelLabel: 'Model',
  providerLabel: 'Provider',
  chooseModel: 'Choose a model',
  customModel: 'Custom…',
  customModelPlaceholder: 'Model ID',
  fetchNeedsKey: 'Enter an API key, then fetch the model list.',
  fetchFailed: 'Couldn’t fetch models. Pick a suggested one or choose Custom….',
  providerDefaultModel: 'Provider default',
  followDefaultProvider: 'Use default provider',
  modelRequired: 'Choose a model before saving.',
} as const

export type ModelMenuKey = keyof typeof en

const zhCN: Record<ModelMenuKey, string> = {
  switchLabel: '切换 Agent 与模型',
  menuTitle: 'Agent 与模型',
  searchPlaceholder: '搜索，或直接输入模型 ID…',
  agentSelect: 'Agent',
  agentInThread: '当前会话',
  agentDefault: 'Agent 默认',
  agentDefaultHint: '由 Agent 自行选择模型',
  localTools: '本地工具（离线）',
  localToolsHint: '尚未配置服务商，仅运行内置工具',
  localToolsShort: '本地工具',
  defaultShort: '默认模型',
  modelShort: '模型',
  defaultTag: '默认',
  noKey: '未保存密钥',
  disabledProvider: '已停用',
  loading: '正在读取模型…',
  liveFallback: '无法获取实时模型列表，已显示已保存与推荐的模型。',
  probeFallback: '该 Agent 未提供模型列表，将使用其自身默认模型。',
  retry: '重试',
  useCustom: '使用“{id}”',
  useCustomOn: '在 {provider} 上使用“{id}”',
  customHint: '列表里没有？在上方输入模型 ID 后按回车。',
  noMatches: '没有匹配的模型',
  selfSelects: '此 Agent 由执行端自行选择模型。',
  manageAgents: '管理 Agent',
  manageProviders: '配置服务商',
  scopeNote: '仅用于本会话。跨服务商或 Agent 续聊前会确认历史共享范围。',
  historyTitle: '向 {target} 共享本会话历史？',
  historySummary: '将把 {previous} 中的 {count} 条历史消息发送到新的目标。',
  historyScopesLabel: '包含',
  historyCancel: '取消',
  historyFresh: '新会话，仅发本次内容',
  historyShare: '共享并发送',
  fetchModels: '获取模型',
  refreshModels: '刷新',
  modelLabel: '模型',
  providerLabel: '服务商',
  chooseModel: '选择模型',
  customModel: '自定义…',
  customModelPlaceholder: '模型 ID',
  fetchNeedsKey: '请先填写 API 密钥，再获取模型列表。',
  fetchFailed: '未能获取模型，可选择推荐项或“自定义…”。',
  providerDefaultModel: '服务商默认',
  followDefaultProvider: '跟随默认接口',
  modelRequired: '保存前请先选择模型。',
}

export const modelMenuCopy = { 'zh-CN': zhCN, en } as const

export type ModelMenuParams = Record<string, string | number>
export type ModelMenuT = (key: ModelMenuKey, params?: ModelMenuParams) => string

export function translateModelMenu(
  locale: StudioLocale,
  key: ModelMenuKey,
  params?: ModelMenuParams,
): string {
  const raw: string = modelMenuCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useModelMenuT(): ModelMenuT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<ModelMenuT>(
    () => (key, params) => translateModelMenu(locale, key, params),
    [locale],
  )
}
