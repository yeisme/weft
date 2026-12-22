import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StudioPulseDTO } from '../../api/endpoints/insights'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { InsightsWorkLineageSection } from './InsightsWorkLineageSection'
import { StudioPulseSection } from './StudioPulseSection'

const SAMPLE_PULSE: StudioPulseDTO = {
  tasks_total: 10,
  tasks_done: 6,
  tasks_in_progress: 2,
  canvas_boards: 2,
  canvas_nodes: 14,
  canvas_edges: 7,
  research_watches_active: 3,
  research_digests_total: 9,
  research_unread: 2,
  remote_acp_nodes: 3,
  remote_acp_online: 2,
  remote_acp_redactions: 11,
  automation_runs_7d: 18,
}

const SAMPLE_PROJECTS: CreatorProjectDTO[] = [
  {
    id: 'prj_1',
    slug: 'warm-paper-kit',
    title: 'Warm Paper UI Kit',
    summary: 'Editorial components',
    stage: 'building',
    markdown_doc: '',
    license_tier: 'free',
    price_cents: 0,
    currency: 'USD',
    sales_count: 0,
    revenue_cents: 0,
    export_count: 0,
    revision: 1,
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
  },
]

const SAMPLE_TASKS: TaskDTO[] = [
  {
    id: 'tsk_1',
    title: 'Refine typography rhythm',
    description_md: '',
    status: 'in_progress',
    priority: 'p1',
    project_id: 'prj_1',
    assignee_kind: 'user',
    sort_order: 0,
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
  },
]

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ agentContextPrompt: null })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Insights surface craft (Anti-AI-Slop)', () => {
  it('renders StudioPulseSection without Spotlight mouse-glow overlays or inner borders', () => {
    const { container } = render(
      <MemoryRouter>
        <StudioPulseSection pulse={SAMPLE_PULSE} />
      </MemoryRouter>,
    )

    expect(container.querySelector('.weft-spotlight')).toBeNull()
    expect(container.querySelector('.weft-depth')).toBeNull()

    for (const id of [
      'pulse-card-canvas',
      'pulse-card-research',
      'pulse-card-remote-acp',
      'pulse-card-automation',
    ]) {
      const card = screen.getByTestId(id)
      // The frame comes from the shared card, never from a hand-written border or background.
      expect(card.className.split(/\s+/)).toContain('at-card')
      const innerBorders = Array.from(card.querySelectorAll('*')).filter((el) =>
        String(el.getAttribute('class') ?? '').split(/\s+/).includes('border'),
      )
      expect(innerBorders).toHaveLength(0)
    }
  })

  it('flattens InsightsWorkLineageSection into a 2-column hairline layout without pill clusters or box-in-box', () => {
    const onOpenProject = vi.fn()
    const onOpenTasks = vi.fn()

    render(
      <InsightsWorkLineageSection
        projects={SAMPLE_PROJECTS}
        tasks={SAMPLE_TASKS}
        onOpenProject={onOpenProject}
        onOpenTasks={onOpenTasks}
      />,
    )

    const section = screen.getByTestId('insights-work-lineage')
    const grid = screen.getByTestId('insights-work-lineage-grid')
    // Two columns once the section itself is >= 672px wide (container query, not the window).
    expect(grid.className).toContain('@2xl:grid-cols-2')
    expect(grid.className).toContain('@2xl:divide-x')

    // Zero nested full-border boxes, zero animated pill clusters, zero native title attributes
    const nestedBoxBorders = Array.from(section.querySelectorAll('*')).filter((el) =>
      String(el.getAttribute('class') ?? '').split(/\s+/).includes('border'),
    )
    expect(nestedBoxBorders).toHaveLength(0)
    expect(section.querySelector('[class*="weft-pill-anim-"]')).toBeNull()
    expect(section.querySelector('[title]')).toBeNull()

    // Localized stage label in zh-CN (no raw 'building' enum leakage)
    const projRow = screen.getByTestId('insights-project-pill-prj_1')
    expect(projRow.textContent).toContain('Warm Paper UI Kit')
    expect(projRow.textContent).toContain('实现中')
    expect(projRow.textContent).not.toContain('building')

    // Click handlers and Agent handoff still work
    fireEvent.click(projRow)
    expect(onOpenProject).toHaveBeenCalledWith('prj_1')

    fireEvent.click(screen.getByTestId('insights-task-pill-tsk_1'))
    expect(onOpenTasks).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '发给 Agent 复盘：Warm Paper UI Kit' }))
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://project/prj_1')
  })
})
