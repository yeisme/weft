import { useMemo, useState } from 'react'
import { ArrowLeft, FilePlus2, LayoutDashboard, Pencil, Plus } from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { ModuleKind, TopicDTO, TopicModuleDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useWindowTitle } from '../../app/windowTitle'
import {
  computeTopicProgress,
  MODULE_KINDS,
  moduleKindLabelKey,
  topicStatusLabelKey,
  topicStatusTone,
} from './topicHelpers'
import { ResearchWatchPanel } from './ResearchWatchPanel'
import { TopicModuleCard } from './TopicModuleCard'

type KindFilter = 'all' | ModuleKind

export interface TopicModuleWorkspaceProps {
  topic: TopicDTO
  tasks: readonly TaskDTO[]
  assetsById: Map<string, AssetDTO>
  projectsById: Map<string, CreatorProjectDTO>
  highlightedModuleId?: string | null
  highlightedDigestId?: string | null
  readOnly: boolean
  onBack: () => void
  onOpenSpatialCanvas?: () => void
  onCreateBrief?: () => void
  onEditTopic: () => void
  onNewModule: () => void
  onEditModule: (mod: TopicModuleDTO) => void
  onToggleTask: (task: TaskDTO) => Promise<void>
  onQuickAddTask: (moduleId: string, title: string) => Promise<boolean | void>
  onOpenAsset: (assetId: string) => void
  onOpenProject: (projectId: string) => void
  onOpenTask: (taskId: string) => void
}

export function TopicModuleWorkspace({
  topic,
  tasks,
  assetsById,
  projectsById,
  highlightedModuleId,
  highlightedDigestId,
  readOnly,
  onBack,
  onOpenSpatialCanvas,
  onCreateBrief,
  onEditTopic,
  onNewModule,
  onEditModule,
  onToggleTask,
  onQuickAddTask,
  onOpenAsset,
  onOpenProject,
  onOpenTask,
}: TopicModuleWorkspaceProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  useWindowTitle(topic.name, 2)

  const modules = useMemo(() => topic.modules ?? [], [topic.modules])
  const filteredModules = useMemo(
    () => (kindFilter === 'all' ? modules : modules.filter((m) => m.kind === kindFilter)),
    [kindFilter, modules],
  )
  const { doneModules, totalModules, pct } = computeTopicProgress(topic)
  const openTasks = tasks.filter((item) => item.status !== 'done').length

  const tasksByModule = useMemo(() => {
    const map = new Map<string, TaskDTO[]>()
    for (const item of tasks) {
      if (!item.module_id) continue
      const list = map.get(item.module_id) ?? []
      list.push(item)
      map.set(item.module_id, list)
    }
    return map
  }, [tasks])

  return (
    <PageFrame
      testId="topic-module-workspace"
      leading={
        <Button size="xs" variant="secondary" data-testid="topic-back-btn" onClick={onBack}>
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t('topics.backToTopics')}</span>
        </Button>
      }
      title={
        <span className="inline-flex items-center gap-2">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: topic.color || 'var(--signal)' }}
          />
          <span className="truncate">{topic.name}</span>
          <Badge tone={topicStatusTone(topic.status)} className="text-[10px]">
            {t(topicStatusLabelKey(topic.status))}
          </Badge>
        </span>
      }
      subtitle={
        topic.description
          ? `${topic.description} · ${t('topics.modulesProgress', { done: doneModules, total: totalModules })} (${pct}%)`
          : `${t('topics.modulesProgress', { done: doneModules, total: totalModules })} · ${t('topics.tasksRatio', { open: openTasks, total: tasks.length })}`
      }
      bottomClearance
      actions={
        <>
          {onOpenSpatialCanvas && (
            <Button
              size="sm"
              variant="secondary"
              data-testid="topic-open-canvas-btn"
              onClick={onOpenSpatialCanvas}
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              <span>{st('ctx.openTopicCanvas')}</span>
            </Button>
          )}
          {!readOnly && onCreateBrief && (
            <Button
              size="sm"
              variant="secondary"
              data-testid="topic-create-brief-btn"
              onClick={onCreateBrief}
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>{m20t('topics.createBrief')}</span>
            </Button>
          )}
          {!readOnly && (
            <>
              <Button size="sm" variant="secondary" onClick={onEditTopic}>
                <Pencil className="h-3.5 w-3.5" />
                <span>{t('topics.editTopic')}</span>
              </Button>
              <Button size="sm" variant="secondary" data-testid="topic-new-module-btn" onClick={onNewModule}>
                <Plus className="h-3.5 w-3.5" />
                <span>{t('topics.newModule')}</span>
              </Button>
            </>
          )}
        </>
      }
      toolbar={
        <SegmentedPill<KindFilter>
          value={kindFilter}
          onChange={setKindFilter}
          size="xs"
          ariaLabel={t('topics.fieldKind')}
          options={[
            { value: 'all', label: t('topics.kindAll'), count: modules.length, testId: 'module-kind-filter-all' },
            ...MODULE_KINDS.map((k) => ({
              value: k,
              label: t(moduleKindLabelKey(k)),
              count: modules.filter((m) => m.kind === k).length,
              testId: `module-kind-filter-${k}`,
            })),
          ]}
        />
      }
    >
      {filteredModules.length === 0 ? (
        <div className="mx-auto my-12 max-w-md at-card p-6 text-center">
          <p className="text-xs leading-relaxed text-[var(--ink-2)]">{t('topics.noModules')}</p>
          {!readOnly && (
            <div className="mt-4">
              <Button size="sm" variant="secondary" onClick={onNewModule}>
                <Plus className="h-3.5 w-3.5" />
                <span>{t('topics.newModule')}</span>
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="@container">
          <div data-testid="topic-modules-grid" className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
            {filteredModules.map((mod) => (
              <TopicModuleCard
                key={mod.id}
                mod={mod}
                tasks={tasksByModule.get(mod.id) ?? []}
                assetsById={assetsById}
                linkedProject={mod.project_id ? projectsById.get(mod.project_id) : undefined}
                highlighted={highlightedModuleId === mod.id}
                readOnly={readOnly}
                onEditModule={() => onEditModule(mod)}
                onToggleTask={onToggleTask}
                onQuickAddTask={(title) => onQuickAddTask(mod.id, title)}
                onOpenAsset={onOpenAsset}
                onOpenProject={onOpenProject}
                onOpenTask={onOpenTask}
              />
            ))}
          </div>
        </div>
      )}

      <ResearchWatchPanel
        targetKind="topic"
        targetId={topic.id}
        defaultName={topic.name}
        highlightedDigestId={highlightedDigestId}
        assetsById={assetsById}
        readOnly={readOnly}
        onOpenAsset={onOpenAsset}
      />
    </PageFrame>
  )
}
