import { useState, type DragEvent, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BoardIcon, DocsIcon, DoingIcon, DoneIcon, ReviewIcon, TasksIcon, TodayIcon } from '../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { normalizeCustomBoardId } from '../../features/tasks/canvasBoardMeta'
import { taskStatusLabelKey } from '../../features/tasks/taskHelpers'
import { isInPlace, moveInto, resolveTasks, taskUrl, type TaskList, type TaskPlace } from '../../features/tasks/taskPlace'
import { hasDraggedTask, readDraggedTaskId } from '../../features/tasks/taskTimelineHelpers'
import { useTaskChange } from '../../features/tasks/useTaskChange'
import { useTaskScope } from '../../features/tasks/useTaskScope'
import { useTasksPageData } from '../../features/tasks/useTasksPageData'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
import { RailRow } from './RailRow'

const LISTS: readonly { id: TaskList; icon: ReactNode }[] = [
  { id: 'all', icon: <TasksIcon /> },
  { id: 'today', icon: <TodayIcon /> },
  { id: 'in_progress', icon: <DoingIcon /> },
  { id: 'review', icon: <ReviewIcon /> },
  { id: 'done', icon: <DoneIcon /> },
]

/** Where the tasks are: by state, by topic, by document, and the boards. A task dropped on a line becomes what the line says. */
export function TasksRail() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { scope } = useTaskScope()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const { allTasks, topics, projects, boards } = useTasksPageData()
  const { change } = useTaskChange()
  const [over, setOver] = useState('')
  const [naming, setNaming] = useState(false)
  const menu = useContextMenu<TaskPlace>()
  const { place: here } = resolveTasks(params, scope)
  const active = (place: TaskPlace) => place.kind === here.kind && place.id === here.id

  const open = allTasks.filter((task) => task.status !== 'done')
  const count = (place: TaskPlace) => (place.kind === 'list' && place.id === 'done' ? allTasks : open).filter((task) => isInPlace(task, place)).length

  const row = (place: TaskPlace, label: string, icon: ReactNode, number = count(place)) => {
    const key = `${place.kind}-${place.id}`
    const takes = !readOnly && place.kind !== 'board' && place.id !== 'all'
    return (
      <RailRow key={key} testId={`tasks-rail-${key}`} label={label} icon={icon} count={number} active={active(place)} spot={over === key ? 'into' : undefined}
        onClick={() => navigate(taskUrl(place))} onContextMenu={place.kind === 'topic' || place.kind === 'project' ? (e) => menu.openMenu(e, place) : undefined}
        onDragOver={(e: DragEvent) => { if (takes && hasDraggedTask(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(key) } }}
        onDragLeave={() => setOver('')}
        onDrop={(e: DragEvent) => {
          setOver('')
          const task = allTasks.find((item) => item.id === readDraggedTaskId(e.dataTransfer, null))
          if (!takes || !task) return
          e.preventDefault()
          const patch = moveInto(task, place)
          if (patch) void change(task, patch, zh ? `「${task.title}」移到${label}` : `“${task.title}” is now in ${label}`, true)
        }} />
    )
  }

  const named = (list: TaskList) => (list === 'all' ? (zh ? '全部任务' : 'All tasks') : list === 'today' ? (zh ? '今天' : 'Today') : t(taskStatusLabelKey(list)))
  const withTasks = projects.filter((project) => open.some((task) => task.project_id === project.id) || (here.kind === 'project' && here.id === project.id))
  const own = boards.filter((board) => board.board_id !== 'default' && !/^(topic|project):/.test(board.board_id)).map((board) => ({ id: board.board_id, count: board.node_count }))
  if (here.kind === 'board' && here.id !== 'default' && !own.some((board) => board.id === here.id)) own.unshift({ id: here.id, count: 0 })
  const chosen = menu.menu.data

  return (
    <>
      <div className="weft-rail-group">{LISTS.map(({ id, icon }) => row({ kind: 'list', id }, named(id), icon))}</div>

      {topics.some((topic) => topic.status !== 'archived') && (
        <div className="weft-rail-group">
          <div className="weft-rail-heading"><span>{t('nav.topics')}</span></div>
          {topics.filter((topic) => topic.status !== 'archived' || (here.kind === 'topic' && here.id === topic.id))
            .map((topic) => row({ kind: 'topic', id: topic.id }, topic.name, <span className="weft-rail-dot" style={topic.color ? { color: topic.color } : undefined} />))}
        </div>
      )}

      {withTasks.length > 0 && (
        <div className="weft-rail-group">
          <div className="weft-rail-heading"><span>{zh ? '文档' : 'Documents'}</span></div>
          {withTasks.map((project) => row({ kind: 'project', id: project.id }, project.title, <DocsIcon />))}
        </div>
      )}

      <div className="weft-rail-group">
        <div className="weft-rail-heading">
          <span>{zh ? '画布' : 'Boards'}</span>
          {!readOnly && (
            <span className="weft-rail-tools">
              <button type="button" className="weft-icon-btn" data-size="sm" data-testid="tasks-rail-new-board" aria-label={zh ? '新建画布' : 'New board'} title={zh ? '新建画布' : 'New board'} onClick={() => setNaming(true)}><Plus size={15} /></button>
            </span>
          )}
        </div>
        {row({ kind: 'board', id: 'default' }, st('canvas.boardDefault'), <BoardIcon />, boards.find((board) => board.board_id === 'default')?.node_count ?? 0)}
        {own.map((board) => row({ kind: 'board', id: board.id }, board.id.replace(/^custom:/, ''), <BoardIcon />, board.count))}
        {naming && (
          <form className="weft-rail-row" onSubmit={(e) => {
            e.preventDefault()
            const id = normalizeCustomBoardId(new FormData(e.currentTarget).get('name') as string)
            setNaming(false)
            if (id) navigate(taskUrl({ kind: 'board', id }))
          }}>
            <BoardIcon />
            <input autoFocus name="name" className="weft-rail-field" data-testid="tasks-rail-board-name" aria-label={zh ? '画布名称' : 'Name of the board'} placeholder={zh ? '画布名称' : 'Name'} maxLength={80}
              onBlur={() => setNaming(false)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setNaming(false) }} />
          </form>
        )}
      </div>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={zh ? '可以做的事' : 'Actions'} testId="tasks-rail-menu"
        items={chosen ? [
          { id: 'list', label: zh ? '看任务' : 'Show the tasks', icon: <TasksIcon size={16} />, onSelect: () => navigate(taskUrl(chosen, 'timeline')) },
          { id: 'canvas', label: zh ? '看画布' : 'Show the board', icon: <BoardIcon size={16} />, onSelect: () => navigate(taskUrl(chosen, 'canvas')) },
          { id: 'line', divider: true },
          { id: 'open', label: chosen.kind === 'topic' ? (zh ? '打开话题' : 'Open the topic') : zh ? '打开文档' : 'Open the document', icon: <DocsIcon size={16} />,
            onSelect: () => navigate(chosen.kind === 'topic' ? `/topics?topic=${encodeURIComponent(chosen.id)}` : `/build/${encodeURIComponent(chosen.id)}`) },
        ] : []} />
    </>
  )
}
