import { useContext, useMemo } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { encodePathSegment, request } from '../../api/client'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, MediaKind, ProjectAssetLinkDTO, TagItemDTO } from '../../api/types.gen'
import { formatReadableWeftRef } from './markdownTokens'

const FALLBACK_QUERY_CLIENT = new QueryClient()

export type MentionEntityKind = 'asset' | 'task' | 'topic' | 'module' | 'tag'
export type MentionFilterTab = 'all' | MentionEntityKind

export interface MentionCandidate {
  kind: MentionEntityKind
  id: string
  title: string
  subtitle?: string
  thumbUrl?: string
  mediaKind?: MediaKind
  sourceType?: string
  color?: string
  status?: string
  priority?: string
  tagValue?: string
  count?: number
}

export interface MentionTrigger {
  mode: 'mention' | 'slash'
  start: number
  end: number
  query: string
}

export interface PopoverRect {
  top: number
  left: number
  width: number
}

export const MENTION_CANDIDATES_QUERY_KEY = ['markdown', 'mention-candidates'] as const

export interface SyncProjectTasksResult {
  synced: number
  created: number
  updated: number
  markdown_updated?: boolean
}

interface RawTaskRecord {
  id: string
  title: string
  status?: string
  priority?: string
}

interface RawModuleRecord {
  id: string
  topic_id?: string
  name: string
  summary?: string
  kind?: string
  status?: string
}

interface RawTopicRecord {
  id: string
  name: string
  description?: string
  color?: string
  status?: string
  modules?: RawModuleRecord[]
}

function asArray<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[]
  if (payload && typeof payload === 'object' && Array.isArray((payload as { items?: unknown }).items)) {
    return (payload as { items: T[] }).items
  }
  return []
}

export async function fetchMentionAssets(signal?: AbortSignal): Promise<MentionCandidate[]> {
  try {
    const res = await request<{ items?: AssetDTO[] } | AssetDTO[]>('/api/v1/vault/assets?limit=60', {
      signal,
    })
    return asArray<AssetDTO>(res)
      .filter((a) => Boolean(a?.id))
      .map((a) => ({
        kind: 'asset' as const,
        id: a.id,
        title: a.title?.trim() || a.id,
        subtitle: a.summary?.trim() || undefined,
        thumbUrl: a.thumb_url || resolveAssetMediaUrl(a.id, 'thumb256'),
        mediaKind: a.blob?.media_kind,
        sourceType: a.source_type,
      }))
  } catch {
    return []
  }
}

export async function fetchMentionTasks(signal?: AbortSignal): Promise<MentionCandidate[]> {
  try {
    const res = await request<{ items?: RawTaskRecord[] } | RawTaskRecord[]>('/api/v1/tasks', {
      signal,
    })
    return asArray<RawTaskRecord>(res)
      .filter((item) => Boolean(item?.id))
      .map((item) => ({
        kind: 'task' as const,
        id: item.id,
        title: item.title?.trim() || item.id,
        status: item.status,
        priority: item.priority,
      }))
  } catch {
    return []
  }
}

export async function fetchMentionTopicsAndModules(
  signal?: AbortSignal,
): Promise<{ topics: MentionCandidate[]; modules: MentionCandidate[] }> {
  try {
    const res = await request<
      { items?: RawTopicRecord[]; modules?: RawModuleRecord[] } | RawTopicRecord[]
    >('/api/v1/topics', { signal })
    const rawTopics = asArray<RawTopicRecord>(res)
    const topicNameById = new Map<string, { name: string; color?: string }>()
    const topics: MentionCandidate[] = []
    const modules: MentionCandidate[] = []
    const seenModuleIds = new Set<string>()

    for (const topic of rawTopics) {
      if (!topic?.id) continue
      const title = topic.name?.trim() || topic.id
      topicNameById.set(topic.id, { name: title, color: topic.color })
      topics.push({
        kind: 'topic',
        id: topic.id,
        title,
        subtitle: topic.description?.trim() || undefined,
        color: topic.color,
        status: topic.status,
      })
      for (const mod of topic.modules ?? []) {
        if (!mod?.id || seenModuleIds.has(mod.id)) continue
        seenModuleIds.add(mod.id)
        modules.push({
          kind: 'module',
          id: mod.id,
          title: mod.name?.trim() || mod.id,
          subtitle: title,
          color: topic.color,
          status: mod.status,
        })
      }
    }

    if (res && !Array.isArray(res) && Array.isArray(res.modules)) {
      for (const mod of res.modules) {
        if (!mod?.id || seenModuleIds.has(mod.id)) continue
        seenModuleIds.add(mod.id)
        const parent = mod.topic_id ? topicNameById.get(mod.topic_id) : undefined
        modules.push({
          kind: 'module',
          id: mod.id,
          title: mod.name?.trim() || mod.id,
          subtitle: parent?.name || mod.summary?.trim() || undefined,
          color: parent?.color,
          status: mod.status,
        })
      }
    }

    return { topics, modules }
  } catch {
    return { topics: [], modules: [] }
  }
}

