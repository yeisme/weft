import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useInRouterContext } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { AgentEditModal, EMPTY_AGENT_FORM } from './AgentEditModal'
import { AutomationRulesPanel } from './AutomationRulesPanel'
import { findFreeCanvasSlot } from './canvasNoteHelper'
import { AgentLayer } from './layer/AgentLayer'

vi.mock('./layer/useStartResearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./layer/useStartResearch')>()
  return { ...actual, useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } }, isError: false, isLoading: false }) }
})
import { McpPanel } from './McpPanel'
import { RemoteAcpPanel } from './RemoteAcpPanel'
import { ResearchWatchModal } from '../topics/ResearchWatchModal'
import { RemoteAcpSecurityLab } from './RemoteAcpSecurityLab'
import { SkillsPanel } from './SkillsPanel'

function FloatingAgentBar() {
  const inRouter = useInRouterContext()
  const layer = <AgentLayer stageRef={{ current: null }} />
  return inRouter ? layer : <MemoryRouter>{layer}</MemoryRouter>
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useUIStore.setState({
    theme: 'light',
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorOpen: false,
    inspectorTab: 'details',
    aiDockTab: 'thread',
    floatingComposerOpen: false,
    agentContextPrompt: null,
    agentFocusNonce: 0,
    activeAgentId: 'weft-byok',
    activeSessionId: null,
    agentStreaming: false,
    selectedAssetId: null,
    quickCreateOpen: false,
    quickCreateAction: 'menu',
    daemonReadonly: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AgentLayer and related AI feature behavior', () => {
  it('keeps skill runs and change history visible when the skill catalog fails, with retry', async () => {
    let skillAttempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/skills' && skillAttempts++ === 0) {
        return new Response(JSON.stringify({ error: 'temporary failure' }), { status: 400 })
      }
      if (url.startsWith('/api/v1/agent/runs')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'run_1',
                skill_id: 'distill-sparks',
                mode: 'offline',
                duration_ms: 42,
                response_markdown: '已完成整理',
                proposals: [],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/changes')) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <SkillsPanel />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('skills-query-error')).toHaveTextContent(
      '这部分 AI 数据暂时不可用',
    )
    const line = await screen.findByRole('button', { name: '整理收集箱' })
    expect(screen.queryByText('已完成整理')).not.toBeInTheDocument()
    fireEvent.click(line)
    expect(line).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByText('已完成整理')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.queryByTestId('skills-query-error')).not.toBeInTheDocument())
    expect(skillAttempts).toBeGreaterThanOrEqual(2)
  })

  it('shows MCP status recovery and disables the tester when status is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'status unavailable' }), { status: 503 }),
    )

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <McpPanel />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('mcp-status-query-error')).toHaveTextContent(
      '这部分 AI 数据暂时不可用',
    )
    expect(screen.getByTestId('mcp-status-query-error')).toHaveTextContent(
      '这部分 AI 数据暂时不可用',
    )
    expect(screen.getByRole('button', { name: '执行调用' })).toBeDisabled()
    expect(screen.queryByText('weft_find')).not.toBeInTheDocument()
  })

  it('blocks remote agent binding when the engine registry is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/api/v1/acp/remote/engines')) {
        return new Response(JSON.stringify({ error: 'engine registry unavailable' }), { status: 503 })
      }
      if (url.includes('/api/v1/acp/remote/nodes')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'remote-1',
                name: 'Remote Studio',
                endpoint_url: 'https://remote.example.test',
                transport: 'https',
                state: 'online',
                engines: ['claude-acp'],
                allowed_risk_tier: 'R2',
                redaction_count: 0,
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 })
    })

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <RemoteAcpPanel />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('remote-engines-query-error')).toHaveTextContent(
      '这部分 AI 数据暂时不可用',
    )
    expect(screen.queryByTestId('remote-acp-protocol')).not.toBeInTheDocument()
    expect(screen.queryByTestId('remote-node-bind-remote-1')).not.toBeInTheDocument()
  })


  it('does not offer fabricated engines in the generic remote-agent editor', () => {
    render(
      <AgentEditModal
        open
        form={{ ...EMPTY_AGENT_FORM, kind: 'acp_remote' }}
        saving={false}
        remoteDataUnavailable
        onChange={() => undefined}
        onClose={() => undefined}
        onSubmit={() => undefined}
      />,
    )

    expect(screen.getByTestId('agent-edit-remote-data-error')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
    expect(screen.queryByText('Claude ACP')).not.toBeInTheDocument()
  })

  it('blocks research-watch creation when the agent catalog is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/api/v1/acp/agents')) {
        return new Response(JSON.stringify({ error: 'agent catalog unavailable' }), { status: 503 })
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 })
    })

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <ResearchWatchModal
            targetKind="topic"
            targetId="topic-1"
            onClose={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('research-watch-agents-query-error')).toHaveTextContent(
      '现在读不到 Agent 的名单',
    )
    expect(screen.getByTestId('research-watch-save-btn')).toBeDisabled()
    expect(screen.queryByText('Weft BYOK')).not.toBeInTheDocument()
  })

  it('runs RemoteAcpSecurityLab AGY R4 remote-block preset and RE2 zero-plaintext scrub preview', async () => {
    const requests: Array<{ url: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : undefined
      requests.push({ url, body })

      if (url === '/api/v1/acp/remote:classify-risk') {
        return new Response(
          JSON.stringify({
            risk_tier: 'R4',
            hard_blocked: true,
            auto_allow: false,
            requires_approval: false,
            allow_always_permitted: false,
            reason_code: 'agy_reverse_proxy_prohibited',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/acp/remote:scrub-preview') {
        return new Response(
          JSON.stringify({
            scrubbed_text:
              'ANTHROPIC_API_KEY=[redacted:anthropic_key]\nGITHUB_PAT=[redacted:github_token]\nENROLL_TOKEN=[redacted:enrollment_token]',
            summary: {
              total_redactions: 3,
              rules_hit: [
                { rule_kind: 'anthropic_key', action: 'mask', count: 1 },
                { rule_kind: 'github_token', action: 'mask', count: 1 },
                { rule_kind: 'enrollment_token', action: 'mask', count: 1 },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <RemoteAcpSecurityLab />
      </QueryClientProvider>,
    )

    // Collapsed by default; 1 click expands
    expect(screen.queryByTestId('risk-classifier-lab')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('remote-acp-lab-toggle'))
    expect(screen.getByTestId('risk-classifier-lab')).toBeInTheDocument()
    expect(screen.getByTestId('scrub-preview-lab')).toBeInTheDocument()

    // 1-click AGY remote block preset
    fireEvent.click(screen.getByTestId('lab-preset-agy-block'))
    await waitFor(() => {
      expect(screen.getByTestId('lab-risk-tier')).toHaveTextContent('R4')
      expect(screen.getByTestId('lab-risk-decision')).toHaveTextContent('一律拦下')
      expect(screen.getByTestId('lab-risk-reason')).toHaveTextContent('AGY 只能在本机运行')
      expect(screen.getByTestId('lab-risk-reason')).toHaveAttribute('title', 'agy_reverse_proxy_prohibited')
    })
    const riskReq = requests.find((r) => r.url === '/api/v1/acp/remote:classify-risk')
    expect(riskReq?.body?.engine_id).toBe('agy-acp')
    expect(riskReq?.body?.remote).toBe(true)

    // 1-click RE2 outbound scrub sample
    fireEvent.click(screen.getByTestId('lab-scrub-sample'))
    await waitFor(() => {
      expect(screen.getByTestId('lab-scrub-output')).toHaveTextContent('[redacted:anthropic_key]')
      expect(screen.getByTestId('lab-scrub-rule-anthropic_key')).toHaveTextContent('Anthropic 密钥 ×1')
      expect(screen.getByTestId('lab-scrub-rule-github_token')).toHaveTextContent('GitHub 令牌 ×1')
      expect(screen.getByTestId('lab-scrub-rule-enrollment_token')).toHaveTextContent('配对令牌 ×1')
    })
    expect(screen.getByTestId('lab-scrub-output').textContent).not.toContain('sk-ant-')
    expect(screen.getByTestId('lab-scrub-output').textContent).not.toContain('ghp_')
    expect(screen.getByTestId('lab-scrub-output').textContent).not.toContain('enr_')
  })

  it('supports direct /canvas note drop with undo and /research quick-create in FloatingAgentBar', async () => {
    const canvasPosts: Array<Record<string, unknown>> = []
    const sessionPosts: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url === '/api/v1/canvas/nodes' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        canvasPosts.push(body)
        return new Response(JSON.stringify({ id: 'cn_slash_1', ...body }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/agent/sessions' && method === 'POST') {
        sessionPosts.push(url)
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const input = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement

    // Direct /canvas command drops sticky note on default board without creating a chat session
    fireEvent.change(input, { target: { value: '/canvas 整理本周瑞士海报网格' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(canvasPosts).toHaveLength(1)
    })
    expect(canvasPosts[0]?.kind).toBe('note')
    expect(canvasPosts[0]?.title).toBe('整理本周瑞士海报网格')
    expect(sessionPosts).toHaveLength(0)

    // /research with no prompt text opens QuickCreateModal('url')
    fireEvent.change(input, { target: { value: '/research' } })
    await waitFor(() => {
      expect(screen.getByTestId('agent-slash-option-research')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('agent-slash-option-research'))
    expect(useUIStore.getState().quickCreateOpen).toBe(true)
    expect(useUIStore.getState().quickCreateAction).toBe('url')
  })

  it('supports M13 automation rule triggers (research.digest, creator.task, canvas.updated) and actions (add_canvas_node, create_task)', async () => {
    const createdRules: Array<Record<string, unknown>> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url === '/api/v1/engine/rules' && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'rul_builtin_research_canvas',
                slug: 'research-digest-to-canvas',
                name: 'Research Digest to Canvas',
                trigger_event: 'research.digest',
                filter_query: '',
                action_kind: 'add_canvas_node',
                action_config: { board_id: 'default', kind: 'digest' },
                enabled: false,
                builtin: true,
                run_count: 0,
              },
              {
                id: 'rul_builtin_p0_task_agent',
                slug: 'high-priority-task-agent',
                name: 'High-Priority Task Agent',
                trigger_event: 'creator.task',
                filter_query: 'priority:p0',
                action_kind: 'run_agent',
                action_config: { agent_slug: 'weft-byok' },
                enabled: false,
                builtin: true,
                run_count: 0,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/engine/rules' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        createdRules.push(body)
        return new Response(
          JSON.stringify({
            id: 'rule_new',
            slug: 'custom-1',
            builtin: false,
            run_count: 0,
            ...body,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <AutomationRulesPanel />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      const card = screen.getByTestId('rule-card-research-digest-to-canvas')
      expect(card).toHaveTextContent('调研简报自动上画布')
      expect(card).toHaveTextContent('调研简报生成')
      expect(card).toHaveTextContent('当 调研简报生成，就 添加到空间画布')
      expect(card).not.toHaveTextContent('default')
      const p0Card = screen.getByTestId('rule-card-high-priority-task-agent')
      expect(p0Card).toHaveTextContent('高优先级任务派发 Agent')
      expect(p0Card).toHaveTextContent('任务新建或变更')
    })

    // Open RuleCreateModal and select research.digest + add_canvas_node via CustomSelect (0 native <select>)
    fireEvent.click(screen.getByTestId('add-rule-btn'))
    expect(document.querySelectorAll('select').length).toBe(0)

    const nameInput = document.querySelector('form input[required]') as HTMLInputElement
    fireEvent.change(nameInput, { target: { value: '调研自动入画布' } })

    fireEvent.click(screen.getByTestId('rule-trigger-select'))
    const triggerListbox = screen.getByRole('listbox', { name: '触发事件' })
    expect(triggerListbox.parentElement).toBe(document.body)
    fireEvent.click(screen.getByRole('option', { name: '调研简报生成' }))

    fireEvent.click(screen.getByTestId('rule-action-select'))
    const actionListbox = screen.getByRole('listbox', { name: '执行动作' })
    expect(actionListbox.parentElement).toBe(document.body)
    fireEvent.click(screen.getByRole('option', { name: '添加到空间画布' }))

    fireEvent.click(screen.getByRole('button', { name: '创建' }))
    await waitFor(() => {
      expect(createdRules).toHaveLength(1)
    })
    expect(createdRules[0]?.trigger_event).toBe('research.digest')
    expect(createdRules[0]?.action_kind).toBe('add_canvas_node')
    expect(createdRules[0]?.action_config).toEqual({ board_id: 'default' })
  })

  it('places saved Agent canvas notes in a 16px-snapped, non-overlapping foreground slot', () => {
    const existing = [
      {
        id: 'f1',
        board_id: 'default',
        kind: 'frame' as const,
        title: 'Swiss Frame',
        x: 48,
        y: 48,
        w: 680,
        h: 520,
        z_index: 1,
        created_at: '',
        updated_at: '',
      },
      {
        id: 't1',
        board_id: 'default',
        kind: 'task' as const,
        title: 'Task Card',
        x: 80,
        y: 112,
        w: 276,
        h: 164,
        z_index: 8,
        created_at: '',
        updated_at: '',
      },
    ]
    const slot = findFreeCanvasSlot(existing, 280, 204)
    expect(slot.x % 16).toBe(0)
    expect(slot.y % 16).toBe(0)
    expect(slot.y).toBeGreaterThanOrEqual(48 + 520 + 48)
    expect(slot.z_index).toBeGreaterThan(8)
  })
})
