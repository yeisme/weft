import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { mapSessionStatusToHydrateInput, type AgentStreamEventDTO } from '../../api/endpoints/agents'
import { setStudioLocale } from '../../i18n'
import { applyAgentSSEToRunStore, useAgentRunStore, type ActiveAgentRun, type AgentRunPhase } from '../../state/agentRunStore'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentRunTimeline, formatRunPhaseLabel, resolveArtifactHref } from './AgentRunTimeline'
import { readStream, recordAgentEvent } from './agentStream'
import { applyAgentStreamEventToStore } from './agentStreamEvents'
import { AgentStepTimeline } from './AgentStreamTimeline'
import { AgentThreadBubble } from './AgentThreadBubble'
import { LiveAgentRunStrip } from './FloatingEntityIsland'

function makeRun(overrides: Partial<ActiveAgentRun> = {}): ActiveAgentRun {
  const now = Date.now()
  return {
    sessionId: 'sess_1',
    runId: 'run_1',
    goal: '整理 LaunchPad Studio PRD 并创建任务清单',
    agentId: 'weft-byok',
    agentName: 'Weft Native',
    phase: 'tools',
    startedAt: now - 2_400,
    updatedAt: now,
    steps: [
      {
        id: 'step_ctx',
        kind: 'phase',
        label: '加载项目上下文',
        status: 'ok',
        durationMs: 42,
      },
      {
        id: 'step_tool_1',
        kind: 'tool',
        tool: 'vault_search',
        label: '检索参考素材',
        argsSummary: 'query="LaunchPad", limit=5',
        resultPreview: '{"items":[{"id":"ast_9","title":"Hero Grid"}]}',
        status: 'ok',
        durationMs: 128,
      },
      {
        id: 'step_tool_2',
        kind: 'tool',
        tool: 'weft_project_manage',
        label: 'weft_project_manage:get',
        status: 'running',
      },
    ],
    artifacts: [
      { id: 'prj_1', kind: 'project', title: 'LaunchPad PRD', action: 'updated' },
      { id: 'ast_9', kind: 'asset', title: 'Hero Grid', action: 'linked' },
      { id: 'tsk_7', kind: 'task', title: 'QA Checklist', action: 'created' },
      { id: 'prt_3', kind: 'prototype', title: 'Onboarding Flow', action: 'created' },
      { id: 'fld_2', kind: 'folder', title: 'Design Specs', action: 'created' },
    ],
    ...overrides,
  }
}

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="router-location">{`${loc.pathname}${loc.search}`}</div>
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ selectedAssetId: null })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('AgentRunTimeline', () => {
  it('renders localized phase labels for every real phase', () => {
    const zhExpected: Record<AgentRunPhase, string> = {
      idle: '等待中',
      context: '整理上下文',
      thinking: '思考规划',
      tools: '执行工具',
      synthesizing: '生成结果',
      done: '已完成',
      cancelled: '已取消',
      error: '执行失败',
    }
    for (const [phase, label] of Object.entries(zhExpected)) {
      expect(formatRunPhaseLabel(phase as AgentRunPhase, 'zh-CN')).toBe(label)
    }
    expect(formatRunPhaseLabel('tools', 'en')).toBe('Running tools')
    expect(formatRunPhaseLabel('done', 'en')).toBe('Completed')
  })

  it('displays real goal, live phase pill, ticking elapsed timer, and expandable tool step details', () => {
    vi.useFakeTimers()
    const base = new Date('2026-12-18T10:00:00.000Z').getTime()
    vi.setSystemTime(base + 1_500)
    const onCancel = vi.fn()

    render(<AgentRunTimeline run={makeRun({ startedAt: base, updatedAt: base + 1_500 })} onCancel={onCancel} />)

    expect(screen.getByTestId('agent-run-goal')).toHaveTextContent('整理 LaunchPad Studio PRD 并创建任务清单')
    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('执行工具')
    expect(screen.getByTestId('agent-run-elapsed')).toHaveTextContent('1.5s')

    act(() => { vi.advanceTimersByTime(1_000) })
    expect(screen.getByTestId('agent-run-elapsed')).toHaveTextContent('2.5s')

    // Steps are expanded while running; tool duration + expandable args/result work cleanly
    const toolStep = screen.getByTestId('agent-run-step-step_tool_1')
    expect(toolStep).toHaveAttribute('data-status', 'ok')
    expect(toolStep).toHaveTextContent('vault_search')
    expect(toolStep).toHaveTextContent('128ms')
    expect(screen.queryByTestId('agent-run-step-details-step_tool_1')).toBeNull()

    fireEvent.click(toolStep.querySelector('button')!)
    const details = screen.getByTestId('agent-run-step-details-step_tool_1')
    expect(details).toHaveTextContent('query="LaunchPad", limit=5')
    expect(details).toHaveTextContent('Hero Grid')

    // Tool label starting with tool name does NOT duplicate the tool prefix
    const prefixedToolStep = screen.getByTestId('agent-run-step-step_tool_2')
    expect(prefixedToolStep.textContent?.trim()).toBe('weft_project_manage:get')

    // Collapsing steps hides list
    const toggle = screen.getByTestId('agent-run-steps-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggle)
    expect(screen.queryByTestId('agent-run-steps-list')).toBeNull()

    // Prominent stop button calls onCancel while running, retry hidden
    expect(screen.queryByTestId('agent-run-retry-btn')).toBeNull()
    fireEvent.click(screen.getByTestId('agent-run-stop-btn'))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('auto-collapses completed runs, shows frozen elapsed time, and navigates when artifact chips are clicked', () => {
    const start = 1_700_000_000_000
    render(
      <MemoryRouter initialEntries={['/library']}>
        <LocationProbe />
        <AgentRunTimeline
          run={makeRun({
            phase: 'done',
            startedAt: start,
            updatedAt: start + 3_200,
            finishedAt: start + 3_200,
            steps: [
              { id: 's1', kind: 'tool', tool: 'project_manage', label: '更新文档', status: 'ok', durationMs: 210 },
            ],
          })}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('已完成')
    expect(screen.getByTestId('agent-run-elapsed')).toHaveTextContent('3.2s')
    expect(screen.getByTestId('agent-run-steps-toggle')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('agent-run-stop-btn')).toBeNull()
    expect(screen.queryByTestId('agent-run-retry-btn')).toBeNull()

    // Click artifact chips to navigate directly in Studio
    fireEvent.click(screen.getByTestId('agent-run-artifact-project-prj_1'))
    expect(screen.getByTestId('router-location')).toHaveTextContent('/build/prj_1')

    fireEvent.click(screen.getByTestId('agent-run-artifact-asset-ast_9'))
    expect(screen.getByTestId('router-location')).toHaveTextContent('/library?asset=ast_9')
    expect(useUIStore.getState().selectedAssetId).toBe('ast_9')

    fireEvent.click(screen.getByTestId('agent-run-artifact-task-tsk_7'))
    expect(screen.getByTestId('router-location')).toHaveTextContent('/tasks?task=tsk_7')

    fireEvent.click(screen.getByTestId('agent-run-artifact-prototype-prt_3'))
    expect(screen.getByTestId('router-location')).toHaveTextContent('/prototypes/prt_3')

    fireEvent.click(screen.getByTestId('agent-run-artifact-folder-fld_2'))
    expect(screen.getByTestId('router-location')).toHaveTextContent('/library?folder=fld_2')

    expect(resolveArtifactHref({ id: 'x', kind: 'custom', title: 'Custom', href: '/topics?topic=t1' })).toBe('/topics?topic=t1')
  })

  it('shows error banner, approval_required badge, and 1-click Retry button on error or cancellation', () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <AgentRunTimeline
        run={makeRun({
          phase: 'error',
          error: 'Upstream provider timeout',
          finishedAt: Date.now(),
          steps: [
            { id: 's_appr', kind: 'tool', tool: 'project_manage', label: '等待审批', status: 'approval_required' },
            { id: 's_err', kind: 'tool', tool: 'mcp_call', label: '外部调用失败', status: 'error', durationMs: 540 },
          ],
        })}
        onRetry={onRetry}
      />,
    )

    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('执行失败')
    expect(screen.getByTestId('agent-run-error')).toBeVisible()
    expect(screen.getByTestId('agent-run-step-s_appr')).toHaveTextContent('待审批')
    expect(screen.getByTestId('agent-run-step-s_err')).toHaveAttribute('data-status', 'error')

    fireEvent.click(screen.getByTestId('agent-run-retry-btn'))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(
      <AgentRunTimeline
        run={makeRun({ phase: 'cancelled', finishedAt: Date.now() })}
        onRetry={onRetry}
      />,
    )
    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('已取消')
    fireEvent.click(screen.getByTestId('agent-run-retry-btn'))
    expect(onRetry).toHaveBeenCalledTimes(2)
  })
})

describe('Refused and unrecognised tool steps', () => {
  const SID = 'sess_refused'
  const toolEvent = (step_status?: string): AgentStreamEventDTO => ({
    session_id: SID, run_id: 'run_r', kind: 'tool', step_id: 't1', tool_name: 'edit_file', step_status,
  })
  const storedRun = () => useAgentRunStore.getState().runsBySession[SID]!

  /** Renders the stored run with its step list open and returns the row for `stepId`. */
  function stepRow(stepId = 't1') {
    render(<AgentRunTimeline run={storedRun()} />)
    const toggle = screen.getByTestId('agent-run-steps-toggle')
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle)
    return screen.getByTestId(`agent-run-step-${stepId}`)
  }

  function expectRefused(element: Element, label = '已拒绝') {
    expect(element).toHaveTextContent(label)
    expect(element.querySelector('.lucide-ban')).not.toBeNull()
    expect(element.querySelector('.lucide-check')).toBeNull()
    expect(element.innerHTML).not.toContain('var(--danger)')
    expect(element.innerHTML).not.toContain('var(--ok)')
  }

  /** The two live parsers: the thread view's and the floating bar's. */
  const LIVE = [
    ['thread view', applyAgentStreamEventToStore],
    ['floating bar', applyAgentSSEToRunStore],
  ] as const

  beforeEach(() => useAgentRunStore.getState().clearRun())

  it.each(LIVE)('keeps a live refusal refused after the run finishes (%s)', (_name, apply) => {
    apply(toolEvent('denied'))
    apply({ session_id: SID, run_id: 'run_r', kind: 'done' })
    const row = stepRow()
    expect(row).toHaveAttribute('data-status', 'denied')
    expectRefused(row)

    act(() => setStudioLocale('en'))
    expect(row).toHaveTextContent('Refused')
  })

  it.each(LIVE)('never turns a status it does not know into a success (%s)', (_name, apply) => {
    apply(toolEvent('sideways'))
    apply({ session_id: SID, run_id: 'run_r', kind: 'done' })
    const row = stepRow()
    expect(row).toHaveAttribute('data-status', 'cancelled')
    expect(row.querySelector('.lucide-check')).toBeNull()
  })

  it.each(LIVE)('still reads a tool result without any status as done (%s)', (_name, apply) => {
    apply(toolEvent())
    expect(storedRun().steps[0]!.status).toBe('ok')
  })

  it.each(LIVE)('reads the unfinished words ACP uses as running (%s)', (_name, apply) => {
    for (const word of ['pending', 'in_progress']) {
      apply(toolEvent(word))
      expect(storedRun().steps[0]!.status, word).toBe('running')
    }
  })

  it('restores refused and unrecognised steps from the server', () => {
    useAgentRunStore.getState().hydrateRun(mapSessionStatusToHydrateInput({
      session_id: SID, run_id: 'run_r', phase: 'done',
      steps: [
        { id: 't1', kind: 'tool', label: 'edit_file', tool: 'edit_file', status: 'denied' },
        { id: 't2', kind: 'tool', label: 'shell', tool: 'shell', status: 'sideways' as never },
      ],
    } as never))
    expectRefused(stepRow('t1'))
    const unknown = screen.getByTestId('agent-run-step-t2')
    expect(unknown).toHaveAttribute('data-status', 'cancelled')
    expect(unknown.querySelector('.lucide-check, .lucide-loader-circle')).toBeNull()
  })

  /** A live turn starts open, a saved message closed. */
  function openToolList() {
    const toggle = screen.getByRole('button', { name: /执行步骤/ })
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle)
  }

  it('shows a refusal in the streaming reply, where the status arrives only as step_status', () => {
    const qc = createStudioQueryClient()
    recordAgentEvent(qc, { session_id: SID, kind: 'tool', tool_name: 'edit_file', content: 'Edit file', step_status: 'denied' })
    render(<AgentStepTimeline turn={readStream(qc, SID).turns[0]!} />)
    const step = screen.getByTestId('agent-tool-step-edit_file')
    expect(step).toHaveAttribute('data-state', 'denied')
    expectRefused(step)
  })

  it('tells refused, unrecognised and successful calls apart in a saved message', () => {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AgentThreadBubble
          msg={{
            id: 'm', session_id: SID, role: 'assistant', created_at: '', content_markdown: 'Done.',
            tool_calls: [
              { tool: 'edit_file', status: 'denied' },
              { tool: 'shell', status: 'sideways' },
              { tool: 'read_file', status: 'ok' },
              { tool: 'write_file', status: 'error' },
            ],
          }}
          daemonReadonly={false} applyingId={null} copied={false} onCopy={vi.fn()} onApplyProposal={vi.fn()}
        />
      </QueryClientProvider>,
    )
    openToolList()
    expectRefused(screen.getByTestId('agent-tool-step-edit_file'))
    expect(screen.getByTestId('agent-tool-step-shell')).toHaveAttribute('data-state', 'cancelled')
    expect(screen.getByTestId('agent-tool-step-read_file')).toHaveAttribute('data-state', 'done')
    expect(screen.getByTestId('agent-tool-step-write_file')).toHaveAttribute('data-state', 'error')
  })

  it('marks a refused step in the floating run strip', () => {
    applyAgentStreamEventToStore(toolEvent('denied'))
    render(
      <LiveAgentRunStrip
        run={storedRun()} fallbackSessionId={null} fallbackRunning={false} queuedCount={0} daemonReadonly={false}
        onOpenDetails={vi.fn()} onStop={vi.fn()} onDismiss={vi.fn()}
      />,
    )
    const badge = screen.getByTestId('live-run-step-badge')
    expect(badge).toHaveTextContent('已拒绝')
    expect(badge.querySelector('.lucide-ban')).not.toBeNull()
  })

  type ChunkEvent = Parameters<typeof recordAgentEvent>[1]
  /** Feeds tool events through the streaming reply and returns its rows. */
  function streamed(...events: Array<Record<string, unknown>>) {
    const qc = createStudioQueryClient()
    for (const event of events) recordAgentEvent(qc, { session_id: SID, kind: 'tool', ...event } as ChunkEvent)
    return readStream(qc, SID).turns[0]!
  }

  it('titles a streamed tool row by its action and keeps the output underneath', () => {
    const rows = streamed(
      { step_id: 'a', step_label: 'Search assets: lake', tool_name: 'weft_asset_search', content: '{"items":[]}' },
      { step_id: 'b', tool_name: 'read_file', content: 'line one' },
      { step_id: 'c', content: 'Ran the build' },
      { step_id: 'd', step_label: 'Run tests', content: 'short', result_preview: 'longer', metadata: { output_preview: 'full output' } },
      { step_id: 'e', step_label: 'Lint', content: 'short', result_preview: 'longer' },
      { step_id: 'f', step_label: 'List files', content: 'List files', result_preview: 'List files' },
    ).steps
    expect(rows.map((row) => row.label)).toEqual(['Search assets: lake', 'read_file', 'Ran the build', 'Run tests', 'Lint', 'List files'])
    // Text that only repeats the title is not offered again as a preview.
    expect(rows.map((row) => row.outputPreview)).toEqual(['{"items":[]}', 'line one', undefined, 'full output', 'longer', undefined])
  })

  it('keeps one streamed row per tool call when the call is reported again', () => {
    const call = { step_id: 'x', step_label: 'Edit notes.md', tool_name: 'Edit notes.md' }
    const rows = streamed(
      { ...call, step_status: 'running', result_preview: 'about to edit' },
      { ...call, step_status: 'denied' },
      // Without an id there is nothing to match on, so these stay two calls.
      { tool_name: 'shell', content: 'a' },
      { tool_name: 'shell', content: 'b' },
    ).steps
    expect(rows.map((row) => [row.label, row.status, row.outputPreview])).toEqual([
      ['Edit notes.md', 'denied', 'about to edit'],
      ['shell', undefined, 'a'],
      ['shell', undefined, 'b'],
    ])
  })

  describe('a refused call reads as one localized line', () => {
    const NOTE = "rejected by the agent's permission setting"
    const ZH = '权限设置不允许，没有执行'
    const EN = 'Not allowed by the permission setting, so it was not run'
    /** What the daemon sends when it refuses an ACP request. */
    const refused = {
      step_id: 't1', step_label: 'Edit notes.md', tool_name: 'Edit notes.md',
      step_status: 'denied', content: NOTE, result_preview: NOTE,
    }

    function expectLocalized(row: HTMLElement) {
      expect(row).toHaveTextContent('Edit notes.md')
      expect(row).toHaveTextContent(ZH)
      expect(row).not.toHaveTextContent('rejected')
      act(() => setStudioLocale('en'))
      expect(row).toHaveTextContent(EN)
      expect(row).not.toHaveTextContent('rejected')
    }

    it('in the streaming reply', () => {
      render(<AgentStepTimeline turn={streamed(refused)} />)
      expectLocalized(screen.getByTestId('agent-tool-step-Edit notes.md'))
    })

    it('in a saved message', () => {
      render(
        <QueryClientProvider client={createStudioQueryClient()}>
          <AgentThreadBubble
            msg={{
              id: 'm', session_id: SID, role: 'assistant', created_at: '', content_markdown: 'Done.',
              tool_calls: [{ tool: 'Edit notes.md', args_summary: 'edit', status: 'denied', result_preview: NOTE }],
            }}
            daemonReadonly={false} applyingId={null} copied={false} onCopy={vi.fn()} onApplyProposal={vi.fn()}
          />
        </QueryClientProvider>,
      )
      openToolList()
      expectLocalized(screen.getByTestId('agent-tool-step-Edit notes.md'))
    })

    it('in the expanded row of the run timeline', () => {
      applyAgentStreamEventToStore({ session_id: SID, run_id: 'run_r', kind: 'tool', ...refused })
      const row = stepRow()
      fireEvent.click(within(row).getByRole('button'))
      expectLocalized(row)
    })
  })
})
