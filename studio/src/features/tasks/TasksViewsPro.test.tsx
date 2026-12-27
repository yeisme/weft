import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SpatialCanvas } from './SpatialCanvas'
import { TasksKanbanView } from './TasksKanbanView'
import { TasksPage } from './TasksPage'
import { TasksSwimlaneView, type SwimlaneGroupBy } from './TasksSwimlaneView'
import { TasksTimelineView } from './TasksTimelineView'
import {
  addLocalDays,
  computeBucketIso,
  formatLocalYmd,
  TASK_DND_MIME,
} from './taskTimelineHelpers'

function createDataTransferMock() {
  const store = new Map<string, string>()
  return {
    effectAllowed: 'move',
    dropEffect: 'move',
    get types() {
      return [...store.keys()]
    },
    setData: vi.fn((type: string, value: string) => {
      store.set(type, value)
    }),
    getData: vi.fn((type: string) => store.get(type) ?? ''),
  }
}

function makeTask(overrides: Partial<TaskDTO> & { id: string; title: string }): TaskDTO {
  return {
    status: 'todo',
    priority: 'p2',
    assignee_kind: 'user',
    sort_order: 1,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

const TOPICS: TopicDTO[] = [
  {
    id: 'top_design',
    slug: 'design',
    name: '视觉系统',
    color: '#5e6fb5',
    status: 'active',
    sort_order: 1,
    modules: [],
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'top_launch',
    slug: 'launch',
    name: '发布准备',
    color: '#c97a3d',
    status: 'active',
    sort_order: 2,
    modules: [],
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  },
]

const TOPIC_LOOKUP = new Map(TOPICS.map((tp) => [tp.id, { name: tp.name, color: tp.color }]))

beforeEach(() => {
  setStudioLocale('zh-CN')
  window.localStorage.clear()
  useUIStore.setState({
    theme: 'light',
    toasts: [],
    stagedDispatch: null,
    dispatchingTaskId: null,
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('Tasks Center Pro — Timeline, 4-Column Kanban, 2D Swimlane & Smooth Canvas', () => {
  it('Timeline groups tasks chronologically, quick-adds with date/priority pills, and drag-drops to reschedule', async () => {
    const now = new Date()
    const yesterdayIso = `${formatLocalYmd(addLocalDays(now, -2))}T23:59:59Z`
    const todayIso = computeBucketIso('today', now)
    const tomorrowIso = computeBucketIso('tomorrow', now)

    const tasks: TaskDTO[] = [
      makeTask({ id: 't_over', title: '逾期合同确认', priority: 'p0', due_at: yesterdayIso }),
      makeTask({ id: 't_today', title: '今日设计评审', priority: 'p1', due_at: todayIso, topic_id: 'top_design' }),
      makeTask({ id: 't_tmrw', title: '明日发布验收', priority: 'p2', due_at: tomorrowIso }),
      makeTask({ id: 't_none', title: '整理灵感素材', priority: 'p3' }),
      makeTask({ id: 't_done', title: '已完成归档', status: 'done', priority: 'p2', due_at: todayIso }),
    ]

    const onPatchTask = vi.fn()
    const onToggleDone = vi.fn()
    const onCreateTask = vi.fn().mockResolvedValue(undefined)

    render(
      <TasksTimelineView
        tasks={tasks}
        topicLookup={TOPIC_LOOKUP}
        readOnly={false}
        runningTaskId={null}
        onSelectTask={vi.fn()}
        onToggleDone={onToggleDone}
        onPatchTask={onPatchTask}
        onStageDispatch={vi.fn()}
        onCreateTask={onCreateTask}
      />,
    )

    // Chronological buckets
    expect(within(screen.getByTestId('timeline-section-overdue')).getByTestId('task-t_over')).toBeInTheDocument()
    expect(within(screen.getByTestId('timeline-section-today')).getByTestId('task-t_today')).toBeInTheDocument()
    expect(within(screen.getByTestId('timeline-section-tomorrow')).getByTestId('task-t_tmrw')).toBeInTheDocument()
    expect(within(screen.getByTestId('timeline-section-unscheduled')).getByTestId('task-t_none')).toBeInTheDocument()

    // Completed collapsed by default, expands on toggle
    expect(screen.queryByTestId('task-t_done')).not.toBeInTheDocument()
    expect(screen.getByTestId('timeline-count-completed')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('timeline-completed-toggle'))
    expect(screen.getByTestId('task-t_done')).toBeInTheDocument()

    // The first line writes the next one: for tomorrow, and urgent
    fireEvent.click(screen.getByTestId('task-writer-tomorrow'))
    fireEvent.click(screen.getByTestId('task-writer-p0'))
    fireEvent.change(screen.getByTestId('task-writer'), { target: { value: '准备上线清单' } })
    fireEvent.submit(screen.getByTestId('task-writer').closest('form')!)
    await waitFor(() => {
      expect(onCreateTask).toHaveBeenCalledWith({
        title: '准备上线清单',
        status: 'todo',
        priority: 'p0',
        due_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T23:59:59Z$/),
        assignee_kind: 'user',
      })
    })

    // Drag task from today -> tomorrow bucket
    const dt = createDataTransferMock()
    fireEvent.dragStart(screen.getByTestId('task-t_today'), { dataTransfer: dt })
    expect(dt.setData).toHaveBeenCalledWith(TASK_DND_MIME, 't_today')
    const tomorrowSection = screen.getByTestId('timeline-section-tomorrow')
    fireEvent.dragOver(tomorrowSection, { dataTransfer: dt })
    expect(tomorrowSection).toHaveAttribute('data-drag-over', 'true')
    fireEvent.drop(tomorrowSection, { dataTransfer: dt })
    expect(onPatchTask).toHaveBeenCalledWith(tasks[1], {
      due_at: computeBucketIso('tomorrow'),
    })

    // Drag task -> unscheduled clears due_at
    const dt2 = createDataTransferMock()
    fireEvent.dragStart(screen.getByTestId('task-t_tmrw'), { dataTransfer: dt2 })
    fireEvent.drop(screen.getByTestId('timeline-section-unscheduled'), { dataTransfer: dt2 })
    expect(onPatchTask).toHaveBeenCalledWith(tasks[2], { due_at: '' })

    const doneTransfer = createDataTransferMock()
    fireEvent.dragStart(screen.getByTestId('task-t_done'), { dataTransfer: doneTransfer })
    fireEvent.drop(tomorrowSection, { dataTransfer: doneTransfer })
    expect(onPatchTask).toHaveBeenLastCalledWith(tasks[4], { due_at: computeBucketIso('tomorrow') })

    // Circular check toggles completion
    fireEvent.click(screen.getByTestId('task-tick-t_today'))
    expect(onToggleDone).toHaveBeenCalledWith(tasks[1])
  })

  it('Kanban renders all 4 workflow columns and updates status via HTML5 drag-and-drop', () => {
    const tasks: TaskDTO[] = [
      makeTask({ id: 'k1', title: '初稿构思', status: 'todo', priority: 'p1' }),
      makeTask({ id: 'k2', title: '审阅排版', status: 'review', priority: 'p0' }),
    ]
    const onPatchTask = vi.fn()

    render(
      <TasksKanbanView
        tasks={tasks}
        topicLookup={TOPIC_LOOKUP}
        readOnly={false}
        runningTaskId={null}
        onSelectTask={vi.fn()}
        onToggleDone={vi.fn()}
        onPatchTask={onPatchTask}
        onStageDispatch={vi.fn()}
        onQuickAddTask={vi.fn().mockResolvedValue(undefined)}
      />,
    )

    expect(screen.getByTestId('kanban-col-todo')).toBeInTheDocument()
    expect(screen.getByTestId('kanban-col-in_progress')).toBeInTheDocument()
    expect(screen.getByTestId('kanban-col-review')).toBeInTheDocument()
    expect(screen.getByTestId('kanban-col-done')).toBeInTheDocument()
    expect(screen.getByTestId('kanban-count-review')).toHaveTextContent('1')

    const dt = createDataTransferMock()
    fireEvent.dragStart(screen.getByTestId('kanban-card-k1'), { dataTransfer: dt })
    const reviewCol = screen.getByTestId('kanban-col-review')
    fireEvent.dragOver(reviewCol, { dataTransfer: dt })
    expect(reviewCol).toHaveAttribute('data-drag-over', 'true')
    fireEvent.drop(reviewCol, { dataTransfer: dt })
    expect(onPatchTask).toHaveBeenCalledWith(tasks[0], { status: 'review' })
  })

  it('Swimlane switches between Priority and Topic lanes and persists 2D drag-and-drop in one PATCH', async () => {
    const tasks: TaskDTO[] = [
      makeTask({ id: 's1', title: '主视觉打磨', status: 'todo', priority: 'p2', topic_id: 'top_design' }),
      makeTask({ id: 's2', title: '文档校对', status: 'done', priority: 'p0' }),
    ]
    const onPatchTask = vi.fn()
    const onQuickAddTask = vi.fn().mockResolvedValue(undefined)

    const lanes = (groupBy: SwimlaneGroupBy) => (
      <TasksSwimlaneView
        groupBy={groupBy}
        tasks={tasks}
        topics={TOPICS}
        topicLookup={TOPIC_LOOKUP}
        readOnly={false}
        runningTaskId={null}
        onSelectTask={vi.fn()}
        onToggleDone={vi.fn()}
        onPatchTask={onPatchTask}
        onStageDispatch={vi.fn()}
        onQuickAddTask={onQuickAddTask}
      />
    )
    const { rerender } = render(lanes('priority'))

    // Priority mode: drag s1 (p2, todo) -> cell (p0, in_progress)
    const dt = createDataTransferMock()
    fireEvent.dragStart(screen.getByTestId('swimlane-card-s1'), { dataTransfer: dt })
    const targetCell = screen.getByTestId('swimlane-cell-p0-in_progress')
    fireEvent.dragOver(targetCell, { dataTransfer: dt })
    expect(targetCell).toHaveAttribute('data-drag-over', 'true')
    fireEvent.drop(targetCell, { dataTransfer: dt })
    expect(onPatchTask).toHaveBeenCalledWith(tasks[0], {
      status: 'in_progress',
      priority: 'p0',
    })

    // Switch to Topic lanes -> drag s1 (top_design, todo) -> (top_launch, review)
    rerender(lanes('topic'))
    expect(screen.getByTestId('swimlane-lane-top_design')).toBeInTheDocument()
    expect(screen.getByTestId('swimlane-lane-top_launch')).toBeInTheDocument()
    expect(screen.getByTestId('swimlane-lane-__none__')).toBeInTheDocument()

    const dtTopic = createDataTransferMock()
    fireEvent.dragStart(screen.getByTestId('swimlane-card-s1'), { dataTransfer: dtTopic })
    fireEvent.drop(screen.getByTestId('swimlane-cell-top_launch-review'), { dataTransfer: dtTopic })
    expect(onPatchTask).toHaveBeenCalledWith(tasks[0], {
      status: 'review',
      topic_id: 'top_launch',
    })

    // Inline cell quick-add pre-fills topic + status
    fireEvent.click(screen.getByTestId('swimlane-cell-add-top_launch-in_progress'))
    const input = screen.getByTestId('swimlane-cell-input-top_launch-in_progress')
    fireEvent.change(input, { target: { value: '上线脚本回归' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(onQuickAddTask).toHaveBeenCalledWith({
        title: '上线脚本回归',
        status: 'in_progress',
        priority: 'p2',
        topic_id: 'top_launch',
        assignee_kind: 'user',
      })
    })
  })

  it('SpatialCanvas supports two-finger wheel panning, mode toggle, and double-click spawn card', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = []
    const boardNodes: CanvasNodeDTO[] = [
      {
        id: 'n_only',
        board_id: 'default',
        kind: 'note',
        title: '锚点卡片',
        body_md: '内容',
        x: 160,
        y: 120,
        w: 240,
        h: 140,
        color: 'ochre',
        z_index: 1,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (method !== 'GET') calls.push({ method, url, body })
      const json = (payload: unknown, status = 200) =>
        new Response(JSON.stringify(payload), {
          status,
          headers: { 'Content-Type': 'application/json' },
        })
      if (url === '/api/v1/canvas/boards/default') {
        return json({ board_id: 'default', nodes: boardNodes, edges: [] })
      }
      if (url === '/api/v1/canvas/nodes' && method === 'POST') {
        return json({ ...boardNodes[0], id: 'n_spawned', ...body }, 201)
      }
      return json({ items: [], digests: [] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SpatialCanvas
          boardId="default"
          boardTitle="Main"
          tasks={[]}
          topics={[]}
          assets={[]}
          digests={[]}
          readOnly={false}
          runningTaskId={null}
          onToggleTaskDone={vi.fn()}
          onRunAgent={vi.fn()}
          onOpenTask={vi.fn()}
          onOpenAsset={vi.fn()}
          onOpenTopic={vi.fn()}
          onExportedProject={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_only')).toBeInTheDocument()
    })

    const stage = screen.getByTestId('spatial-canvas')
    expect(screen.getByTestId('canvas-interaction-hint')).toBeInTheDocument()

    // Two-finger trackpad / wheel pans the viewport 2D
    const [startX, startY] = stage.style.backgroundPosition.split(',')[0].split(' ').map(parseFloat)
    fireEvent.wheel(stage, { deltaX: 40, deltaY: 25 })
    const [afterX, afterY] = stage.style.backgroundPosition.split(',')[0].split(' ').map(parseFloat)
    expect(afterX).toBe(startX - 40)
    expect(afterY).toBe(startY - 25)

    // Hand / Select toggle flips mode without breaking accent constraint
    const modeBtn = screen.getByTestId('canvas-mode-toggle')
    expect(modeBtn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(modeBtn)
    expect(modeBtn).toHaveAttribute('aria-pressed', 'true')

    // Double-click blank canvas spawns a note card at world coordinates
    fireEvent.doubleClick(stage, { clientX: 320, clientY: 240 })
    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'POST' && c.url === '/api/v1/canvas/nodes'),
      ).toBe(true)
    })
  })

  it('TasksPage persists timeline/swimlane view mode, hides board selector off-canvas, and PATCHes drag-drop', async () => {
    const patchCalls: Array<{ url: string; body: unknown }> = []
    const now = new Date()
    const mockTasks: TaskDTO[] = [
      makeTask({
        id: 'tsk_p1',
        title: '端到端拖拽改期',
        status: 'todo',
        priority: 'p1',
        due_at: computeBucketIso('today', now),
        topic_id: 'top_design',
      }),
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (method === 'PATCH') patchCalls.push({ url, body })
      const json = (payload: unknown) =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      if (url.startsWith('/api/v1/tasks/tsk_p1') && method === 'PATCH') {
        return json({ ...mockTasks[0], ...body })
      }
      if (url.startsWith('/api/v1/tasks')) return json({ items: mockTasks })
      if (url.startsWith('/api/v1/topics')) return json({ items: TOPICS })
      if (url === '/api/v1/canvas/boards/default') {
        return json({ board_id: 'default', nodes: [], edges: [] })
      }
      return json({ items: [], boards: [], digests: [] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks?view=timeline']}>
          <TasksPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('tasks-timeline-view')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('canvas-board-selector-btn')).not.toBeInTheDocument()
    expect(screen.getByTestId('tasks-filter-btn')).toBeInTheDocument()
    expect(screen.queryByTestId('tasks-display-btn')).toBeNull()

    // Drag-and-drop rescheduling triggers real PATCH /api/v1/tasks/tsk_p1 with due_at
    const dt = createDataTransferMock()
    expect(screen.queryByTestId('timeline-section-tomorrow')).toBeNull()
    fireEvent.dragStart(screen.getByTestId('task-tsk_p1'), { dataTransfer: dt })
    // A day without a task shows for as long as one is held.
    fireEvent.drop(await screen.findByTestId('timeline-section-tomorrow'), { dataTransfer: dt })

    await waitFor(() => {
      expect(patchCalls).toContainEqual({
        url: '/api/v1/tasks/tsk_p1',
        body: { due_at: computeBucketIso('tomorrow') },
      })
    })

    // Switching to Swimlane persists in localStorage
    fireEvent.click(screen.getByTestId('tasks-view-btn'))
    fireEvent.click(within(screen.getByTestId('tasks-view-menu')).getByText('泳道'))
    expect(screen.getByTestId('tasks-swimlane-view')).toBeInTheDocument()
    expect(window.localStorage.getItem('weft-tasks-view-mode')).toBe('swimlane')
  })
})
