import { useState } from 'react'
import { createPortal } from 'react-dom'
import { MapPin } from 'lucide-react'
import type { StudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import type { AttachedEntity } from './agentEntities'
import { renderEntityFallbackIcon } from './AgentMentionResults'

const JUMP_FLASH_CLASS = 'weft-jump-flash'
const JUMP_FLASH_DURATION_MS = 1300
const flashTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>()

function escapeAttrValue(raw: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(raw)
  }
  return raw.replace(/["\\]/g, '\\$&')
}

function buildSelectorsForEntity(entity: AttachedEntity): string[] {
  const id = escapeAttrValue(entity.id)
  switch (entity.kind) {
    case 'asset':
      return [
        `[data-testid="asset-tile-${id}"]`,
        `[data-testid="timeline-row-${id}"]`,
        `[data-testid="asset-list-row-${id}"]`,
      ]
    case 'task':
      return [
        `[data-testid="task-card-${id}"]`,
        `[data-testid="task-row-${id}"]`,
        `[data-task-id="${id}"]`,
      ]
    case 'topic':
      return [
        `[data-testid="topic-card-${id}"]`,
        `[data-testid="topic-bento-${id}"]`,
        `[data-topic-id="${id}"]`,
      ]
    case 'project':
      return [
        `[data-testid="project-card-${id}"]`,
        `[data-testid="build-project-${id}"]`,
        `[data-project-id="${id}"]`,
      ]
    case 'tag':
      return [
        `[data-testid="tag-chip-${id}"]`,
        `[data-testid="tag-card-${id}"]`,
        `[data-tag-value="${id}"]`,
      ]
    case 'module':
      return [`[data-testid="module-card-${id}"]`, `[data-module-id="${id}"]`]
    default:
      return []
  }
}

function findEntityElement(entity: AttachedEntity): HTMLElement | null {
  if (typeof document === 'undefined') return null
  for (const sel of buildSelectorsForEntity(entity)) {
    try {
      const el = document.querySelector<HTMLElement>(sel)
      if (el) return el
    } catch {
      // Ignore malformed selectors for unexpected IDs.
    }
  }
  return null
}

function triggerElementFlash(el: HTMLElement): void {
  const existing = flashTimers.get(el)
  if (existing !== undefined) clearTimeout(existing)
  el.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  el.classList.remove(JUMP_FLASH_CLASS)
  // Restart animation cleanly if already flashing.
  void el.offsetWidth
  el.classList.add(JUMP_FLASH_CLASS)
  const timer = setTimeout(() => {
    el.classList.remove(JUMP_FLASH_CLASS)
    flashTimers.delete(el)
  }, JUMP_FLASH_DURATION_MS)
  flashTimers.set(el, timer)
}

function fallbackRouteForEntity(entity: AttachedEntity): string {
  switch (entity.kind) {
    case 'asset':
      return `/library?asset=${encodeURIComponent(entity.id)}`
    case 'task':
      return '/tasks'
    case 'topic':
      return '/topics'
    case 'project':
      return `/build/${encodeURIComponent(entity.id)}`
    case 'tag':
      return `/library?q=${encodeURIComponent(`tag:${entity.id.replace(/^#/, '')}`)}`
    default:
      return '/library'
  }
}

export function jumpToEntity(
  entity: AttachedEntity,
  opts?: {
    locale?: StudioLocale
    navigate?: (to: string) => void
  },
): boolean {
  const ui = useUIStore.getState()
  const locale = opts?.locale ?? 'zh-CN'

  if (entity.kind === 'asset') {
    ui.setSelectedAssetId(entity.id)
  }

  const target = findEntityElement(entity)
  if (target) {
    triggerElementFlash(target)
    return true
  }

  const route = fallbackRouteForEntity(entity)
  if (opts?.navigate) {
    opts.navigate(route)
    setTimeout(() => {
      const delayed = findEntityElement(entity)
      if (delayed) triggerElementFlash(delayed)
    }, 240)
  }
  ui.pushToast({
    tone: 'info',
    title: locale === 'zh-CN' ? `已定位：${entity.title}` : `Located: ${entity.title}`,
  })
  return false
}

export function formatEntityKindBadge(entity: AttachedEntity, locale: StudioLocale): string {
  const isZh = locale === 'zh-CN'
  if (entity.kind === 'asset') {
    if (entity.mediaKind === 'image') return isZh ? '图像资产' : 'Image'
    if (entity.mediaKind === 'audio') return isZh ? '音频资产' : 'Audio'
    if (entity.mediaKind === 'video') return isZh ? '视频资产' : 'Video'
    if (entity.mediaKind === 'document') return isZh ? '文档资产' : 'Document'
    return isZh ? '资产' : 'Asset'
  }
  switch (entity.kind) {
    case 'task':
      return isZh ? '任务' : 'Task'
    case 'topic':
      return isZh ? '主题' : 'Topic'
    case 'project':
      return isZh ? '项目' : 'Project'
    case 'tag':
      return isZh ? '标签' : 'Tag'
    case 'module':
      return isZh ? '模块' : 'Module'
    default:
      return entity.kind
  }
}

export interface EntityChipPreviewPos {
  left: number
  bottom: number
}

const PREVIEW_WIDTH = 236
const PREVIEW_GAP = 8

/** Rows that can already lie between a chip and the page above it: quick intents and the live run strip. */
const ROWS_ABOVE_CHIP = '[data-testid="floating-quick-intents"], [data-testid="floating-live-run-strip"]'

/**
 * Anchors the preview above its chip. When one of the rows above the composer crosses the same columns the
 * preview is held above that row instead, so it never covers (or is cut by) the quick intents.
 */
export function computeChipPreviewPos(anchor: HTMLElement): EntityChipPreviewPos {
  const rect = anchor.getBoundingClientRect()
  const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight || 800 : 800
  const left = Math.max(PREVIEW_GAP, Math.min(rect.left, vw - PREVIEW_WIDTH - PREVIEW_GAP))
  const right = left + PREVIEW_WIDTH

  let ceiling = rect.top
  if (typeof document !== 'undefined') {
    for (const row of document.querySelectorAll(ROWS_ABOVE_CHIP)) {
      const r = row.getBoundingClientRect()
      const crosses = r.width > 0 && r.left < right + PREVIEW_GAP && r.right > left - PREVIEW_GAP
      if (crosses && r.top < rect.top) ceiling = Math.min(ceiling, r.top)
    }
  }
  return { left, bottom: Math.max(PREVIEW_GAP, vh - ceiling + PREVIEW_GAP) }
}

export function EntityChipPreviewCard({
  entity,
  pos,
  locale,
  thumbFailed,
}: {
  entity: AttachedEntity
  pos: EntityChipPreviewPos
  locale: StudioLocale
  thumbFailed: boolean
}) {
  const isZh = locale === 'zh-CN'
  // The pill only loads thumbnails for images, so a missing one for a document is first noticed here.
  const [broken, setBroken] = useState(false)
  const showThumb = Boolean(entity.thumbUrl) && !thumbFailed && !broken

  const card = (
    <div
      role="tooltip"
      data-testid="entity-chip-preview"
      data-side="top"
      style={{ left: pos.left, bottom: pos.bottom }}
      className="weft-popover-enter pointer-events-none fixed z-[var(--z-popover)] w-[236px] rounded-[var(--radius-card)] border p-2.5 text-left"
    >
      <div className="flex items-start gap-2.5">
        {showThumb ? (
          <img
            src={entity.thumbUrl}
            alt=""
            onError={() => setBroken(true)}
            className="h-10 w-10 shrink-0 rounded-[8px] bg-[var(--bg-well)] object-cover"
          />
        ) : (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bg-well)] text-[var(--ink-2)]">
            {renderEntityFallbackIcon(entity)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[10px] leading-[14px] text-[var(--ink-3)]">{formatEntityKindBadge(entity, locale)}</div>
          <div className="line-clamp-2 text-xs font-semibold leading-snug text-[var(--ink)]">
            {entity.title}
          </div>
          {entity.subtitle && (
            <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--ink-2)]">
              {entity.subtitle}
            </div>
          )}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1 border-t border-[var(--line)] pt-1.5 text-[10px] text-[var(--ink-3)]">
        <MapPin className="h-2.5 w-2.5 shrink-0" />
        <span>{isZh ? '点击定位闪烁' : 'Click to jump & highlight'}</span>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(card, document.body) : card
}
