import { ExternalLink, FileText, Layers, Loader2, Play, Radar, Star } from 'lucide-react'
import { Link, useInRouterContext } from 'react-router-dom'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import type { NonAssetEntityKind } from '../../components/markdown/markdownTokens'
import {
  renderInlineMarkdown,
  type InlineMarkdownHandlers,
} from '../../components/markdown/WeftMarkdownInline'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { computeTopicProgress } from '../topics/topicHelpers'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'
import { CanvasNoteBody } from './CanvasNoteBody'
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
  assetTitleMap?: Record<string, string>
  onNoteAutoFocused?: () => void
  onNoteBodyChange: (body: string) => void
  onNoteBlur: () => void
  onRunAgent?: (task: TaskDTO) => void
  onOpenAsset?: (assetId: string) => void
  onOpenTaskId?: (taskId: string) => void
  onOpenTopic?: (topicId: string) => void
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
  assetTitleMap,
  onNoteAutoFocused,
  onNoteBodyChange,
  onNoteBlur,
  onRunAgent: onStageDispatch,
  onOpenAsset,
  onOpenTaskId,
  onOpenTopic,
}: CanvasNodeBodyProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const inRouter = useInRouterContext()

  const handleEntityClick = (kind: NonAssetEntityKind, id: string) => {
    if (kind === 'task') onOpenTaskId?.(id)
    else if (kind === 'topic' || kind === 'module') onOpenTopic?.(id)
  }

  const inlineHandlers: InlineMarkdownHandlers = {
    assetTitleMap,
    onAssetClick: onOpenAsset,
    onEntityClick: onOpenTaskId || onOpenTopic ? handleEntityClick : undefined,
  }

  if (node.kind === 'task') {
    const taskRaw = (linkedTask?.description_md || node.body_md || '').trim()
    return (
      <>
        {taskRaw && (
          <div className="line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
            {renderInlineMarkdown(taskRaw, `task-desc-${node.id}`, inlineHandlers)}
          </div>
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
    const assetRaw = (linkedAsset?.summary || linkedAsset?.excerpt || node.body_md || '').trim()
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
            <div className="line-clamp-3 leading-relaxed">
              {assetRaw
                ? renderInlineMarkdown(assetRaw, `asset-sum-${node.id}`, inlineHandlers)
                : st('canvas.kindAsset')}
            </div>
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
      <CanvasNoteBody
        node={node}
        readOnly={readOnly}
        noteBody={noteBody}
        autoFocusNote={autoFocusNote}
        assetTitleMap={assetTitleMap}
        onNoteAutoFocused={onNoteAutoFocused}
        onNoteBodyChange={onNoteBodyChange}
        onNoteBlur={onNoteBlur}
        onOpenAsset={onOpenAsset}
        onEntityClick={onOpenTaskId || onOpenTopic ? handleEntityClick : undefined}
      />
    )
  }

  if (node.kind === 'digest') {
    const digestRaw = (
      linkedDigest?.diff_highlights?.[0] ||
      linkedDigest?.summary_md ||
      node.body_md ||
      ''
    ).trim()
    return (
      <>
        <div className="line-clamp-3 text-[11px] leading-relaxed text-[var(--ink-2)]">
          {digestRaw ? renderInlineMarkdown(digestRaw, `digest-${node.id}`, inlineHandlers) : null}
        </div>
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

  if (node.kind === 'prototype') {
    const protoId = typeof node.meta?.prototype_id === 'string' ? node.meta.prototype_id : ''
    const device = typeof node.meta?.device_type === 'string' ? node.meta.device_type : 'desktop'
    return (
      <>
        <div className="line-clamp-3 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)]/80 p-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
          {node.body_md?.trim() || st('canvas.kindPrototype')}
        </div>
        <div className="mt-auto flex items-center justify-between gap-1.5 pt-1 text-[10px] text-[var(--ink-3)]">
          <Badge tone="signal" className="text-[9.5px]">
            {device}
          </Badge>
          {protoId &&
            (inRouter ? (
              <Link
                to={`/prototypes/${protoId}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:border-[var(--signal-border)]"
              >
                <ExternalLink className="h-2.5 w-2.5" />
                <span>{st('canvas.kindPrototype')}</span>
              </Link>
            ) : (
              <a
                href={`/prototypes/${protoId}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:border-[var(--signal-border)]"
              >
                <ExternalLink className="h-2.5 w-2.5" />
                <span>{st('canvas.kindPrototype')}</span>
              </a>
            ))}
        </div>
      </>
    )
  }

  const progress = linkedTopic ? computeTopicProgress(linkedTopic) : null
  const topicRaw = (linkedTopic?.description || node.body_md || '').trim()
  return (
    <>
      {topicRaw && (
        <div className="line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
          {renderInlineMarkdown(topicRaw, `topic-${node.id}`, inlineHandlers)}
        </div>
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
