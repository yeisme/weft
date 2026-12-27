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

/** What the scheduled research of a topic has to say. Nothing, as long as it is on and did what it should. */
export type TopicNews = 'running' | 'paused' | 'failed' | 'needsAttention'
