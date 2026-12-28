import type { AutomationRuleDTO } from '../../api/endpoints/engine'
import type { TranslatorFn } from '../../i18n'
import { agentTimeoutLabel, formatActionKind, formatTriggerEvent } from './agentLabels'

/** What skills and agents are called. Runs and rules only know their short ids. */
export interface WorkNames {
  skill: (id: string) => string
  agent: (id: string) => string
}

type Words = readonly [string, string]
const pick = (words: Words, zh: boolean) => words[zh ? 0 : 1]

const EVENTS: Record<string, Words> = {
  'playbook.distilled': ['手册多了一条', 'Playbook entry written'],
  'share.exported': ['分享包导出', 'Share exported'],
  'design.updated': ['设计变更', 'Design updated'],
  'tokens.updated': ['设计变量变更', 'Design tokens updated'],
  'plugin.installed': ['装了插件', 'Plugin installed'],
  'handoff.exported': ['交接包导出', 'Handoff exported'],
  'connector.inbound': ['外部消息进来', 'Message from outside'],
}
/** In English a rule reads as a sentence only with a clause after "When". */
const CLAUSES: Record<string, string> = {
  'vault.asset': 'an asset is saved or changed', 'vault.collection': 'a folder changes', 'creator.tags': 'tags change',
  'creator.project': 'a project changes stage', 'research.digest': 'a research digest is written', 'creator.task': 'a task is added or changed',
  'canvas.updated': 'the canvas changes', 'playbook.distilled': 'a playbook entry is written', 'share.exported': 'a share is exported',
  'design.updated': 'the design changes', 'tokens.updated': 'design tokens change', 'plugin.installed': 'a plugin is installed',
  'handoff.exported': 'a handoff is exported', 'connector.inbound': 'a message comes in from outside',
}
const ACTIONS: Record<string, Words> = { call_mcp_tool: ['调用外部工具', 'Call an outside tool'], webhook_post: ['发送 Webhook', 'Post a webhook'] }
const LANGUAGES: Record<string, Words> = { en: ['英文', 'English'], 'zh-CN': ['中文', 'Chinese'], ja: ['日文', 'Japanese'] }

export const eventWords = (event: string, t: TranslatorFn, zh: boolean) => (EVENTS[event] ? pick(EVENTS[event], zh) : formatTriggerEvent(event, t))
export const whenWords = (event: string, t: TranslatorFn, zh: boolean) => (!zh && CLAUSES[event]) || eventWords(event, t, zh)
export const actionWords = (kind: string, t: TranslatorFn, zh: boolean) => (ACTIONS[kind] ? pick(ACTIONS[kind], zh) : formatActionKind(kind, t))
export const languageWords = (locale: string, zh: boolean) => (LANGUAGES[locale] ? pick(LANGUAGES[locale], zh) : locale)

/** What a rule acts with: a skill, an agent, a language, tags, a board, a title, a tool or an address. */
export function ruleTarget(rule: Pick<AutomationRuleDTO, 'action_config'>): string {
  const cfg = rule.action_config ?? {}
  const found = ['skill_slug', 'agent_slug', 'target_locale', 'board_id', 'title', 'title_prefix', 'tool', 'tool_name', 'url']
    .map((key) => cfg[key])
    .find((value): value is string => typeof value === 'string' && value !== '')
  return found ?? (Array.isArray(cfg.tags) ? cfg.tags.map(String).join(', ') : '')
}

const toolName = (full: string) => full.split('__').pop() || full
const hostName = (address: string) => { try { return new URL(address).host } catch { return address } }

export function sayTarget(kind: string, raw: string, names: WorkNames, zh: boolean): string {
  if (!raw) return ''
  if (kind === 'run_skill') return names.skill(raw)
  if (kind === 'run_agent') return names.agent(raw)
  if (kind === 'auto_translate') return languageWords(raw, zh)
  if (kind === 'add_tags') return raw.split(/\s*,\s*/).join(zh ? '、' : ', ')
  if (kind === 'call_mcp_tool') return toolName(raw)
  if (kind === 'webhook_post') return hostName(raw)
  if (kind !== 'add_canvas_node') return raw
  // The main board goes without saying.
  if (raw === 'default') return ''
  if (raw.startsWith('topic:')) return zh ? '话题的画布' : 'the board of a topic'
  if (raw.startsWith('project:')) return zh ? '项目的画布' : 'the board of a project'
  return raw.replace(/^custom:/, '')
}

/** The daemon writes what a rule did in a few fixed English sentences. Anything else is shown as it is. */
const SENTENCES: ReadonlyArray<readonly [RegExp, (m: RegExpExecArray, names: WorkNames) => Words]> = [
  [/^Ran skill (\S+) \(\w*, (\d+) proposals?\)$/, (m, names) => [
    `跑了技能「${names.skill(m[1])}」${m[2] === '0' ? '' : `，${m[2]} 条建议`}`,
    `Ran ${names.skill(m[1])}${m[2] === '0' ? '' : `, ${m[2]} to apply`}`,
  ]],
  [/^Ran agent (\S+) \(.*\)$/, (m, names) => [`调用了 ${names.agent(m[1])}`, `Asked ${names.agent(m[1])}`]],
  [/^Translated \S+ -> (\S+) \(.*\)$/, (m) => [`翻成了${languageWords(m[1], true)}`, `Translated into ${languageWords(m[1], false)}`]],
  [/^Added (\d+) tag\(s\) to /, (m) => [`加了 ${m[1]} 个标签`, `Added ${m[1]} tags`]],
  [/^Canvas node .*already exists/, () => ['画布上已经有了', 'Already on the board']],
  [/^Added \S+ canvas node /, () => ['在画布上加了一张卡片', 'Added a card to the board']],
  [/^Task .*already (?:exists|created)/, () => ['这个任务已经有了', 'The task is already there']],
  [/^Created task \S+ \((.*)\)$/s, (m) => [`新建了任务「${m[1]}」`, `Created the task “${m[1]}”`]],
  [/^Approval required \(.*\) for (\S+)/, (m) => [`等你确认后调用 ${toolName(m[1])}`, `Waiting for your approval to call ${toolName(m[1])}`]],
  [/^Called MCP tool (\S+?):/, (m) => [`调用了 ${toolName(m[1])}`, `Called ${toolName(m[1])}`]],
  [/^MCP tool (\S+) failed: (.*)$/s, (m) => [`${toolName(m[1])} 出错：${m[2]}`, `${toolName(m[1])} failed: ${m[2]}`]],
  [/^Posted webhook to (\S+)/, (m) => [`发给了 ${m[1]}`, `Posted to ${m[1]}`]],
  [/^no valid tags or target asset$/, () => ['没有能加标签的素材', 'Nothing to tag']],
  [/^(?:skills engine|acp manager|translate service|mcp caller) unavailable/, () => ['这会儿做不了', 'Not available right now']],
]

export function sayRunSummary(summary: string | undefined, zh: boolean, names: WorkNames): string {
  const text = summary?.trim() ?? ''
  for (const [pattern, words] of SENTENCES) {
    const match = pattern.exec(text)
    if (match) return pick(words(match, names), zh)
  }
  return agentTimeoutLabel(text, zh ? 'zh-CN' : 'en') ?? text
}
