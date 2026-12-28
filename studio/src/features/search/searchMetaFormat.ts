import type { SearchEntityKind } from '../../api/endpoints/search'
import type { StudioLocale, TranslationKey, TranslatorFn } from '../../i18n'

const WEFT_READABLE_MENTION_RE = /@\[([^\]]+)\]\(weft:\/\/[^)\s]+\)/g
const WEFT_BARE_URI_RE = /\bweft:\/\/[a-z]+\/[A-Za-z0-9._-]+/g

export function formatReadableSnippet(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(WEFT_READABLE_MENTION_RE, '@$1')
    .replace(WEFT_BARE_URI_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const STAGE_KEYS: Record<string, TranslationKey> = {
  spark: 'stage.spark',
  curated: 'stage.curated',
  building: 'stage.building',
  realized: 'stage.realized',
  monetized: 'stage.monetized',
}

const MEDIA_KEYS: Record<string, TranslationKey> = {
  image: 'media.image',
  document: 'media.document',
  video: 'media.video',
  audio: 'media.audio',
  interactive: 'media.interactive',
}

const SOURCE_KEYS: Record<string, TranslationKey> = {
  local: 'source.local',
  web: 'source.web',
  ai_chat: 'source.ai_chat',
  cli: 'source.cli',
}

const TASK_STATUS_KEYS: Record<string, TranslationKey> = {
  todo: 'tasks.statusTodo',
  in_progress: 'tasks.statusInProgress',
  review: 'tasks.statusReview',
  done: 'tasks.statusDone',
}

const TASK_PRIORITY_KEYS: Record<string, TranslationKey> = {
  p0: 'tasks.priorityP0',
  p1: 'tasks.priorityP1',
  p2: 'tasks.priorityP2',
  p3: 'tasks.priorityP3',
}

const TOPIC_STATUS_KEYS: Record<string, TranslationKey> = {
  active: 'topics.statusActive',
  paused: 'topics.statusPaused',
  archived: 'topics.statusArchived',
}

function localizeLicenseTier(raw: string, isZh: boolean): string | null {
  switch (raw.toLowerCase()) {
    case 'commercial':
      return isZh ? '商用授权' : 'Commercial'
    case 'personal':
      return isZh ? '个人授权' : 'Personal'
    case 'private':
      return isZh ? '私有项目' : 'Private'
    case 'open':
    case 'public':
      return isZh ? '公开免费' : 'Open'
    default:
      return null
  }
}

function localizeProviderMode(raw: string, isZh: boolean): string | null {
  switch (raw.toLowerCase()) {
    case 'offline_digest':
    case 'offline_fallback':
      return isZh ? '离线整理' : 'Offline digest'
    case 'starter_seed':
      return isZh ? '示例' : 'Sample'
    case 'acp_agent':
    case 'acp_stdio':
    case 'acp_remote':
    case 'byok':
      return isZh ? 'Agent 调研' : 'Agent synthesis'
    default:
      return raw ? (isZh ? '定期调研' : 'Research') : null
  }
}

export function formatSearchMetaChips(
  kind: SearchEntityKind,
  meta: Record<string, unknown> | undefined,
  t: TranslatorFn,
  locale: StudioLocale,
): string[] {
  if (!meta) return []
  const isZh = locale === 'zh-CN'
  const chips: string[] = []
  const push = (label: string | null | undefined) => {
    const clean = label?.trim()
    if (clean && !chips.includes(clean)) chips.push(clean)
  }

  if (kind === 'asset') {
    const stageKey = typeof meta.stage === 'string' ? STAGE_KEYS[meta.stage] : undefined
    if (stageKey) push(t(stageKey))
    const mediaKey = typeof meta.media_kind === 'string' ? MEDIA_KEYS[meta.media_kind] : undefined
    if (mediaKey) push(t(mediaKey))
    const srcKey = typeof meta.source_type === 'string' ? SOURCE_KEYS[meta.source_type] : undefined
    if (srcKey) push(t(srcKey))
    if (typeof meta.rating === 'number' && meta.rating > 0) push(`★ ${meta.rating}`)
    return chips.slice(0, 4)
  }

  if (kind === 'task') {
    const prioKey = typeof meta.priority === 'string' ? TASK_PRIORITY_KEYS[meta.priority] : undefined
    if (prioKey) push(t(prioKey))
    const stKey = typeof meta.status === 'string' ? TASK_STATUS_KEYS[meta.status] : undefined
    if (stKey) push(t(stKey))
    if (meta.assignee_kind === 'agent') push(t('tasks.assigneeAgent'))
    else if (meta.assignee_kind === 'user') push(t('tasks.assigneeUser'))
    return chips.slice(0, 3)
  }

  if (kind === 'topic') {
    const stKey = typeof meta.status === 'string' ? TOPIC_STATUS_KEYS[meta.status] : undefined
    if (stKey) push(t(stKey))
    if (typeof meta.module_count === 'number' && meta.module_count > 0) {
      push(isZh ? `${meta.module_count} 个模块` : `${meta.module_count} modules`)
    }
    if (typeof meta.open_task_count === 'number' && meta.open_task_count > 0) {
      push(isZh ? `${meta.open_task_count} 项待办` : `${meta.open_task_count} open`)
    }
    return chips.slice(0, 3)
  }

  if (kind === 'project') {
    const stageKey = typeof meta.stage === 'string' ? STAGE_KEYS[meta.stage] : undefined
    if (stageKey) push(t(stageKey))
    if (typeof meta.license_tier === 'string') {
      push(localizeLicenseTier(meta.license_tier, isZh))
    }
    return chips.slice(0, 3)
  }

  if (kind === 'prototype') {
    if (typeof meta.device_type === 'string' && meta.device_type) push(meta.device_type)
    if (typeof meta.screen_count === 'number' && meta.screen_count > 0) {
      push(isZh ? `${meta.screen_count} 屏` : `${meta.screen_count} screens`)
    }
    if (typeof meta.artifact_kind === 'string' && meta.artifact_kind) push(meta.artifact_kind)
    return chips.slice(0, 3)
  }

  if (kind === 'digest') {
    if (typeof meta.provider_mode === 'string') {
      push(localizeProviderMode(meta.provider_mode, isZh))
    }
    if (meta.target_kind === 'topic') push(t('search.entityTopic'))
    else if (meta.target_kind === 'asset') push(t('search.entityAsset'))
    if (meta.unread === true) push(isZh ? '未读' : 'Unread')
    return chips.slice(0, 3)
  }

  if (kind === 'tag') {
    if (typeof meta.count === 'number') push(t('common.itemsCount', { count: meta.count }))
    if (meta.pinned === true) push(isZh ? '已置顶' : 'Pinned')
    return chips.slice(0, 2)
  }

  return chips
}
