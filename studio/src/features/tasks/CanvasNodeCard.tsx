import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { getSwatchLabel } from '../../design/swatches'
import { useI18nStore } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useCanvasCopyT } from './canvasCopy'
import {
  canvasTint,
  effectiveNodeHeight,
  resolveNodeVariant,
  resolveNoteColor,
  type CanvasNodeVariant,
} from './canvasHelpers'
import { CanvasAudioNodeBody } from './CanvasAudioNodeBody'
import { CanvasNodeFrameHeader } from './CanvasNodeFrameHeader'
import { CanvasNodeHeaderRow } from './CanvasNodeHeaderRow'
import { CanvasConnectPorts } from './CanvasConnectPorts'
import { CanvasNodeBody } from './CanvasNodeBody'
import { buildCanvasEntityPayload } from './canvasEntityPayload'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'

export interface CanvasNodeCardProps {
  node: CanvasNodeDTO
  selected: boolean
  searchMatched?: boolean
  animatePosition?: boolean
  autoFocusNote?: boolean
  onNoteAutoFocused?: () => void
  isConnectTarget: boolean
  readOnly: boolean
  runningTaskId: string | null
  linkedTask?: TaskDTO
  linkedAsset?: AssetDTO
  linkedTopic?: TopicDTO
  linkedDigest?: ResearchDigestDTO
  containedCount?: number
  onPointerDownNode: (node: CanvasNodeDTO, e: ReactPointerEvent<HTMLDivElement>) => void
  onStartResize: (node: CanvasNodeDTO, e: ReactPointerEvent<HTMLButtonElement>) => void
  onStartConnect: (
    node: CanvasNodeDTO,
    portWorldX: number,
    portWorldY: number,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => void
  onFinishConnect: (targetNodeId: string) => void
  onContextMenuNode: (e: ReactMouseEvent, node: CanvasNodeDTO) => void
  onToggleCollapse: (node: CanvasNodeDTO) => void
  onInlineSaveNote: (node: CanvasNodeDTO, title: string, bodyMd: string) => void
  onToggleTaskDone?: (task: TaskDTO) => void
  onRunAgent?: (task: TaskDTO) => void
  onSendToAgent?: (node: CanvasNodeDTO) => void
  onOpenNodeDetail: (node: CanvasNodeDTO) => void
  onOpenAsset?: (assetId: string) => void
  onOpenTaskId?: (taskId: string) => void
  onOpenTopic?: (topicId: string) => void
  assetTitleMap?: Record<string, string>
  onSetVariant?: (node: CanvasNodeDTO, variant: CanvasNodeVariant) => void
  /** Keyboard movement (#9): one grid cell per arrow press, `step * 4` with Shift. */
  onNudge?: (node: CanvasNodeDTO, dx: number, dy: number) => void
  onFocusNode?: (node: CanvasNodeDTO) => void
  nudgeStep?: number
}

export function CanvasNodeCard({
  node,
  selected,
  searchMatched = false,
  animatePosition = false,
  autoFocusNote = false,
  onNoteAutoFocused,
  isConnectTarget,
  readOnly,
  runningTaskId,
  linkedTask,
  linkedAsset,
  linkedTopic,
  linkedDigest,
  containedCount = 0,
  onPointerDownNode,
  onStartResize,
  onStartConnect,
  onFinishConnect,
  onContextMenuNode,
  onToggleCollapse,
  onInlineSaveNote,
  onToggleTaskDone,
  onRunAgent,
  onSendToAgent,
  onOpenNodeDetail,
  onOpenAsset,
  onOpenTaskId,
  onOpenTopic,
  assetTitleMap,
  onSetVariant,
  onNudge,
  onFocusNode,
  nudgeStep = 16,
}: CanvasNodeCardProps) {
  const { st } = useM13SpatialT()
  const spt = useM18SpacesT()
  const { m20t } = useM20CanvasT()
  const locale = useI18nStore((s) => s.locale)
  const ct = useCanvasCopyT()
  // Keep world coordinates authoritative for hit testing. Only the delta moves on auto-layout.
  const cardRef = useRef<HTMLDivElement>(null)
  const previous = useRef({ x: node.x, y: node.y })
  useLayoutEffect(() => {
    const card = cardRef.current
    const dx = previous.current.x - node.x
    const dy = previous.current.y - node.y
    previous.current = { x: node.x, y: node.y }
    if (!card || !animatePosition || (!dx && !dy)) return
    card.style.setProperty('--from-x', `${dx}px`)
    card.style.setProperty('--from-y', `${dy}px`)
    card.classList.add('weft-arrange')
    return () => {
      card.classList.remove('weft-arrange')
      card.style.removeProperty('--from-x')
      card.style.removeProperty('--from-y')
    }
  }, [animatePosition, node.x, node.y])

  const draftKey = `${node.id}:${node.updated_at}`
  const [noteDraft, setNoteDraft] = useState<{ key: string; title: string; body: string }>({
    key: draftKey,
    title: node.title,
    body: node.body_md ?? '',
  })

  const activeNoteTitle = noteDraft.key === draftKey ? noteDraft.title : node.title
  const activeNoteBody = noteDraft.key === draftKey ? noteDraft.body : (node.body_md ?? '')

  const commitNoteIfChanged = () => {
    if (activeNoteTitle !== node.title || activeNoteBody !== (node.body_md ?? '')) {
      onInlineSaveNote(node, activeNoteTitle, activeNoteBody)
    }
  }

  const isFrame = node.kind === 'frame'
  const isNote = node.kind === 'note'
  const isAudio =
    node.kind === 'asset' && linkedAsset ? resolveAssetMediaKind(linkedAsset) === 'audio' : false
  const height = effectiveNodeHeight(node)
  const tint = canvasTint(node.color, node.kind)
  const noteColor = resolveNoteColor(node.color, node.kind)
  const variant = resolveNodeVariant(node)
  const zIndex = isFrame ? Math.max(1, node.z_index) : 20 + Math.max(1, node.z_index)
  const displayTitle =
    linkedTask?.title || linkedAsset?.title || linkedTopic?.name || linkedDigest?.title || node.title
  const entityPayload = useMemo(
    () => buildCanvasEntityPayload(node, linkedTask, linkedAsset, linkedTopic, linkedDigest),
    [linkedAsset, linkedDigest, linkedTask, linkedTopic, node],
  )

  const ringClass = isConnectTarget || searchMatched
    ? 'ring-2 ring-[var(--signal)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
    : selected
      ? 'ring-2 ring-[var(--signal)]'
      : ''

  // Identity color comes from `design/swatches.ts` (never --ok / --signal / --danger), so a note
  // keeps the same color family in all five themes.
  const surfaceStyle = isFrame
    ? { backgroundColor: 'var(--bg-surface)', borderColor: 'var(--line-strong)' }
    : { backgroundColor: tint.surface, borderColor: tint.border }

  const surfaceClass = isFrame
    ? 'weft-canvas-frame rounded-[var(--radius-card)] border'
    : 'weft-sticky flex flex-col rounded-[var(--radius-card)] border shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)]'

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // Ignore keys typed into the inline title / note editors inside the card.
    if (e.target !== e.currentTarget) return
    if (readOnly) return
    const step = e.shiftKey ? nudgeStep * 4 : nudgeStep
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const delta = moves[e.key]
    if (delta) {
      e.preventDefault()
      onNudge?.(node, delta[0], delta[1])
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onFocusNode?.(node)
    }
  }