export async function fetchMentionTags(signal?: AbortSignal): Promise<MentionCandidate[]> {
  try {
    const res = await request<{ items?: TagItemDTO[] } | TagItemDTO[]>('/api/v1/tags', { signal })
    return asArray<TagItemDTO>(res)
      .filter((tg) => Boolean(tg?.value || tg?.key))
      .map((tg) => {
        const label = tg.value ? formatTagLabel({ ns: tg.ns || 'tag', value: tg.value }) : tg.key
        return {
          kind: 'tag' as const,
          id: tg.key || label,
          title: `#${label}`,
          tagValue: label,
          count: tg.count,
          color: tg.color,
        }
      })
  } catch {
    return []
  }
}

export async function fetchAllMentionCandidates(signal?: AbortSignal): Promise<MentionCandidate[]> {
  const [assets, tasks, { topics, modules }, tags] = await Promise.all([
    fetchMentionAssets(signal),
    fetchMentionTasks(signal),
    fetchMentionTopicsAndModules(signal),
    fetchMentionTags(signal),
  ])
  return [...assets, ...tasks, ...topics, ...modules, ...tags]
}

export async function syncProjectTasks(
  projectId: string,
  markdownDoc?: string,
): Promise<SyncProjectTasksResult> {
  const res = await request<Record<string, unknown>>(
    `/api/v1/projects/${encodePathSegment(projectId)}:sync-tasks`,
    {
      method: 'POST',
      body: markdownDoc !== undefined ? { markdown_doc: markdownDoc } : {},
    },
  )
  const created = typeof res?.created === 'number' ? res.created : 0
  const updated = typeof res?.updated === 'number' ? res.updated : 0
  const explicitSynced =
    typeof res?.synced === 'number'
      ? res.synced
      : typeof res?.total === 'number'
        ? res.total
        : Array.isArray(res?.items)
          ? res.items.length
          : created + updated
  return {
    synced: explicitSynced,
    created,
    updated,
    markdown_updated: Boolean(res?.markdown_updated),
  }
}

export function useMentionCandidates(
  enabled: boolean,
  projectAssets?: ProjectAssetLinkDTO[],
): { candidates: MentionCandidate[]; loading: boolean } {
  const ctxQueryClient = useContext(QueryClientContext)
  const query = useQuery(
    {
      queryKey: MENTION_CANDIDATES_QUERY_KEY,
      queryFn: ({ signal }) => fetchAllMentionCandidates(signal),
      enabled: enabled && Boolean(ctxQueryClient),
      staleTime: 30_000,
      retry: false,
    },
    ctxQueryClient ?? FALLBACK_QUERY_CLIENT,
  )

  const candidates = useMemo(() => {
    const projectAssetCandidates: MentionCandidate[] = (projectAssets ?? []).map((link) => ({
      kind: 'asset',
      id: link.asset_id,
      title: link.asset?.title?.trim() || link.asset_id,
      subtitle: link.asset?.summary?.trim() || undefined,
      thumbUrl: link.asset?.thumb_url || resolveAssetMediaUrl(link.asset_id, 'thumb256'),
      mediaKind: link.asset?.blob?.media_kind,
    }))
    const seenAssets = new Set(projectAssetCandidates.map((c) => c.id))
    const remote = (query.data ?? []).filter(
      (item) => !(item.kind === 'asset' && seenAssets.has(item.id)),
    )
    return [...projectAssetCandidates, ...remote]
  }, [projectAssets, query.data])

  return { candidates, loading: query.isLoading }
}

