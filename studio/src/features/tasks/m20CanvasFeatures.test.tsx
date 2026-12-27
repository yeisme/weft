import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { CreatorInsightsV2Response } from '../../api/endpoints/insights'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { ActivityHeatmap } from '../insights/ActivityHeatmap'
import {
  buildInsightsCsv,
  buildInsightsJson,
  sliceVelocityByWindow,
} from '../insights/insightsExport'
import { InsightsGoalCard } from '../insights/InsightsGoalCard'
import { HorizontalBarList } from '../insights/SvgCharts'
import { TagCooccurrenceMatrix } from '../insights/TagCooccurrenceMatrix'
import { StackedVelocityChart } from '../insights/VelocityChart'
import { TopicCard } from '../topics/TopicCard'
import { computeArrangeLayout } from './canvasArrange'
import { CanvasBatchBar } from './CanvasBatchBar'
import { CanvasEdgesLayer } from './CanvasEdgesLayer'
import { buildCanvasSvgSnapshot } from './canvasExportSvg'
import { computeOrthogonalBetweenNodes, resolveNodeVariant } from './canvasHelpers'
import { CanvasNodeCard } from './CanvasNodeCard'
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
        <CanvasToolbar boardId="default" nodeCount={2} snapToGrid searchOpen={false} isAutoLayouting={false} canUndo={false} canRedo={false} readOnly={false} selectedCount={0} onArrangeMode={onArrangeMode}
          onAddTask={nothing} onAddNote={nothing} onAddFrame={nothing} onOpenMountAsset={nothing} onToggleSnap={nothing} onToggleSearch={nothing} onAutoLayout={nothing} onExportedProject={nothing} onUndo={nothing} onRedo={nothing} />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('canvas-tidy-btn'))
    fireEvent.click(within(screen.getByTestId('canvas-tidy-menu')).getByTestId('context-menu-item-row-flow'))
    expect(onArrangeMode).toHaveBeenCalledWith('row-flow')
  })

  it('F32: CanvasBatchBar triggers batch color, align, duplicate, delete, and clear', () => {
    const onBatchColor = vi.fn()
    const onAlignLeft = vi.fn()
    const onAlignTop = vi.fn()
    const onDuplicate = vi.fn()
    const onDelete = vi.fn()
    const onClear = vi.fn()
    render(
      <CanvasBatchBar
        selectedCount={2}
        readOnly={false}
        onBatchColor={onBatchColor}
        onAlignLeft={onAlignLeft}
        onAlignTop={onAlignTop}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onClear={onClear}
      />,
    )
    fireEvent.click(screen.getByTestId('canvas-batch-color-sage'))
    fireEvent.click(screen.getByTestId('canvas-batch-align-left'))
    fireEvent.click(screen.getByTestId('canvas-batch-align-top'))
    fireEvent.click(screen.getByTestId('canvas-batch-duplicate'))
    fireEvent.click(screen.getByTestId('canvas-batch-delete'))
    fireEvent.click(screen.getByTestId('canvas-batch-clear'))

    expect(onBatchColor).toHaveBeenCalledWith('sage')
    expect(onAlignLeft).toHaveBeenCalledTimes(1)
    expect(onAlignTop).toHaveBeenCalledTimes(1)
    expect(onDuplicate).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('F33: CanvasEdgesLayer supports orthogonal & dashed routing and CanvasNodeCard renders node variants', () => {
    const ortho = computeOrthogonalBetweenNodes(SAMPLE_NODES[0], SAMPLE_NODES[1])
    expect(ortho.path).toContain('L ')

    const map = new Map(SAMPLE_NODES.map((n) => [n.id, n]))
    const { container } = render(
      <CanvasEdgesLayer
        edges={SAMPLE_EDGES}
        nodesById={map}
        draftConnection={null}
        readOnly={false}
        edgeRouting="orthogonal"
        onDeleteEdge={vi.fn()}
      />,
    )
    expect(container.querySelector('[data-edge-routing="orthogonal"]')).toBeInTheDocument()

    expect(resolveNodeVariant(SAMPLE_NODES[0])).toBe('milestone')
    const onSetVariant = vi.fn()
    render(
      <CanvasNodeCard
        node={SAMPLE_NODES[0]}
        selected
        isConnectTarget={false}
        readOnly={false}
        runningTaskId={null}
        onPointerDownNode={vi.fn()}
        onStartResize={vi.fn()}
        onStartConnect={vi.fn()}
        onFinishConnect={vi.fn()}
        onContextMenuNode={vi.fn()}
        onToggleCollapse={vi.fn()}
        onInlineSaveNote={vi.fn()}
        onOpenNodeDetail={vi.fn()}
        onSetVariant={onSetVariant}
      />,
    )
    expect(screen.getByTestId('canvas-node-variant-badge-n1')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('canvas-node-variant-cycle-n1'))
    expect(onSetVariant).toHaveBeenCalledWith(SAMPLE_NODES[0], 'checklist')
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

  it('F38-F42: Insights windowing, tooltips, heatmap drilldown, cooccurrence link, goal card & export', () => {
    setStudioLocale('en')
    const points = Array.from({ length: 14 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, '0')}`,
      count: i + 1,
    }))
    expect(sliceVelocityByWindow(points, '7d')).toHaveLength(7)

    render(<StackedVelocityChart points={points} />)
    const rects = document.querySelectorAll('[data-testid="insights-velocity-svg"] rect')
    fireEvent.mouseEnter(rects[rects.length - 1]!)
    expect(screen.getByTestId('insights-velocity-tooltip')).toBeInTheDocument()

    render(
      <HorizontalBarList
        items={[
          { key: 'design', label: '#design', count: 10 },
          { key: 'craft', label: '#craft', count: 5 },
        ]}
      />,
    )
    fireEvent.mouseEnter(screen.getByText('#craft'))
    expect(screen.getByTestId('bar-list-tooltip-craft')).toHaveTextContent('50% of top')

    render(
      <ActivityHeatmap
        dailyVelocity={points}
        tasksDoneByDate={new Map([['2026-12-10', 4]])}
        buildsUpdatedByDate={new Map([['2026-12-10', 2]])}
      />,
    )
    fireEvent.click(screen.getByTestId('insights-heatmap-cell-2026-12-10'))
    expect(screen.getByTestId('insights-heatmap-drilldown')).toHaveTextContent('2026-12-10')
    expect(screen.getByTestId('insights-heatmap-drilldown')).toHaveTextContent('4')

    const onSelectPair = vi.fn()
    render(
      <TagCooccurrenceMatrix
        pairs={[{ tag_a: 'ui', tag_b: 'canvas', count: 6 }]}
        onSelectPair={onSelectPair}
      />,
    )
    fireEvent.mouseEnter(screen.getByTestId('cooccurrence-cell-ui-canvas'))
    fireEvent.click(screen.getByTestId('cooccurrence-open-library'))
    expect(onSelectPair).toHaveBeenCalledWith('ui', 'canvas')

    render(<InsightsGoalCard dailyVelocity={points} buildsThisWeek={2} />)
    expect(screen.getByTestId('insights-goal-target')).toHaveTextContent('10')
    fireEvent.click(screen.getByTestId('insights-goal-inc'))
    expect(screen.getByTestId('insights-goal-target')).toHaveTextContent('11')

    const mockInsights = {
      distribution: {
        total_assets: 42,
        total_bytes: 1024,
        tagged_pct: 90,
        untagged_count: 4,
        by_media_kind: [],
        by_source_type: [],
        top_tags: [],
        top_colors: [],
        daily_velocity: points,
      },
      funnel: {
        stages: [],
        active_projects: 3,
        realized_projects: 1,
        monetized_packs: 0,
        total_exports: 2,
        total_revenue_cents: 0,
        currency: 'USD',
        next_actions: [],
      },
      telemetry: {
        skills_count: 1,
        plugins_count: 1,
        top_tools: [],
        recent_runs: [],
      },
      index_stats: {
        last_query_ms: 1.2,
        db_size_bytes: 100,
        fts_indexed: 42,
      },
    } as unknown as CreatorInsightsV2Response

    const csv = buildInsightsCsv(mockInsights, '7d')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('total_assets,42')
    const json = JSON.parse(buildInsightsJson(mockInsights, '7d')) as { window: string; daily_velocity: unknown[] }
    expect(json.window).toBe('7d')
    expect(json.daily_velocity).toHaveLength(7)
  })
})
