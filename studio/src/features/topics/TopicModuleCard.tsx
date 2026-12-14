import { useState } from 'react'
import { ArrowUpRight, Check, Circle, FileText, Pencil, Plus } from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicModuleDTO } from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import {
  moduleKindLabelKey,
  moduleKindTone,
  moduleStatusLabelKey,
  moduleStatusTone,
} from './topicHelpers'

export interface TopicModuleCardProps {
  mod: TopicModuleDTO
  tasks: readonly TaskDTO[]
  assetsById: Map<string, AssetDTO>
  linkedProject?: CreatorProjectDTO
  highlighted: boolean
  readOnly: boolean
  onEditModule: () => void
  onToggleTask: (task: TaskDTO) => Promise<void>
  onQuickAddTask: (title: string) => Promise<boolean | void>
  onOpenAsset: (assetId: string) => void
  onOpenProject: (projectId: string) => void
  onOpenTask: (taskId: string) => void
}

function AssetMiniThumb({
  assetId,
  asset,
  onClick,
}: {
  assetId: string
  asset?: AssetDTO
  onClick: () => void
}) {
  const [failed, setFailed] = useState(false)
  const isVisual = asset?.blob?.media_kind === 'image' || asset?.blob?.media_kind === 'video'
  const label = asset?.title || assetId

  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className="relative h-11 w-14 shrink-0 overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] transition-colors hover:border-[var(--line-strong)] cursor-pointer"
    >
      {isVisual && !failed ? (
        <img
          src={asset?.thumb_url || resolveAssetMediaUrl(assetId, 'thumb256')}
          alt={label}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 px-1 text-[var(--ink-3)]">
          <FileText className="h-3 w-3" />
          <span className="max-w-full truncate text-[9px] text-[var(--ink-2)]">{label}</span>
        </div>
      )}
    </button>
  )
}

export function TopicModuleCard({
  mod,
  tasks,
  assetsById,
  linkedProject,
  highlighted,
  readOnly,
  onEditModule,
  onToggleTask,
  onQuickAddTask,
  onOpenAsset,
  onOpenProject,
  onOpenTask,
}: TopicModuleCardProps) {
  const { t } = useI18n()
  const [addingTask, setAddingTask] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const assetIds = mod.asset_ids ?? []
  const visibleTags = (mod.tags ?? []).slice(0, 3)

  const submitQuickTask = async () => {
    const clean = draftTitle.trim()
    if (!clean || submitting) return
    setSubmitting(true)
    try {
      const created = await onQuickAddTask(clean)
      if (created !== false) {
        setDraftTitle('')
        setAddingTask(false)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <article
      data-testid={`module-card-${mod.id}`}
      className={`weft-card-interactive flex flex-col justify-between gap-3.5 rounded-[16px] bg-[var(--bg-surface)] p-4 ${
        highlighted ? 'ring-2 ring-[var(--signal)]' : ''
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={moduleKindTone(mod.kind)} className="text-[10px]">
                {t(moduleKindLabelKey(mod.kind))}
              </Badge>
              <Badge tone={moduleStatusTone(mod.status)} className="text-[10px]">
                {t(moduleStatusLabelKey(mod.status))}
              </Badge>
            </div>
            <h3 className="mt-1.5 truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
              {mod.name}
            </h3>
            {mod.summary && (
              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--ink-2)]">
                {mod.summary}
              </p>
            )}
          </div>

          {!readOnly && (
            <Button size="xs" variant="ghost" data-testid={`module-edit-btn-${mod.id}`} onClick={onEditModule}>
              <Pencil className="h-3 w-3" />
              <span>{t('topics.editModule')}</span>
            </Button>
          )}
        </div>

        {assetIds.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
              {t('topics.attachedAssets')} ({assetIds.length})
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {assetIds.slice(0, 6).map((aid) => (
                <AssetMiniThumb key={aid} assetId={aid} asset={assetsById.get(aid)} onClick={() => onOpenAsset(aid)} />
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-medium text-[var(--ink-3)]">
              {t('topics.moduleTasks')} ({tasks.filter((x) => x.status === 'done').length}/{tasks.length})
            </span>
            {!readOnly && (
              <button
                type="button"
                data-testid={`module-add-task-btn-${mod.id}`}
                onClick={() => {
                  setAddingTask((v) => !v)
                  setDraftTitle('')
                }}
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--signal)] hover:underline cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>{t('topics.addModuleTask')}</span>
              </button>
            )}
          </div>

          {addingTask && !readOnly && (
            <div className="flex items-center gap-1.5">
              <input
                autoFocus
                data-testid={`module-quick-task-input-${mod.id}`}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); void submitQuickTask() }
                  else if (e.key === 'Escape') setAddingTask(false)
                }}
                placeholder={t('topics.quickTaskPlaceholder')}
                className="h-7 min-w-0 flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--ink)]"
              />
              <Button
                size="xs"
                variant="primary"
                disabled={submitting || !draftTitle.trim()}
                data-testid={`module-quick-task-submit-${mod.id}`}
                onClick={() => void submitQuickTask()}
              >
                {t('common.add')}
              </Button>
            </div>
          )}

          {tasks.length === 0 ? (
            <EmptyState variant="inline" title={t('topics.noModuleTasks')} className="px-0 py-0" />
          ) : (
            <div className="space-y-1">
              {tasks.map((task) => {
                const isDone = task.status === 'done'
                return (
                  <div
                    key={task.id}
                    data-testid={`module-task-${task.id}`}
                    className="flex items-center gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      disabled={readOnly}
                      data-testid={`module-task-toggle-${task.id}`}
                      onClick={() => void onToggleTask(task)}
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border cursor-pointer disabled:opacity-45 ${
                        isDone
                          ? 'border-[var(--ok)] bg-[var(--ok)] text-white'
                          : 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-transparent hover:border-[var(--ink)]'
                      }`}
                    >
                      {isDone ? <Check className="h-2.5 w-2.5 stroke-[2.5]" /> : <Circle className="h-2.5 w-2.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenTask(task.id)}
                      className={`min-w-0 flex-1 truncate text-left text-xs cursor-pointer hover:underline ${
                        isDone ? 'text-[var(--ink-3)] line-through' : 'text-[var(--ink)]'
                      }`}
                    >
                      {task.title}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {visibleTags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)]"
            >
              #{tag}
            </span>
          ))}
        </div>
        {mod.project_id && (
          <Button
            size="xs"
            variant="secondary"
            data-testid={`module-open-project-${mod.id}`}
            onClick={() => onOpenProject(mod.project_id!)}
          >
            <span className="max-w-[140px] truncate">{linkedProject?.title || t('topics.openProject')}</span>
            <ArrowUpRight className="h-3 w-3" />
          </Button>
        )}
      </div>
    </article>
  )
}
