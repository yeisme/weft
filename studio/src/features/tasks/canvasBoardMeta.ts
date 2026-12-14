import type { TopicDTO } from '../../api/endpoints/topics'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { getStageColor } from '../../design/stageColors'

export interface ResolvedBoardMeta {
  boardId: string
  label: string
  kind: 'default' | 'topic' | 'project' | 'custom'
  color: string
  topicId?: string
  projectId?: string
}

export function resolveCanvasBoardMeta(
  boardId: string,
  topics: readonly TopicDTO[],
  defaultLabel: string,
  projects: readonly CreatorProjectDTO[] = [],
): ResolvedBoardMeta {
  const clean = boardId.trim() || 'default'
  if (clean === 'default') {
    return { boardId: 'default', label: defaultLabel, kind: 'default', color: 'var(--signal)' }
  }
  if (clean.startsWith('topic:')) {
    const topicId = clean.slice('topic:'.length)
    const found = topics.find((tp) => tp.id === topicId)
    return {
      boardId: clean,
      label: found?.name || topicId,
      kind: 'topic',
      color: found?.color || 'var(--signal)',
      topicId,
    }
  }
  if (clean.startsWith('project:')) {
    const projectId = clean.slice('project:'.length)
    const found = projects.find((pr) => pr.id === projectId)
    return {
      boardId: clean,
      label: found?.title || projectId,
      kind: 'project',
      color: found ? getStageColor(found.stage) : 'var(--signal)',
      projectId,
    }
  }
  const display = clean.startsWith('custom:') ? clean.slice('custom:'.length) : clean
  return {
    boardId: clean,
    label: display || defaultLabel,
    kind: 'custom',
    color: 'var(--ink-3)',
  }
}

export function normalizeCustomBoardId(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[/:?#]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  if (!cleaned) return ''
  if (cleaned === 'default' || cleaned.startsWith('topic:') || cleaned.startsWith('project:')) {
    return `board-${cleaned.replace(/^(?:topic|project):/, '')}`
  }
  return cleaned
}
