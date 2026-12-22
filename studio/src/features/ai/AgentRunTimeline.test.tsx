import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { setStudioLocale } from '../../i18n'
import type { ActiveAgentRun, AgentRunPhase } from '../../state/agentRunStore'
import { useUIStore } from '../../state/ui'
import { AgentRunTimeline, formatRunPhaseLabel, resolveArtifactHref } from './AgentRunTimeline'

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
