import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { TopicCard } from '../topics/TopicCard'
import { computeArrangeLayout } from './canvasArrange'
import { CanvasEdgesLayer } from './CanvasEdgesLayer'
import { buildCanvasSvgSnapshot } from './canvasExportSvg'
import { computeOrthogonalBetweenNodes, resolveNodeVariant } from './canvasHelpers'
import type { CanvasNodeActs } from './canvasActs'
import { buildCanvasContextItems } from './canvasContextItems'
import { CanvasNodeCard } from './CanvasNodeCard'
import { CanvasPickBar } from './CanvasPickBar'
import { CanvasSearchOverlay } from './CanvasSearchOverlay'
import { CanvasToolbar } from './CanvasToolbar'
import { TasksKanbanView } from './TasksKanbanView'

const SAMPLE_NODES: CanvasNodeDTO[] = [
  {
    id: 'n1',
    board_id: 'default',
    kind: 'note',
    title: 'Alpha Idea',
    body_md: 'First sticky note',
    x: 23,
    y: 37,
    w: 260,
    h: 150,
    color: 'cream',
    z_index: 1,
    meta: { variant: 'milestone' },
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'n2',
    board_id: 'default',
    kind: 'note',
    title: 'Beta Checklist',
    body_md: '- [x] Step 1\n- [ ] Step 2',
    x: 410,
    y: 45,
    w: 260,
    h: 150,
    color: 'sage',
    z_index: 2,
    meta: { variant: 'checklist' },
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

const SAMPLE_EDGES: CanvasEdgeDTO[] = [
  {
    id: 'e1',
    board_id: 'default',
    source_node_id: 'n1',
    target_node_id: 'n2',
    label: 'next',
    style: 'solid',
    created_at: '2026-12-08T00:00:00Z',
  },
]

const SAMPLE_TASKS: TaskDTO[] = [
  {
    id: 't1',
    title: 'Design Hero',
    status: 'todo',
    priority: 'p0',
    assignee_kind: 'user',
    sort_order: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 't2',
    title: 'Ship Export',
    status: 'in_progress',
    priority: 'p1',
    assignee_kind: 'user',
    sort_order: 2,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

describe('M20 Lane 3 Canvas, Topics & Insights Features', () => {
  afterEach(() => {
    cleanup()
    setStudioLocale('zh-CN')
    window.localStorage.clear()
  })

  it('F30: CanvasSearchOverlay filters matches and focuses clicked result', () => {
    setStudioLocale('en')
    const onFocusMatch = vi.fn()
    render(
      <CanvasSearchOverlay
        open
        entries={SAMPLE_NODES.map((node) => ({
          node,
          title: node.title,
          body: node.body_md ?? '',
          kindLabel: 'Note',
        }))}
        onFocusMatch={onFocusMatch}
        onClose={vi.fn()}
      />,
    )
    fireEvent.change(screen.getByTestId('canvas-search-input'), { target: { value: 'Beta' } })
    expect(screen.getByTestId('canvas-search-count')).toHaveTextContent('1 / 1')
    fireEvent.click(screen.getByTestId('canvas-search-hit-n2'))
    expect(onFocusMatch).toHaveBeenCalledWith(SAMPLE_NODES[1])
  })

  it('F31: computes snap-grid, row-flow and columns, and offers them in the menu that tidies up', () => {
    const snapped = computeArrangeLayout('snap-grid', SAMPLE_NODES)
    expect(snapped[0].x).toBe(16)
    expect(snapped[0].y).toBe(32)

    const rowFlow = computeArrangeLayout('row-flow', SAMPLE_NODES)
    expect(rowFlow).toHaveLength(2)
    expect(rowFlow[1].x).toBeGreaterThan(rowFlow[0].x!)

    const cols = computeArrangeLayout('columns', SAMPLE_NODES)
    expect(cols).toHaveLength(2)
    expect(cols[0].x).not.toBe(cols[1].x)

    const nothing = () => {}
    const onArrangeMode = vi.fn()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <CanvasToolbar board={{ boardId: 'default', nodeCount: 2, nodes: SAMPLE_NODES, edges: SAMPLE_EDGES, edgeRouting: 'bezier' }} snapToGrid searchOpen={false} isAutoLayouting={false} canUndo={false} canRedo={false} readOnly={false} onArrangeMode={onArrangeMode}
          onAddTask={nothing} onAddNote={nothing} onAddFrame={nothing} onOpenMountAsset={nothing} onToggleSnap={nothing} onToggleSearch={nothing} onAutoLayout={nothing} onExportedProject={nothing} onUndo={nothing} onRedo={nothing} />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('canvas-tidy-btn'))
    fireEvent.click(within(screen.getByTestId('canvas-tidy-menu')).getByTestId('context-menu-item-row-flow'))
    expect(onArrangeMode).toHaveBeenCalledWith('row-flow')
  })

  it('F32: what is chosen can be coloured, aligned, joined, copied and deleted from one bar', () => {
    const does = { onColor: vi.fn(), onAlign: vi.fn(), onConnect: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onClear: vi.fn() }
    render(<CanvasPickBar count={2} {...does} />)
    expect(screen.getByTestId('canvas-batch-count')).toHaveTextContent('已选 2 项')
    // The colours and the ways to align open above their buttons, and close with the choice.
    fireEvent.click(screen.getByTestId('canvas-batch-color'))
    fireEvent.click(screen.getByTestId('canvas-batch-color-sage'))
    expect(does.onColor).toHaveBeenCalledWith('sage')
    expect(screen.queryByTestId('canvas-batch-color-sage')).toBeNull()
    for (const axis of ['left', 'top']) {
      fireEvent.click(screen.getByTestId('canvas-batch-align'))
      fireEvent.click(screen.getByTestId(`canvas-batch-align-${axis}`))
      expect(does.onAlign).toHaveBeenLastCalledWith(axis)
    }
    for (const [id, does_] of [['connect', does.onConnect], ['duplicate', does.onDuplicate], ['delete', does.onDelete], ['clear', does.onClear]] as const) {
      fireEvent.click(screen.getByTestId(`canvas-batch-${id}`))
      expect(does_).toHaveBeenCalledTimes(1)
    }
  })

  it('offers only what makes sense for a line that is chosen', () => {
    render(<CanvasPickBar count={0} line="交付衔接" onColor={vi.fn()} onAlign={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} onClear={vi.fn()} />)
    const bar = within(screen.getByTestId('canvas-edge-selected-hint'))
    expect(bar.getByTestId('canvas-batch-count')).toHaveTextContent('连线「交付衔接」')
    expect(bar.getAllByRole('button').map((button) => button.getAttribute('data-testid'))).toEqual(['canvas-batch-delete', 'canvas-batch-clear'])
  })

  it('F33: lines can run in steps, and the sign of a card is read on it and set in its menu', () => {
    expect(computeOrthogonalBetweenNodes(SAMPLE_NODES[0], SAMPLE_NODES[1]).path).toContain('L ')
    const { container } = render(<CanvasEdgesLayer edges={SAMPLE_EDGES} nodesById={new Map(SAMPLE_NODES.map((n) => [n.id, n]))} draftConnection={null} readOnly={false} edgeRouting="orthogonal" onDeleteEdge={vi.fn()} />)
    expect(container.querySelector('[data-edge-routing="orthogonal"]')).toBeInTheDocument()

    expect(resolveNodeVariant(SAMPLE_NODES[0])).toBe('milestone')
    render(<QueryClientProvider client={createStudioQueryClient()}><CanvasNodeCard node={SAMPLE_NODES[0]} selected readOnly={false} runningTaskId={null} acts={new Proxy({} as CanvasNodeActs, { get: () => vi.fn() })} /></QueryClientProvider>)
    expect(screen.getByTestId('canvas-node-variant-badge-n1')).toHaveTextContent('里程碑')

    const onVariant = vi.fn()
    const none = vi.fn()
    const items = buildCanvasContextItems({
      worldX: 0, worldY: 0, node: SAMPLE_NODES[0], readOnly: false, st: (key) => key, onVariant, onRunAgent: none, onToggleTask: none, onSendToAgent: none, onOpenDetail: none, onWrite: none, onConnect: none, onDuplicate: none,
      onToggleCollapse: none, onColor: none, onDeleteNode: none, onNewTask: none, onNewNote: none, onNewFrame: none, onOpenMountAsset: none, onFitView: none,
    })
    render(<>{items.find((item) => item.id === 'variant')!.row!(none)}</>)
    fireEvent.click(screen.getByTestId('canvas-mark-checklist'))
    expect(onVariant).toHaveBeenCalledWith(SAMPLE_NODES[0], 'checklist')
  })

  it('F34: buildCanvasSvgSnapshot produces standalone SVG with board title, nodes, and edges', () => {
    const svg = buildCanvasSvgSnapshot({
      nodes: SAMPLE_NODES,
      edges: SAMPLE_EDGES,
      boardTitle: 'M20 Board',
      edgeRouting: 'orthogonal',
    })
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('M20 Board')
    expect(svg).toContain('Alpha Idea')
    expect(svg).toContain('Beta Checklist')
  })

  it('F35: groups tasks by state and adds one at the foot of a column', () => {
    const onQuickAddTask = vi.fn().mockResolvedValue(undefined)
    render(
      <TasksKanbanView tasks={SAMPLE_TASKS} topicLookup={new Map()} readOnly={false} runningTaskId={null} onSelectTask={vi.fn()} onToggleDone={vi.fn()} onPatchTask={vi.fn()} onStageDispatch={vi.fn()} onQuickAddTask={onQuickAddTask} />,
    )
    expect(screen.getByTestId('kanban-count-todo')).toHaveTextContent('1')
    expect(screen.getByTestId('kanban-count-in_progress')).toHaveTextContent('1')
    fireEvent.change(screen.getByTestId('kanban-quick-add-todo'), { target: { value: 'New Card' } })
    fireEvent.submit(screen.getByTestId('kanban-quick-add-todo').closest('form')!)
    expect(onQuickAddTask).toHaveBeenCalledWith('New Card', 'todo')
  })

  it('F36: says about a topic how far it is and whether research has news, and nothing else', () => {
    const topic: TopicDTO = {
      id: 'top_1', slug: 'top-1', name: 'Lookdev Board', status: 'active', sort_order: 1,
      modules: [
        { id: 'm1', topic_id: 'top_1', name: 'Refs', kind: 'design', status: 'done', sort_order: 1, asset_ids: ['a1', 'a2'], created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' },
      ],
      created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z',
    }
    const onOpen = vi.fn()
    const onMenu = vi.fn()
    render(<TopicCard topic={topic} open={3} news="needsAttention" onOpen={onOpen} onMenu={onMenu} />)
    const card = screen.getByTestId('topic-card-top_1')
    expect(card).toHaveTextContent('Lookdev Board1/1 个模块3 个待办有新简报')
    expect(screen.getByTestId('topic-cover-top_1').querySelectorAll('img')).toHaveLength(2)
    fireEvent.contextMenu(card)
    expect(onMenu).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('topic-open-top_1'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})
