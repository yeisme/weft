import { Check, Circle, GripVertical, Sparkles } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import {
  writeCanvasEntityDragPayload,
  type CanvasEntityPayload,
} from './canvasEntityPayload'

export interface CanvasNodeHeaderRowProps {
  node: CanvasNodeDTO
  readOnly: boolean
  isNote: boolean
  selected?: boolean
  /** Identity dot color (a `swatches.ts` hex, or `--ink-3` for untinted cards). */
  dot: string
  noteColorLabel?: string
  noteColorAria: string
  displayTitle: string
  titleDraft: string
  linkedTask?: TaskDTO
  entityPayload?: CanvasEntityPayload
  collapseAria: string
  onTitleChange: (next: string) => void
  onTitleBlur: () => void
  onToggleTaskDone?: (task: TaskDTO) => void
  onToggleCollapse: () => void
  onSendToAgent?: () => void
  renderCollapseIcon: () => React.ReactNode
}

/**
 * Non-frame card header: identity dot (or task toggle), inline note title, entity drag/send
 * actions, and the collapse affordance.
 */
export function CanvasNodeHeaderRow({
  node,
  readOnly,
  isNote,
  selected = false,
  dot,
  noteColorLabel,
  noteColorAria,
  displayTitle,
  titleDraft,
  linkedTask,
  entityPayload,
  collapseAria,
  onTitleChange,
  onTitleBlur,
  onToggleTaskDone,
  onToggleCollapse,
  onSendToAgent,
  renderCollapseIcon,
}: CanvasNodeHeaderRowProps) {
  const { st } = useM13SpatialT()
  const hoverReveal = selected
    ? 'opacity-100'
    : 'md:opacity-0 group-hover/node:opacity-100 focus-visible:opacity-100'

  return (
    <div className="flex items-center justify-between gap-1.5">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {node.kind === 'task' && linkedTask ? (
          <button
            type="button"
            disabled={readOnly}
            data-testid={`canvas-task-toggle-${linkedTask.id}`}
            aria-label={st('canvas.checklistDone')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onToggleTaskDone?.(linkedTask)
            }}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors duration-[var(--dur-micro)] cursor-pointer disabled:opacity-45 md:h-4 md:w-4 ${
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
            style={{ backgroundColor: dot }}
            title={noteColorLabel}
            aria-label={isNote && noteColorLabel ? noteColorAria : undefined}
          />
        )}

        {isNote && !readOnly ? (
          <input
            value={titleDraft}
            aria-label={st('canvas.kindNote')}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onTitleChange(e.target.value)}
            onBlur={onTitleBlur}
            className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[var(--ink)]"
          />
        ) : (
          <span
            className={`truncate text-xs font-semibold ${
              linkedTask?.status === 'done' ? 'text-[var(--ink-3)] line-through' : 'text-[var(--ink)]'
            }`}
          >
            {displayTitle}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {entityPayload && (
          <span
            draggable
            role="button"
            tabIndex={0}
            aria-label={st('canvas.dragEntityAria')}
            title={st('canvas.dragEntityAria')}
            data-testid={`canvas-node-drag-entity-${node.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onDragStart={(e) => {
              e.stopPropagation()
              writeCanvasEntityDragPayload(e.dataTransfer, entityPayload)
            }}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] md:h-5 md:w-5 cursor-grab active:cursor-grabbing ${hoverReveal}`}
          >
            <GripVertical className="h-3 w-3" />
          </span>
        )}

        {onSendToAgent && !readOnly && (
          <button
            type="button"
            aria-label={st('canvas.sendToAgent')}
            title={st('canvas.sendToAgent')}
            data-testid={`canvas-node-send-agent-${node.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onSendToAgent()
            }}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--signal-bg)] hover:text-[var(--signal)] md:h-5 md:w-5 cursor-pointer ${hoverReveal}`}
          >
            <Sparkles className="h-3 w-3" />
          </button>
        )}

        <button
          type="button"
          aria-label={collapseAria}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onToggleCollapse()
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-opacity duration-[var(--dur-micro)] group-hover/node:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:opacity-100 md:h-5 md:w-5 md:opacity-0 cursor-pointer"
        >
          {renderCollapseIcon()}
        </button>
      </div>
    </div>
  )
}
