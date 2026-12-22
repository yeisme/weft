import { useContext } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { listSkills } from '../../api/endpoints/ai'
import { listProjects } from '../../api/endpoints/projects'
import type { CreatorSkillDTO, MediaKind } from '../../api/types.gen'
import { formatReadableWeftRef } from '../../components/markdown/markdownTokens'
import { fetchAllMentionCandidates } from '../../components/markdown/mentionSources'
import { localizeSkillMeta, useI18nStore, type TranslatorFn } from '../../i18n'
import { translateAgentCopy } from '../../i18n/m18AgentCopy'
import { queryKeys } from '../../state/queryClient'
import type { AgentOutputFormat } from './OutputFormatChips'

const FALLBACK_QC = new QueryClient()

export type AgentMentionKind = 'asset' | 'task' | 'topic' | 'module' | 'project' | 'tag'
export type AgentMentionTab = 'all' | AgentMentionKind

export interface AgentMentionItem {
  kind: AgentMentionKind
  id: string
  title: string
  subtitle?: string
  thumbUrl?: string
  mediaKind?: MediaKind
  sourceType?: string
  color?: string
  status?: string
  tagValue?: string
}

export type AgentSlashIconKey =
  | 'summarize'
  | 'tag'
  | 'translate'
  | 'canvas'
  | 'research'
  | 'new-task'
  | 'new-topic'
  | 'undo'
  | 'diagram'
  | 'chart'
  | 'math'
  | 'skill'

export type AgentSlashCategory = 'command' | 'skill' | 'markdown'

export type MarkdownBlockInsertKind = 'code' | 'checklist' | 'table' | 'math' | 'quote' | 'divider'

export interface AgentSlashItem {
  id: string
  command: string
  label: string
  description: string
  icon?: AgentSlashIconKey
  customIcon?: string
  skillSlug?: string
  promptTemplate?: string
  action?: 'compare' | 'undo' | 'new_task' | 'new_topic' | 'add_canvas_note' | 'research'
  isSkill?: boolean
  category?: AgentSlashCategory
  outputFormat?: AgentOutputFormat
  markdownBlock?: MarkdownBlockInsertKind
  /**
   * Prompt-only command: choosing it writes `promptTemplate` into the composer (after any text the user
   * already typed) instead of selecting a skill.
   */
  fillPrompt?: boolean
}

export interface AgentComposerTrigger {
  mode: 'mention' | 'slash'
  start: number
  end: number
  query: string
}

export const AGENT_MENTION_QUERY_KEY = ['agent', 'mention-candidates'] as const

const TRIGGER_BOUNDARY_RE = /[\s（(【[：:，,、；;>*-]/u

export function detectAgentTrigger(value: string, caret: number): AgentComposerTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, value.length))
  const lineStart = value.lastIndexOf('\n', safeCaret - 1) + 1
  const before = value.slice(lineStart, safeCaret)

  const slashMatch = /(?:^|\s)\/([^\s/]{0,32})$/.exec(before)
  if (slashMatch) {
    const query = slashMatch[1] ?? ''
    const slashStart = safeCaret - query.length - 1
    return { mode: 'slash', start: slashStart, end: safeCaret, query }
  }

  const atRel = before.lastIndexOf('@')
  if (atRel === -1) return null
  const atAbs = lineStart + atRel
  const prevChar = atAbs > 0 ? value[atAbs - 1] : ''
  if (prevChar !== '' && !TRIGGER_BOUNDARY_RE.test(prevChar)) return null
  const query = before.slice(atRel + 1)
  if (query.length > 40 || /[\s[\]()]/.test(query)) return null
  return { mode: 'mention', start: atAbs, end: safeCaret, query }
}

