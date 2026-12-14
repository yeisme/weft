import { ArrowUpRight, CheckSquare, Columns3, LayoutDashboard, Plus } from 'lucide-react'
import type { CanvasBoardSummaryDTO } from '../../api/endpoints/canvas'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { CanvasBoardSelector, type ResolvedBoardMeta } from './CanvasBoardSelector'

export type TasksViewMode = 'canvas' | 'kanban' | 'checklist'

export interface TasksPageHeaderActionsProps {
  activeBoardId: string
  activeBoardMeta: ResolvedBoardMeta
  activeBoardNodeCount?: number
  boards: readonly CanvasBoardSummaryDTO[]
  topics: readonly TopicDTO[]
  projects: readonly CreatorProjectDTO[]
  readOnly: boolean
  hydrating: boolean
  viewMode: TasksViewMode
  openCount: number
  onSelectBoard: (boardId: string) => void
  onChangeViewMode: (mode: TasksViewMode) => void
  onJumpTopic: (topicId: string) => void
  onJumpProject: (projectId: string) => void
  onNewTask: () => void
}

export function TasksPageHeaderActions({
  activeBoardId,
  activeBoardMeta,
  activeBoardNodeCount,
  boards,
  topics,
  projects,
  readOnly,
  hydrating,
  viewMode,
  openCount,
  onSelectBoard,
  onChangeViewMode,
  onJumpTopic,
  onJumpProject,
  onNewTask,
}: TasksPageHeaderActionsProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()

  const jumpTarget =
    activeBoardMeta.kind === 'topic' && activeBoardMeta.topicId
      ? {
          label: st('canvas.boardOpenTopic'),
          onClick: () => onJumpTopic(activeBoardMeta.topicId!),
        }
      : activeBoardMeta.kind === 'project' && activeBoardMeta.projectId
        ? {
            label: st('canvas.boardOpenProject'),
            onClick: () => onJumpProject(activeBoardMeta.projectId!),
          }
        : null

  return (
    <>
      <CanvasBoardSelector
        activeBoardId={activeBoardId}
        activeNodeCount={viewMode === 'canvas' ? activeBoardNodeCount : undefined}
        boards={boards}
        topics={topics}
        projects={projects}
        readOnly={readOnly}
        hydrating={hydrating}
        onSelectBoard={onSelectBoard}
      />
      {jumpTarget && (
        <button
          type="button"
          data-testid="canvas-board-jump-btn"
          onClick={jumpTarget.onClick}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <span>{jumpTarget.label}</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      )}
      <SegmentedPill<TasksViewMode>
        value={viewMode}
        onChange={onChangeViewMode}
        size="xs"
        ariaLabel={t('tasks.viewToggleAria')}
        options={[
          {
            value: 'canvas',
            label: st('canvas.viewSpatial'),
            icon: <LayoutDashboard className="h-3 w-3" />,
            testId: 'tasks-view-canvas',
          },
          {
            value: 'kanban',
            label: m20t('tasks.viewKanban'),
            icon: <Columns3 className="h-3 w-3" />,
            count: openCount,
            testId: 'tasks-view-kanban',
          },
          {
            value: 'checklist',
            label: st('canvas.viewChecklist'),
            icon: <CheckSquare className="h-3 w-3" />,
            count: openCount,
            testId: 'tasks-view-checklist',
          },
        ]}
      />
      {!readOnly && (
        <Button size="sm" variant="primary" data-testid="tasks-new-btn" onClick={onNewTask}>
          <Plus className="h-3.5 w-3.5" />
          <span>{t('tasks.newTask')}</span>
        </Button>
      )}
    </>
  )
}
