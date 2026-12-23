import type { StudioLocale } from './index'

const en = {
  dispatch: 'Confirm task dispatch',
  confirm: 'Confirm dispatch ↵',
  cancel: 'Cancel (Esc)',
  prompt: 'Complete “{title}”.',
  promptWithAssets: 'Complete “{title}” using the attached references.',
  stop: 'Stop generating',
  live: 'View live output',
  steps: 'Execution steps',
  step: 'Working',
  tool: 'Using a tool',
  queued: 'Queued follow-ups ({count})',
  proposalPending: 'The proposal is still being saved. Try again shortly.',
  cancelled: 'Generation stopped',
  refused: 'Refused',
  refusedNote: 'Not allowed by the permission setting, so it was not run',
  failed: 'Generation failed',
}

const zhCN: Record<keyof typeof en, string> = {
  dispatch: '派发任务确认',
  confirm: '确认派发 ↵',
  cancel: '取消 (Esc)',
  prompt: '请完成「{title}」。',
  promptWithAssets: '请参考所附素材，完成「{title}」。',
  stop: '停止生成',
  live: '查看实时输出',
  steps: '执行步骤',
  step: '正在处理',
  tool: '正在调用工具',
  queued: '已排队追问（{count} 条）',
  proposalPending: '建议正在保存，请稍后再试。',
  cancelled: '已停止生成',
  refused: '已拒绝',
  refusedNote: '权限设置不允许，没有执行',
  failed: '生成失败',
}

export const m15AgentCopy = { en, 'zh-CN': zhCN }

export function agentCopy(locale: StudioLocale, key: keyof typeof en, params?: Record<string, string | number>) {
  return m15AgentCopy[locale][key].replace(/\{(\w+)\}/g, (token, name: string) => String(params?.[name] ?? token))
}
