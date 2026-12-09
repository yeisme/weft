import { useEffect, useRef } from 'react'
import { FileText, Layers, Loader2, Play, Radar, Star, StickyNote } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { formatReadableSnippet } from '../search/searchMetaFormat'
import { computeTopicProgress } from '../topics/topicHelpers'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'
import {
  taskPriorityLabelKey,
  taskPriorityTone,
  taskStatusLabelKey,
  taskStatusTone,
} from './taskHelpers'

export interface CanvasNodeBodyProps {
  node: CanvasNodeDTO
  readOnly: boolean
  runningTaskId: string | null
  linkedTask?: TaskDTO
  linkedAsset?: AssetDTO
  linkedTopic?: TopicDTO
  linkedDigest?: ResearchDigestDTO
  noteBody: string
  autoFocusNote?: boolean
  onNoteAutoFocused?: () => void
  onNoteBodyChange: (body: string) => void
  onNoteBlur: () => void
  onRunAgent?: (task: TaskDTO) => void
}

export function CanvasNodeBody({
  node,
  readOnly,
  runningTaskId,
  linkedTask,
  linkedAsset,
  linkedTopic,
  linkedDigest,
  noteBody,
  autoFocusNote = false,
  onNoteAutoFocused,
  onNoteBodyChange,
  onNoteBlur,
  onRunAgent: onStageDispatch,
}: CanvasNodeBodyProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!autoFocusNote || node.kind !== 'note' || readOnly) return
    const el = noteTextareaRef.current
    if (!el) return
    el.focus()
    onNoteAutoFocused?.()
  }, [autoFocusNote, node.kind, onNoteAutoFocused, readOnly])

  if (node.kind === 'task') {
    const taskDesc = formatReadableSnippet(linkedTask?.description_md || node.body_md || '')
    return (
      <>
        {taskDesc && (
          <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
            {taskDesc}
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 pt-1">
          <div className="flex items-center gap-1">
            {linkedTask && (
              <>
                <Badge tone={taskPriorityTone(linkedTask.priority)} className="text-[9.5px]">
                  {t(taskPriorityLabelKey(linkedTask.priority))}
                </Badge>
                <Badge tone={taskStatusTone(linkedTask.status)} className="text-[9.5px]">
                  {t(taskStatusLabelKey(linkedTask.status))}
                </Badge>
              </>
            )}
          </div>
          {linkedTask && !readOnly && (
            <button
              type="button"
              data-testid={`canvas-node-run-agent-${node.id}`}
              disabled={runningTaskId === linkedTask.id}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onStageDispatch?.(linkedTask)
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:border-[var(--signal-border)] hover:bg-[var(--signal-bg)] disabled:opacity-45 cursor-pointer"
            >
              {runningTaskId === linkedTask.id ? (
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
              ) : (
                <Play className="h-2.5 w-2.5" />
              )}
              <span>{t('tasks.runAgent')}</span>
            </button>
          )}
        </div>
      </>
    )
  }

  if (node.kind === 'asset') {
    const mk = linkedAsset ? resolveAssetMediaKind(linkedAsset) : 'document'
    const visual = mk === 'image' || mk === 'video'
    const thumb = linkedAsset
      ? linkedAsset.thumb_url || resolveAssetMediaUrl(linkedAsset.id, 'thumb256')
      : node.ref_id
        ? resolveAssetMediaUrl(node.ref_id, 'thumb256')
        : ''
    return (
      <>
        {visual && thumb ? (
          <div className="min-h-0 flex-1 overflow-hidden rounded-[9px] border border-[var(--line)] bg-[var(--bg-rail)]">
            <img
              src={thumb}
              alt={linkedAsset?.title || node.title}
              draggable={false}
              className="h-full w-full object-cover"
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 items-start gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)]/80 p-2 text-[11px] text-[var(--ink-2)]">
            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
            <p className="line-clamp-3 leading-relaxed">
              {formatReadableSnippet(
                linkedAsset?.summary || linkedAsset?.excerpt || node.body_md || '',
              ) || st('canvas.kindAsset')}
            </p>
          </div>
        )}
        <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)]">
          <span>{linkedAsset ? t(`stage.${linkedAsset.stage}` as const) : st('canvas.kindAsset')}</span>
          {linkedAsset && linkedAsset.rating > 0 && (
            <span className="inline-flex items-center gap-0.5 font-mono text-[var(--star)]">
              <Star className="h-2.5 w-2.5 fill-current" />
              {linkedAsset.rating}
            </span>
          )}
        </div>
      </>
    )
  }

  if (node.kind === 'note') {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-1">
        <textarea
          ref={noteTextareaRef}
          value={noteBody}
          disabled={readOnly}
          data-testid={`canvas-note-textarea-${node.id}`}
          placeholder={st('canvas.notePlaceholder')}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => onNoteBodyChange(e.target.value)}
          onBlur={onNoteBlur}
          className="min-h-0 w-full flex-1 resize-none rounded-[8px] border border-transparent bg-transparent text-[11.5px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line)] focus:bg-[var(--bg-surface)]/70 focus:p-1.5 focus:outline-none"
        />
        <div className="flex items-center gap-1 text-[10px] text-[var(--ink-3)]">
          <StickyNote className="h-2.5 w-2.5" />
          <span>{st('canvas.kindNote')}</span>
        </div>
      </div>
    )
  }

  if (node.kind === 'digest') {
    const digestPreview = formatReadableSnippet(
      linkedDigest?.diff_highlights?.[0] || linkedDigest?.summary_md || node.body_md || '',
    )
    return (
      <>
        <p className="line-clamp-3 text-[11px] leading-relaxed text-[var(--ink-2)]">
          {digestPreview}
        </p>
        <div className="mt-auto flex items-center justify-between text-[10px] text-[var(--ink-3)]">
          <span className="inline-flex items-center gap-1 text-[var(--signal)]">
            <Radar className="h-3 w-3" />
            <span>{st('canvas.kindDigest')}</span>
          </span>
          {linkedDigest && !linkedDigest.read_at && (
            <span className="h-2 w-2 rounded-full bg-[var(--signal)]" />
          )}
        </div>
      </>
    )
  }

  const progress = linkedTopic ? computeTopicProgress(linkedTopic) : null
  return (
    <>
      {(linkedTopic?.description || node.body_md) && (
        <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
          {linkedTopic?.description || node.body_md}
        </p>
      )}
      {progress && (
        <div className="mt-auto space-y-1">
          <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)]">
            <span className="inline-flex items-center gap-1">
              <Layers className="h-2.5 w-2.5" />
              <span>
                {t('topics.modulesProgress', {
                  done: progress.doneModules,
                  total: progress.totalModules,
                })}
              </span>
            </span>
            <span className="font-mono">{progress.pct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
            <div
              className="h-full rounded-full"
              style={{
                width: `${progress.pct}%`,
                backgroundColor: linkedTopic?.color || 'var(--signal)',
              }}
            />
          </div>
        </div>
      )}
    </>
  )
}
