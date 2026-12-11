import { useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Check, ChevronDown, ChevronRight, Circle } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM18SpacesT, type M18SpacesKey } from '../../i18n/m18SpacesCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import {
  canvasTintBgOverlay,
  canvasTintClasses,
  effectiveNodeHeight,
  resolveNodeVariant,
  resolveNoteColor,
  type CanvasNoteColor,
  type CanvasNodeVariant,
} from './canvasHelpers'
import { CanvasAudioNodeBody } from './CanvasAudioNodeBody'
import { CanvasConnectPorts } from './CanvasConnectPorts'
import { CanvasNodeBody } from './CanvasNodeBody'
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
  onOpenNodeDetail: (node: CanvasNodeDTO) => void
  onSetVariant?: (node: CanvasNodeDTO, variant: CanvasNodeVariant) => void
}

const NOTE_COLOR_LABEL_KEY: Record<CanvasNoteColor, M18SpacesKey> = {
  cream: 'noteColorCream',
  sage: 'noteColorSage',
  mist: 'noteColorMist',
  clay: 'noteColorClay',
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
  onOpenNodeDetail,
  onSetVariant,
}: CanvasNodeCardProps) {
  const { st } = useM13SpatialT()
  const spt = useM18SpacesT()
  const { m20t } = useM20CanvasT()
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
  const tint = canvasTintClasses(node.color, node.kind)
  const tintBg = canvasTintBgOverlay(node.color, node.kind)
  const noteColor = resolveNoteColor(node.color, node.kind)
  const variant = resolveNodeVariant(node)
  const zIndex = isFrame ? Math.max(1, node.z_index) : 20 + Math.max(1, node.z_index)

  const ringClass = isConnectTarget || searchMatched
    ? 'ring-2 ring-[var(--signal)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
    : selected
      ? 'ring-2 ring-[var(--signal)]'
      : ''

  const surfaceClass = isFrame
    ? `rounded-[18px] border border-[var(--line-strong)] ${tint.border} bg-[var(--bg-surface)]/45`
    : `weft-sticky flex flex-col rounded-[14px] border ${tint.border} ${tint.surface} shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)]`

  return (
    <div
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
      style={{ left: node.x, top: node.y, width: node.w || 260, height, zIndex }}
      className={`group/node absolute select-none ${
        animatePosition ? 'transition-[left,top,box-shadow] duration-200' : 'transition-shadow'
      } ${surfaceClass} ${ringClass}`}
    >
      {tintBg && (
        <div
          className={`pointer-events-none absolute inset-0 ${
            isFrame ? 'rounded-[17px]' : 'rounded-[13px]'
          }`}
          style={{ backgroundColor: tintBg, opacity: isFrame ? 0.35 : 1 }}
        />
      )}

      {isFrame ? (
        <div className="relative z-10 flex h-full flex-col">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink)] shadow-2xs">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tint.dot }} />
              <span className="truncate">{node.title || st('canvas.kindFrame')}</span>
              {containedCount > 0 && (
                <span className="rounded-full bg-[var(--bg-well)] px-1.5 font-mono text-[9.5px] tabular-nums text-[var(--ink-2)]">
                  {spt('frameChildCount', { count: containedCount })}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label={st('canvas.toggleCollapse')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onToggleCollapse(node)
              }}
              className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--bg-surface)]/90 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
            >
              {node.collapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>
          {!node.collapsed && node.body_md && (
            <p className="px-3.5 text-[11px] text-[var(--ink-3)]">{node.body_md}</p>
          )}
        </div>
      ) : (
        <div className="relative z-10 flex h-full min-h-0 flex-col overflow-hidden p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {node.kind === 'task' && linkedTask ? (
                <button
                  type="button"
                  disabled={readOnly}
                  data-testid={`canvas-task-toggle-${linkedTask.id}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggleTaskDone?.(linkedTask)
                  }}
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border cursor-pointer disabled:opacity-45 ${
                    linkedTask.status === 'done'
                      ? 'border-[var(--ok)] bg-[var(--ok)] text-white'
                      : 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-transparent hover:border-[var(--ink)]'
                  }`}
                >
                  {linkedTask.status === 'done' ? (
                    <Check className="h-2.5 w-2.5 stroke-[2.5]" />
                  ) : (
                    <Circle className="h-2.5 w-2.5" />
                  )}
                </button>
              ) : (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: tint.dot }}
                  aria-label={
                    isNote && noteColor
                      ? spt('noteColorAria', { name: spt(NOTE_COLOR_LABEL_KEY[noteColor]) })
                      : undefined
                  }
                />
              )}

              {isNote && !readOnly ? (
                <input
                  value={activeNoteTitle}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    setNoteDraft({ key: draftKey, title: e.target.value, body: activeNoteBody })
                  }
                  onBlur={commitNoteIfChanged}
                  className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[var(--ink)] focus:outline-none"
                />
              ) : (
                <span
                  className={`truncate text-xs font-semibold ${
                    linkedTask?.status === 'done'
                      ? 'text-[var(--ink-3)] line-through'
                      : 'text-[var(--ink)]'
                  }`}
                >
                  {linkedTask?.title ||
                    linkedAsset?.title ||
                    linkedTopic?.name ||
                    linkedDigest?.title ||
                    node.title}
                </span>
              )}
            </div>

            <button
              type="button"
              aria-label={st('canvas.toggleCollapse')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onToggleCollapse(node)
              }}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] opacity-0 transition-opacity group-hover/node:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              {node.collapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>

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
                  onNoteAutoFocused={onNoteAutoFocused}
                  onNoteBodyChange={(body) =>
                    setNoteDraft({ key: draftKey, title: activeNoteTitle, body })
                  }
                  onNoteBlur={commitNoteIfChanged}
                  onRunAgent={onRunAgent}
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
          aria-label="Resize card"
          data-testid={`canvas-resize-${node.id}`}
          onPointerDown={(e) => onStartResize(node, e)}
          className="absolute right-1 bottom-1 z-30 h-3.5 w-3.5 rounded-[4px] opacity-0 transition-opacity group-hover/node:opacity-100 cursor-nwse-resize"
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3 text-[var(--ink-3)]">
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
