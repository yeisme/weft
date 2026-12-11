import type {
  ModuleKind,
  ModuleStatus,
  TopicDTO,
  TopicStatus,
} from '../../api/endpoints/topics'
import type { BadgeTone } from '../../components/ui/Badge'
import { PAPER_SWATCH_HEXES } from '../../design/swatches'
import type { TranslationKey } from '../../i18n'

export const TOPIC_STATUSES: readonly TopicStatus[] = ['active', 'paused', 'archived']
export const MODULE_KINDS: readonly ModuleKind[] = [
  'design',
  'code',
  'content',
  'release',
  'research',
]
export const MODULE_STATUSES: readonly ModuleStatus[] = ['todo', 'active', 'done']

/** Topic identity colors now reference the shared 12 paper swatches (design system §2.7). */
export const TOPIC_COLOR_PRESETS: readonly string[] = PAPER_SWATCH_HEXES

export function topicStatusLabelKey(status: TopicStatus): TranslationKey {
  switch (status) {
    case 'paused':
      return 'topics.statusPaused'
    case 'archived':
      return 'topics.statusArchived'
    default:
      return 'topics.statusActive'
  }
}

export function topicStatusTone(status: TopicStatus): BadgeTone {
  switch (status) {
    case 'paused':
      return 'star'
    case 'archived':
      return 'neutral'
    default:
      return 'ok'
  }
}

export function moduleKindLabelKey(kind: ModuleKind): TranslationKey {
  switch (kind) {
    case 'code':
      return 'topics.kindCode'
    case 'content':
      return 'topics.kindContent'
    case 'release':
      return 'topics.kindRelease'
    case 'research':
      return 'topics.kindResearch'
    default:
      return 'topics.kindDesign'
  }
}

export function moduleKindTone(kind: ModuleKind): BadgeTone {
  switch (kind) {
    case 'code':
      return 'signal'
    case 'release':
      return 'ok'
    case 'research':
      return 'star'
    default:
      return 'neutral'
  }
}

export function moduleStatusLabelKey(status: ModuleStatus): TranslationKey {
  switch (status) {
    case 'active':
      return 'topics.moduleStatusActive'
    case 'done':
      return 'topics.moduleStatusDone'
    default:
      return 'topics.moduleStatusTodo'
  }
}

export function moduleStatusTone(status: ModuleStatus): BadgeTone {
  switch (status) {
    case 'active':
      return 'signal'
    case 'done':
      return 'ok'
    default:
      return 'neutral'
  }
}

export function computeTopicProgress(topic: TopicDTO): {
  doneModules: number
  totalModules: number
  pct: number
} {
  const mods = topic.modules ?? []
  const totalModules = mods.length
  const doneModules = mods.filter((m) => m.status === 'done').length
  const pct = totalModules > 0 ? Math.round((doneModules / totalModules) * 100) : 0
  return { doneModules, totalModules, pct }
}

export type TopicWatchCadence = 'realtime' | 'daily' | 'weekly'

export function loadTopicWatchCadence(topicId: string): TopicWatchCadence {
  if (typeof window === 'undefined') return 'daily'
  try {
    const raw = window.localStorage.getItem(`weft:topic-cadence:${topicId}`)
    if (raw === 'realtime' || raw === 'daily' || raw === 'weekly') return raw
  } catch {
    // ignore storage errors
  }
  return 'daily'
}

export function saveTopicWatchCadence(topicId: string, cadence: TopicWatchCadence): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`weft:topic-cadence:${topicId}`, cadence)
  } catch {
    // ignore storage errors
  }
}

export function countTopicLinkedAssets(topic: TopicDTO): number {
  const ids = new Set<string>()
  if (topic.cover_asset_id) ids.add(topic.cover_asset_id)
  for (const mod of topic.modules ?? []) {
    for (const aid of mod.asset_ids ?? []) ids.add(aid)
  }
  return ids.size
}
