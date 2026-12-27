import { useMemo, useState, type ReactNode } from 'react'
import { CheckSquare, LayoutDashboard } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { ModuleKind, ModuleStatus, TopicDTO, TopicModuleDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { Kinds } from '../../components/page/PageBar'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { taskUrl } from '../tasks/taskPlace'
import { ResearchWatchPanel } from './ResearchWatchPanel'
import { computeTopicProgress, MODULE_KINDS, moduleKindLabelKey, topicStatusLabelKey } from './topicHelpers'
import { TopicModuleCard } from './TopicModuleCard'

export interface TopicModuleWorkspaceProps {
  topic: TopicDTO
  tasks: readonly TaskDTO[]
  assetsById: Map<string, AssetDTO>
  projectsById: Map<string, CreatorProjectDTO>
  highlightedModuleId?: string | null
  highlightedDigestId?: string | null
  readOnly: boolean
  notice?: ReactNode
  /** Everything that can be done with the topic, behind its name. */
  menu: readonly ContextMenuItem[]
  onBack: () => void
  onNewModule: () => void
  onEditModule: (module: TopicModuleDTO) => void
  onModuleStatus: (module: TopicModuleDTO, status: ModuleStatus) => void
  onQuickAddTask: (moduleId: string, title: string) => Promise<boolean | void>
  onOpenAsset: (assetId: string) => void
  onOpenProject: (projectId: string) => void
}

/** One topic: what it is about, its modules with their pictures and tasks, and what the scheduled research found. */
export function TopicModuleWorkspace({
  topic, tasks, assetsById, projectsById, highlightedModuleId, highlightedDigestId, readOnly, notice, menu, onBack, onNewModule, onEditModule, onModuleStatus, onQuickAddTask, onOpenAsset, onOpenProject,
}: TopicModuleWorkspaceProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const [kind, setKind] = useState<ModuleKind | 'all'>('all')
  const modules = useMemo(() => topic.modules ?? [], [topic.modules])
  const kinds = MODULE_KINDS.filter((value) => modules.some((module) => module.kind === value))
  const now = kind !== 'all' && kinds.includes(kind) ? kind : 'all'
  const shown = now === 'all' ? modules : modules.filter((module) => module.kind === now)
  const { doneModules, totalModules } = computeTopicProgress(topic)
  const open = tasks.filter((task) => task.status !== 'done').length
  const facts = [
    topic.status !== 'active' && t(topicStatusLabelKey(topic.status)),
    totalModules > 0 && (zh ? `${totalModules} 个模块，完成 ${doneModules} 个` : `${doneModules} of ${totalModules} modules done`),
    tasks.length > 0 && (open ? (zh ? `还有 ${open} 个待办` : `${open} open tasks`) : zh ? '任务都做完了' : 'every task is done'),
    ...(topic.tags ?? []).map((tag) => `#${tag}`),
  ].filter(Boolean)

  return (
    <PageFrame testId="topic-module-workspace" title={topic.name} words={topic.name} icon={topic.color ? <i className="weft-dot mr-0.5" style={{ background: topic.color }} /> : undefined}
      way={[{ id: 'topics', label: t('nav.topics'), onClick: onBack }]} menu={menu} menuLabel={topic.name}
      main={readOnly ? undefined : { label: t('topics.newModule'), onClick: onNewModule, testId: 'topic-new-module-btn' }}
      toolbar={kinds.length > 1 && (
        <Kinds label={t('topics.fieldKind')} value={now} onChange={setKind} options={[
          { value: 'all', label: zh ? '全部' : 'All', count: modules.length, testId: 'module-kind-filter-all' },
          ...kinds.map((value) => ({ value, label: t(moduleKindLabelKey(value)), count: modules.filter((module) => module.kind === value).length, testId: `module-kind-filter-${value}` })),
        ]} />
      )}
      actions={(
        <>
          <button type="button" className="weft-tool" data-testid="topic-open-tasks-btn" aria-label={zh ? '看它的任务' : 'Show its tasks'} onClick={() => navigate(taskUrl({ kind: 'topic', id: topic.id }, 'timeline'))}><CheckSquare className="h-4 w-4" /><span>{zh ? '任务' : 'Tasks'}</span></button>
          <button type="button" className="weft-tool" data-testid="topic-open-canvas-btn" aria-label={zh ? '在画布里打开' : 'Open on the board'} onClick={() => navigate(`/tasks?board=topic:${encodeURIComponent(topic.id)}`)}><LayoutDashboard className="h-4 w-4" /><span>{zh ? '画布' : 'Board'}</span></button>
        </>
      )}>
      {notice}
      <div className="weft-topic">
        {(topic.description || facts.length > 0) && (
          <div className="weft-topic-lead">
            {topic.description && <p>{topic.description}</p>}
            {facts.length > 0 && <small>{facts.join(' · ')}</small>}
          </div>
        )}
        {!modules.length ? (
          <EmptyState testId="topic-no-modules" title={t('topics.noModules')} action={readOnly ? undefined : { label: t('topics.newModule'), onClick: onNewModule, variant: 'secondary' }} />
        ) : (
          <div data-testid="topic-modules-grid" className="weft-modules">
            {shown.map((module) => (
              <TopicModuleCard key={module.id} module={module} tasks={tasks.filter((task) => task.module_id === module.id)} assetsById={assetsById} project={module.project_id ? projectsById.get(module.project_id) : undefined} highlighted={highlightedModuleId === module.id} readOnly={readOnly}
                onEdit={() => onEditModule(module)} onStatus={(status) => onModuleStatus(module, status)} onQuickAddTask={(title) => onQuickAddTask(module.id, title)} onOpenAsset={onOpenAsset} onOpenProject={onOpenProject} onOpenTask={(id) => navigate(`/tasks?task=${encodeURIComponent(id)}`)} />
            ))}
          </div>
        )}
        <ResearchWatchPanel targetKind="topic" targetId={topic.id} defaultName={topic.name} highlightedDigestId={highlightedDigestId} assetsById={assetsById} readOnly={readOnly} onOpenAsset={onOpenAsset} />
      </div>
    </PageFrame>
  )
}