  return (
    <div
      ref={cardRef}
      data-testid={`canvas-node-${node.id}`}
      data-node-kind={node.kind}
      data-node-variant={!isFrame ? variant : undefined}
      data-node-color={noteColor ?? undefined}
      data-selected={selected ? 'true' : undefined}
      data-search-match={searchMatched ? 'true' : undefined}
      onPointerDown={(e) => onPointerDownNode(node, e)}
      onPointerUp={(e) => {
        if (isConnectTarget) {
          e.stopPropagation()
          onFinishConnect(node.id)
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        if (node.kind === 'note') return
        onOpenNodeDetail(node)
      }}
      onContextMenu={(e) => onContextMenuNode(e, node)}
      onKeyDown={handleKeyDown}
      onFocus={() => onFocusNode?.(node)}
      tabIndex={0}
      role="group"
      aria-label={ct('cardAria', { title: displayTitle || node.kind })}
      data-node-id={node.id}
      style={{ ...surfaceStyle, left: node.x, top: node.y, width: node.w || 260, height, zIndex }}
      className={`group/node absolute select-none ${surfaceClass} ${ringClass}`}
    >
      {isFrame && tint.frameWash && (
        <div
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{ backgroundColor: tint.frameWash }}
        />
      )}

      {isFrame ? (
        <CanvasNodeFrameHeader
          title={node.title}
          dot={tint.dot}
          containedCount={containedCount}
          collapsed={Boolean(node.collapsed)}
          fallbackLabel={st('canvas.kindFrame')}
          collapseAria={ct('toggleCollapseAria', { title: displayTitle || node.kind })}
          bodyMd={node.body_md}
          onToggleCollapse={() => onToggleCollapse(node)}
        />
      ) : (
        <div className="relative z-10 flex h-full min-h-0 flex-col overflow-hidden p-3">
          <CanvasNodeHeaderRow
            node={node}
            readOnly={readOnly}
            isNote={isNote}
            selected={selected}
            dot={tint.dot}
            noteColorLabel={
              tint.swatch ? getSwatchLabel(tint.swatch.hex, locale) : undefined
            }
            noteColorAria={
              tint.swatch
                ? spt('noteColorAria', { name: getSwatchLabel(tint.swatch.hex, locale) })
                : ''
            }
            displayTitle={displayTitle}
            titleDraft={activeNoteTitle}
            linkedTask={linkedTask}
            entityPayload={entityPayload}
            collapseAria={ct('toggleCollapseAria', { title: displayTitle || node.kind })}
            onTitleChange={(next) =>
              setNoteDraft({ key: draftKey, title: next, body: activeNoteBody })
            }
            onTitleBlur={commitNoteIfChanged}
            onToggleTaskDone={onToggleTaskDone}
            onToggleCollapse={() => onToggleCollapse(node)}
            onSendToAgent={onSendToAgent ? () => onSendToAgent(node) : undefined}
            renderCollapseIcon={() =>
              node.collapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )
            }
          />

          {variant !== 'sticky' && !node.collapsed && (
            <div className="mt-1.5 flex items-center justify-between gap-1.5">
              <span
                data-testid={`canvas-node-variant-badge-${node.id}`}
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${
                  variant === 'milestone'
                    ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
                    : 'bg-[var(--ok-bg)] text-[var(--ok)]'
                }`}
              >
                {variant === 'milestone'
                  ? m20t('canvas.nodeVariantMilestone')
                  : m20t('canvas.nodeVariantChecklist')}
              </span>
              {!readOnly && onSetVariant && (
                <button
                  type="button"
                  data-testid={`canvas-node-variant-cycle-${node.id}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    const next: CanvasNodeVariant =
                      variant === 'milestone' ? 'checklist' : 'sticky'
                    onSetVariant(node, next)
                  }}
                  className="text-[9.5px] text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
                >
                  {m20t('canvas.nodeVariantLabel')}
                </button>
              )}
            </div>
          )}

          {!node.collapsed && (
            <div className="mt-2 flex min-h-0 flex-1 flex-col justify-between gap-2 overflow-hidden">
              {isAudio && linkedAsset ? (
                <CanvasAudioNodeBody asset={linkedAsset} />
              ) : (
                <CanvasNodeBody
                  node={node}
                  readOnly={readOnly}
                  runningTaskId={runningTaskId}
                  linkedTask={linkedTask}
                  linkedAsset={linkedAsset}
                  linkedTopic={linkedTopic}
                  linkedDigest={linkedDigest}
                  noteBody={activeNoteBody}
                  autoFocusNote={autoFocusNote}
                  assetTitleMap={assetTitleMap}
                  onNoteAutoFocused={onNoteAutoFocused}
                  onNoteBodyChange={(body) =>
                    setNoteDraft({ key: draftKey, title: activeNoteTitle, body })
                  }
                  onNoteBlur={commitNoteIfChanged}
                  onRunAgent={onRunAgent}
                  onOpenAsset={onOpenAsset}
                  onOpenTaskId={onOpenTaskId}
                  onOpenTopic={onOpenTopic}
                />
              )}
            </div>
          )}
        </div>
      )}

      {!readOnly && !isFrame && (
        <CanvasConnectPorts node={node} height={height} onStartConnect={onStartConnect} />
      )}

      {!readOnly && !node.collapsed && (
        <button
          type="button"
          aria-label={ct('resizeAria')}
          data-testid={`canvas-resize-${node.id}`}
          onPointerDown={(e) => onStartResize(node, e)}
          className="absolute right-0 bottom-0 z-30 flex h-11 w-11 items-end justify-end rounded-[4px] text-[var(--ink-3)] transition-opacity duration-[var(--dur-micro)] group-hover/node:opacity-100 focus-visible:opacity-100 md:h-4 md:w-4 md:opacity-0 cursor-nwse-resize"
        >
          <svg viewBox="0 0 12 12" className="mb-1 mr-1 h-3 w-3" aria-hidden="true">
            <path
              d="M10 2 L2 10 M10 6 L6 10"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
    </div>
  )
}
