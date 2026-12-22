import {
  ArrowUpRight,
  CalendarRange,
  Columns3,
  LayoutDashboard,
  Plus,
  Rows3,
} from 'lucide-react'
import type { CanvasBoardSummaryDTO } from '../../api/endpoints/canvas'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { CanvasBoardSelector, type ResolvedBoardMeta } from './CanvasBoardSelector'

export type TasksViewMode = 'canvas' | 'timeline' | 'kanban' | 'swimlane' | 'checklist'
type PrimaryTasksViewMode = 'canvas' | 'timeline' | 'kanban' | 'swimlane'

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
  const { locale, t } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const isZh = locale === 'zh-CN'

  const showBoardControls = viewMode === 'canvas'
  const primaryMode: PrimaryTasksViewMode = viewMode === 'checklist' ? 'timeline' : viewMode

  const jumpTarget =
    showBoardControls && activeBoardMeta.kind === 'topic' && activeBoardMeta.topicId
      ? {
          label: st('canvas.boardOpenTopic'),
          onClick: () => onJumpTopic(activeBoardMeta.topicId!),
        }
      : showBoardControls && activeBoardMeta.kind === 'project' && activeBoardMeta.projectId
        ? {
            label: st('canvas.boardOpenProject'),
            onClick: () => onJumpProject(activeBoardMeta.projectId!),
          }
        : null

  return (
    <>
      {showBoardControls && (
        <CanvasBoardSelector
          activeBoardId={activeBoardId}
          activeNodeCount={activeBoardNodeCount}
          boards={boards}
          topics={topics}
          projects={projects}
          readOnly={readOnly}
          hydrating={hydrating}
          onSelectBoard={onSelectBoard}
        />
      )}
      {jumpTarget && (
        <button
          type="button"
          data-testid="canvas-board-jump-btn"
          onClick={jumpTarget.onClick}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <span>{jumpTarget.label}</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      )}
      <SegmentedPill<PrimaryTasksViewMode>
        className="task-view-tabs"
        value={primaryMode}
        onChange={onChangeViewMode}
        size="xs"
        ariaLabel={t('tasks.viewToggleAria')}
        options={[
          {
            value: 'canvas',
            label: isZh ? '画布' : 'Canvas',
            icon: <LayoutDashboard className="h-3 w-3" />,
            testId: 'tasks-view-canvas',
          },
          {
            value: 'timeline',
            label: isZh ? '时间线' : 'Timeline',
            icon: <CalendarRange className="h-3 w-3" />,
            count: openCount,
            testId: 'tasks-view-timeline',
          },
          {
            value: 'kanban',
            label: m20t('tasks.viewKanban'),
            icon: <Columns3 className="h-3 w-3" />,
            testId: 'tasks-view-kanban',
          },
          {
            value: 'swimlane',
            label: isZh ? '泳道' : 'Swimlane',
            icon: <Rows3 className="h-3 w-3" />,
            testId: 'tasks-view-swimlane',
          },
        ]}
      />
      {!readOnly && (
        <Button size="xs" variant="primary" data-testid="tasks-new-btn" aria-label={t('tasks.newTask')} onClick={onNewTask}>
          <Plus className="h-3 w-3" />
          <span>{t('tasks.newTask')}</span>
        </Button>
      )}
    </>
  )
}