const MENTION_PREFIX_RE = /[\s（(【[：:，,、；;。.!?！？…>*-]/u

export function detectMentionTrigger(
  value: string,
  caret: number,
  enableSlash = true,
): MentionTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, value.length))
  const lineStart = value.lastIndexOf('\n', safeCaret - 1) + 1
  const beforeOnLine = value.slice(lineStart, safeCaret)

  // 1. Check line-start `/` slash block command
  if (enableSlash) {
    const slashMatch = /^(\s*)\/([^\s/]{0,24})$/.exec(beforeOnLine)
    if (slashMatch) {
      return {
        mode: 'slash',
        start: lineStart + slashMatch[1].length,
        end: safeCaret,
        query: slashMatch[2],
      }
    }
  }

  // 2. Check inline `@` mention trigger
  const atRelIdx = beforeOnLine.lastIndexOf('@')
  if (atRelIdx === -1) return null

  const atAbsIdx = lineStart + atRelIdx
  const prevChar = atAbsIdx > 0 ? value[atAbsIdx - 1] : ''
  if (prevChar !== '' && !MENTION_PREFIX_RE.test(prevChar)) return null

  const query = beforeOnLine.slice(atRelIdx + 1)
  if (query.length > 40 || /[\s[\]()]/.test(query)) return null

  return {
    mode: 'mention',
    start: atAbsIdx,
    end: safeCaret,
    query,
  }
}

export function formatCandidateInsertion(candidate: MentionCandidate): string {
  if (candidate.kind === 'tag') {
    const tagVal = (candidate.tagValue || candidate.id).replace(/^#/, '')
    return `#${tagVal} `
  }
  return `${formatReadableWeftRef(candidate.kind, candidate.id, candidate.title)} `
}

const MIRROR_STYLE_PROPS = [
  'boxSizing',
  'width',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'lineHeight',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'tabSize',
] as const

export function measureTextareaCaretCoords(
  textarea: HTMLTextAreaElement,
  caretPos: number,
  popoverWidth: number,
  popoverHeight: number,
): PopoverRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const width = Math.min(popoverWidth, Math.max(240, vw - 24))
  const rect = textarea.getBoundingClientRect()

  let caretLeft = rect.left + 16
  let caretBottom = rect.top + 28
  let caretTop = rect.top + 8

  if (typeof document !== 'undefined' && typeof window !== 'undefined' && rect.width > 0) {
    const mirror = document.createElement('div')
    const computed = window.getComputedStyle(textarea)
    mirror.style.position = 'fixed'
    mirror.style.visibility = 'hidden'
    mirror.style.pointerEvents = 'none'
    mirror.style.whiteSpace = 'pre-wrap'
    mirror.style.wordWrap = 'break-word'
    mirror.style.overflowWrap = 'break-word'
    mirror.style.top = '-9999px'
    mirror.style.left = '-9999px'
    for (const prop of MIRROR_STYLE_PROPS) {
      mirror.style[prop] = computed[prop]
    }
    mirror.textContent = textarea.value.slice(0, caretPos)
    const marker = document.createElement('span')
    marker.textContent = '\u200b'
    mirror.appendChild(marker)
    document.body.appendChild(mirror)

    const lineHeight = Number.parseFloat(computed.lineHeight) || 20
    caretLeft = rect.left + marker.offsetLeft - textarea.scrollLeft
    caretTop = rect.top + marker.offsetTop - textarea.scrollTop
    caretBottom = caretTop + lineHeight

    document.body.removeChild(mirror)
  }

  const left = Math.max(12, Math.min(caretLeft, vw - width - 12))
  const top =
    caretBottom + 6 + popoverHeight <= vh - 12
      ? Math.max(12, caretBottom + 6)
      : Math.max(12, Math.min(caretTop - popoverHeight - 6, vh - popoverHeight - 12))

  return { top, left, width }
}