export function formatAgentMentionInsertion(item: AgentMentionItem): string {
  if (item.kind === 'tag') {
    const cleanTag = (item.tagValue || item.id).replace(/^#/, '')
    return `#${cleanTag} `
  }
  if (item.kind === 'project') {
    const safeTitle = item.title.replace(/[\r\n[\]]+/g, ' ').trim() || item.id
    return `@[${safeTitle}](weft://project/${item.id}) `
  }
  return `${formatReadableWeftRef(item.kind, item.id, item.title)} `
}

export async function fetchAgentMentionCandidates(
  signal?: AbortSignal,
): Promise<AgentMentionItem[]> {
  const [baseItems, projectsRes] = await Promise.all([
    fetchAllMentionCandidates(signal),
    listProjects(undefined, signal).catch(() => ({ items: [] })),
  ])
  const projectItems: AgentMentionItem[] = (projectsRes.items ?? [])
    .filter((p) => Boolean(p?.id))
    .map((p) => ({
      kind: 'project' as const,
      id: p.id,
      title: p.title?.trim() || p.id,
      subtitle: p.summary?.trim() || undefined,
      status: p.stage,
    }))

  const mappedBase: AgentMentionItem[] = baseItems.map((b) => ({
    kind: b.kind,
    id: b.id,
    title: b.title,
    subtitle: b.subtitle,
    thumbUrl: b.thumbUrl,
    mediaKind: b.mediaKind,
    sourceType: b.sourceType,
    color: b.color,
    status: b.status,
    tagValue: b.tagValue,
  }))
  return [...mappedBase, ...projectItems]
}

export function useAgentMentionCandidates(enabled: boolean): {
  items: AgentMentionItem[]
  loading: boolean
  error: boolean
  retry: () => void
} {
  const ctxQc = useContext(QueryClientContext)
  const query = useQuery(
    {
      queryKey: AGENT_MENTION_QUERY_KEY,
      queryFn: ({ signal }) => fetchAgentMentionCandidates(signal),
      enabled: enabled && Boolean(ctxQc),
      staleTime: 20_000,
      retry: false,
    },
    ctxQc ?? FALLBACK_QC,
  )
  return {
    items: query.data ?? [],
    loading: query.isLoading,
    error: query.isError,
    retry: () => void query.refetch(),
  }
}

export function useAgentSlashSkills(enabled: boolean): {
  items: CreatorSkillDTO[]
  error: boolean
  retry: () => void
} {
  const ctxQc = useContext(QueryClientContext)
  const query = useQuery(
    {
      queryKey: queryKeys.skills,
      queryFn: ({ signal }) => listSkills(signal),
      enabled: enabled && Boolean(ctxQc),
      staleTime: 30_000,
      retry: false,
    },
    ctxQc ?? FALLBACK_QC,
  )
  return { items: query.data?.items ?? [], error: query.isError, retry: () => void query.refetch() }
}

export function buildAgentSlashItems(
  skills: readonly CreatorSkillDTO[],
  t: TranslatorFn,
): AgentSlashItem[] {
  const locale = useI18nStore.getState().locale
  const builtins: AgentSlashItem[] = [
    {
      id: 'summarize',
      command: '/summarize',
      label: '/summarize',
      description: t('agentBar.cmdSummarize'),
      icon: 'summarize',
      skillSlug: 'distill-sparks',
      promptTemplate: t('agentBar.intentSummarizePrompt'),
    },
    {
      id: 'tag',
      command: '/tag',
      label: '/tag',
      description: t('agentBar.cmdTag'),
      icon: 'tag',
      skillSlug: 'auto-tagger',
      promptTemplate: t('agentBar.intentSuggestTagsPrompt'),
    },
    {
      id: 'translate',
      command: '/translate',
      label: '/translate',
      description: t('agentBar.cmdTranslate'),
      icon: 'translate',
      promptTemplate: t('agentBar.intentTranslatePrompt'),
    },
    {
      id: 'compare',
      command: '/compare',
      label: '/compare',
      description: locale === 'zh-CN' ? '在本机对照 2–6 项素材' : 'Compare 2–6 assets locally',
      icon: 'chart',
      action: 'compare',
    },
    {
      id: 'canvas',
      command: '/canvas',
      label: '/canvas',
      description: t('agentBar.cmdCanvas'),
      icon: 'canvas',
      action: 'add_canvas_note',
    },
    {
      id: 'research',
      command: '/research',
      label: '/research',
      description: t('agentBar.cmdResearch'),
      icon: 'research',
      promptTemplate: t('agentBar.cmdResearch'),
      action: 'research',
    },
    {
      id: 'new-task',
      command: '/new-task',
      label: '/new-task',
      description: t('agentBar.cmdNewTask'),
      icon: 'new-task',
      action: 'new_task',
    },
    {
      id: 'new-topic',
      command: '/new-topic',
      label: '/new-topic',
      description: t('agentBar.cmdNewTopic'),
      icon: 'new-topic',
      action: 'new_topic',
    },
    {
      id: 'undo',
      command: '/undo',
      label: '/undo',
      description: t('agentBar.cmdUndo'),
      icon: 'undo',
      action: 'undo',
    },
    // Structured output formats: attach clean OutputFormatChip instead of dumping raw schema text.
    {
      id: 'diagram',
      command: '/diagram',
      label: '/diagram',
      description: translateAgentCopy(locale, 'cmdDiagram'),
      icon: 'diagram',
      outputFormat: 'svg',
      promptTemplate: translateAgentCopy(locale, 'presetSvgPrompt'),
      fillPrompt: true,
    },
    {
      id: 'chart',
      command: '/chart',
      label: '/chart',
      description: translateAgentCopy(locale, 'cmdChart'),
      icon: 'chart',
      outputFormat: 'card',
      promptTemplate: translateAgentCopy(locale, 'presetCardPrompt'),
      fillPrompt: true,
    },
    {
      id: 'math',
      command: '/math',
      label: '/math',
      description: translateAgentCopy(locale, 'cmdMath'),
      icon: 'math',
      outputFormat: 'math',
      promptTemplate: translateAgentCopy(locale, 'presetMathPrompt'),
      fillPrompt: true,
    },
  ]

  const isZh = locale === 'zh-CN'
  const markdownBlocks: AgentSlashItem[] = [
    {
      id: 'md-code',
      command: '/code',
      label: isZh ? '代码块' : 'Code Block',
      description: isZh ? '插入语法高亮代码块 (```lang)' : 'Insert fenced code block (```lang)',
      customIcon: 'lucide:code-2',
      category: 'markdown',
      markdownBlock: 'code',
    },
    {
      id: 'md-checklist',
      command: '/todo',
      label: isZh ? '待办清单' : 'Checklist',
      description: isZh ? '插入可勾选待办清单 (- [ ])' : 'Insert interactive checklist (- [ ])',
      customIcon: 'lucide:check-square',
      category: 'markdown',
      markdownBlock: 'checklist',
    },
    {
      id: 'md-table',
      command: '/table',
      label: isZh ? '表格' : 'Table',
      description: isZh ? '插入 Markdown 对照表格' : 'Insert Markdown comparison table',
      customIcon: 'lucide:layout-grid',
      category: 'markdown',
      markdownBlock: 'table',
    },
    {
      id: 'md-math',
      command: '/latex',
      label: isZh ? 'LaTeX 公式' : 'Math Block',
      description: isZh ? '插入独立 KaTeX 公式块 ($$)' : 'Insert display KaTeX math block ($$)',
      customIcon: 'lucide:sigma',
      category: 'markdown',
      markdownBlock: 'math',
    },
    {
      id: 'md-quote',
      command: '/quote',
      label: isZh ? '引用块' : 'Quote',
      description: isZh ? '插入引用段落 (> )' : 'Insert blockquote (> )',
      customIcon: 'lucide:file-text',
      category: 'markdown',
      markdownBlock: 'quote',
    },
    {
      id: 'md-divider',
      command: '/divider',
      label: isZh ? '分割线' : 'Divider',
      description: isZh ? '插入水平分割线 (---)' : 'Insert horizontal divider (---)',
      customIcon: 'lucide:layers',
      category: 'markdown',
      markdownBlock: 'divider',
    },
  ]

  const seen = new Set([...builtins.map((b) => b.id), ...markdownBlocks.map((b) => b.id)])
  const skillItems: AgentSlashItem[] = []

  for (const sk of skills) {
    if (!sk.slug?.trim() || sk.enabled === false || seen.has(sk.slug)) continue
    seen.add(sk.slug)
    const meta = localizeSkillMeta(sk, t)
    if (!meta.name?.trim()) continue
    skillItems.push({
      id: sk.slug,
      command: `/${sk.slug}`,
      label: meta.name,
      description: meta.description ?? '',
      icon: 'skill',
      customIcon: sk.icon ? (sk.icon.includes(':') || /\p{Extended_Pictographic}/u.test(sk.icon) ? sk.icon : `lucide:${sk.icon}`) : undefined,
      skillSlug: sk.slug,
      isSkill: true,
      category: 'skill',
    })
  }

  return [...builtins.map((item) => ({ ...item, category: 'command' as const })), ...skillItems, ...markdownBlocks]
}
