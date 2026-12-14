import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload, subscribeAgentSSE } from '../../api/sse'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentThreadView } from './AgentThreadView'
import { AiHubPage } from './AiHubPage'
import { ContextBudgetMeter } from './ContextBudgetMeter'
import { FloatingAgentBar } from './FloatingAgentBar'

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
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
    stagedDispatch: null,
    dispatchingTaskId: null,
    agentStreaming: false,
    selectedAssetId: null,
    daemonReadonly: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Translucent Direct-Use FloatingAgentBar, Strict Mutual Exclusion, Dual @/ & Remote ACP UI', () => {
  it('enforces strict mutual exclusion when Right Agent drawer is pinned or peeking', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const qc = createStudioQueryClient()
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Resting surface uses glass; focus transitions to a clear solid surface.
    const bar = screen.getByTestId('floating-agent-bar')
    expect(bar).toBeInTheDocument()
    expect(bar.className).toContain('weft-glass-float')
    expect(bar.className).toContain('rounded-full')
    expect(bar).toHaveAttribute('data-surface', 'glass')
    expect(screen.getByTestId('floating-agent-input')).toBeInTheDocument()

    fireEvent.focus(screen.getByTestId('floating-agent-input'))
    expect(screen.getByTestId('floating-agent-bar').className).toContain('bg-[var(--bg-surface)]')
    expect(screen.getByTestId('floating-agent-bar').className).toContain('rounded-2xl')
    expect(screen.getByTestId('floating-agent-bar')).toHaveAttribute('data-surface', 'solid')

    // Peeking Right Agent drawer hides FloatingAgentBar completely
    act(() => {
      useUIStore.setState({ inspectorTab: 'ai', rightDrawerPeeking: true })
    })
    rerender(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.queryByTestId('floating-agent-bar')).not.toBeInTheDocument()

    // Pinned Right Agent drawer also hides FloatingAgentBar completely
    act(() => {
      useUIStore.setState({
        inspectorTab: 'ai',
        rightDrawerPeeking: false,
        rightDrawerMode: 'pinned',
        inspectorOpen: true,
      })
    })
    expect(screen.queryByTestId('floating-agent-bar')).not.toBeInTheDocument()

    // Switching right drawer back to Details re-shows FloatingAgentBar
    act(() => {
      useUIStore.setState({ inspectorTab: 'details' })
    })
    expect(screen.getByTestId('floating-agent-bar')).toBeInTheDocument()
  })

  it('focuses from blank container space and keeps the engaged shape for multiline input', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const bar = screen.getByTestId('floating-agent-bar')
    const textarea = screen.getByTestId('floating-agent-input')
    fireEvent.mouseDown(bar)
    expect(document.activeElement).toBe(textarea)
    fireEvent.change(textarea, { target: { value: 'one\ntwo' } })
    expect(bar.className).toContain('rounded-2xl')
    expect(bar.className).not.toContain('rounded-full')
  })

  it('only renders the context budget meter above the composer thresholds', () => {
    const { rerender } = render(<ContextBudgetMeter text={'x'.repeat(400)} entitiesCount={0} />)
    expect(screen.queryByTestId('context-budget-meter')).not.toBeInTheDocument()
    rerender(<ContextBudgetMeter text={'x'.repeat(401)} entitiesCount={0} />)
    expect(screen.getByTestId('context-budget-meter')).toBeInTheDocument()
    rerender(<ContextBudgetMeter text="short" entitiesCount={1} />)
    expect(screen.queryByTestId('context-budget-meter')).not.toBeInTheDocument()
    rerender(<ContextBudgetMeter text="short" entitiesCount={2} />)
    expect(screen.getByTestId('context-budget-meter')).toBeInTheDocument()
  })

  it('supports upward @ mentions & / slash commands on direct FloatingAgentBar and reveals AI drawer on Enter', async () => {
    const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : undefined
      requests.push({ url, method, body })

      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({
            items: [{ id: 'ast_01', title: '瑞士海报参考', summary: '网格比例' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/projects')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'prj_01', title: '设计系统蓝图', stage: 'building' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/skills')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'sk_1',
                slug: 'auto-tagger',
                name: 'Auto-Tagger',
                description: 'Tag assets',
                builtin: true,
                enabled: true,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/agent/sessions' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'sess_01',
            agent_id: 'weft-byok',
            agent_slug: 'weft-byok',
            title: '整理',
            status: 'completed',
            headless: false,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/acp/sessions/sess_01:prompt' && method === 'POST') {
        return new Response(
          JSON.stringify({ status: 'completed', session: { id: 'sess_01', status: 'completed' } }),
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
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar activeQuery="stage:spark" />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const textarea = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement

    // Typing '/' opens upward slash popover with built-in commands & ACP skills
    fireEvent.change(textarea, { target: { value: '/tag' } })
    await waitFor(() => {
      const pop = screen.getByTestId('agent-mention-popover')
      expect(pop).toHaveAttribute('data-placement', 'top')
      expect(pop).toHaveAttribute('data-mode', 'slash')
      expect(screen.getByTestId('agent-slash-option-tag')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('agent-slash-option-tag'))
    expect(screen.getByTestId('floating-selected-skill')).toHaveTextContent('/auto-tagger')

    // Typing '@' opens upward mention popover over assets, tasks, topics, modules, projects & tags
    fireEvent.change(textarea, { target: { value: '请参考 @' } })
    await waitFor(() => {
      expect(screen.getByTestId('agent-mention-option-asset-ast_01')).toBeInTheDocument()
      expect(screen.getByTestId('agent-mention-option-project-prj_01')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('agent-mention-option-asset-ast_01'))
    expect(textarea).toHaveValue('请参考 ')
    expect(screen.getByText('瑞士海报参考')).toBeVisible()

    // Pressing Enter sends directly & peeks Right Agent drawer (which hides FloatingAgentBar)
    fireEvent.keyDown(textarea, { key: 'Enter' })
    await waitFor(() => {
      const promptReq = requests.find((r) => r.url === '/api/v1/acp/sessions/sess_01:prompt')
      expect(promptReq?.body?.async).toBe(true)
      expect(promptReq?.body?.prompt).toContain('@[瑞士海报参考](weft://asset/ast_01)')
      expect(promptReq?.body?.skill_slug).toBe('auto-tagger')
      expect(promptReq?.body?.asset_ids).toEqual(['ast_01'])
    })
    expect(useUIStore.getState().inspectorTab).toBe('ai')
    expect(useUIStore.getState().rightDrawerPeeking).toBe(true)
  })

  it('shows a retry state when the slash skill catalog is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/skills')) {
        return new Response(JSON.stringify({ error: 'catalog unavailable' }), { status: 400 })
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.change(screen.getByTestId('floating-agent-input'), { target: { value: '/' } })
    expect(await screen.findByTestId('agent-slash-query-error')).toHaveTextContent(
      '这部分 AI 数据暂时不可用',
    )
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()
    expect(screen.getByTestId('agent-slash-option-summarize')).toBeInTheDocument()
  })

  it('keeps the staged task and edited prompt when the right drawer opens before confirmation', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) =>
        Response.json(
          String(url).endsWith(':run-agent')
            ? { task: { id: 'task' }, session: { id: 'thread', status: 'running' }, async: true }
            : { items: [] },
        ),
      )
    const qc = createStudioQueryClient()
    const view = (drawer: boolean) => (
      <QueryClientProvider client={qc}>
        <FloatingAgentBar />
        {drawer && <AgentThreadView selectedAssetId={null} />}
      </QueryClientProvider>
    )
    const { rerender } = render(view(false))
    act(() =>
      useUIStore.getState().stageTaskDispatch({
        taskId: 'task',
        taskTitle: '核对清单',
        priority: 'p1',
        prompt: '核对清单',
        attachedAssets: [],
      }),
    )
    const input = screen.getByTestId('dispatch-prompt')
    fireEvent.change(input, { target: { value: '只核对第一项' } })
    act(() => useUIStore.getState().revealAiDrawer('thread'))
    rerender(view(true))
    expect(screen.queryByTestId('floating-agent-bar')).toBeNull()
    expect(screen.getAllByTestId('dispatch-confirm-bar')).toHaveLength(1)
    expect(screen.getByTestId('dispatch-prompt')).toHaveValue('只核对第一项')
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith(':run-agent'))).toBe(false)
    fireEvent.keyDown(screen.getByTestId('dispatch-prompt'), { key: 'Enter' })
    await waitFor(() => expect(useUIStore.getState().activeSessionId).toBe('thread'))
    const calls = fetch.mock.calls.filter(([url]) => String(url).endsWith(':run-agent'))
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0][1]?.body))).toMatchObject({
      prompt_override: '只核对第一项',
      async: true,
    })
  })

  it('wires the exact same upward @ / popover into AgentThreadView and streams agent.chunk SSE', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/agent/sessions/sess_live') {
        return new Response(
          JSON.stringify({
            id: 'sess_live',
            agent_id: 'weft-byok',
            agent_slug: 'weft-byok',
            title: 'Live',
            status: 'running',
            headless: false,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
            messages: [
              {
                id: 'msg_a1',
                session_id: 'sess_live',
                role: 'assistant',
                content_markdown: '这是一条干净的回复内容。',
                provider_mode: 'live_llm',
                duration_ms: 88,
                created_at: '2026-12-08T00:00:01Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/tasks')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'tsk_1', title: '完成空间画布卡片', status: 'todo' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    useUIStore.setState({ activeSessionId: 'sess_live' })
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <AgentThreadView selectedAssetId={null} />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('thread-copy-msg_a1')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('thread-copy-msg_a1'))
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith('这是一条干净的回复内容。')
    })

    // Type '@' inside Right Agent Drawer composer -> upward popover shows tasks
    const drawerInput = screen.getByTestId('drawer-thread-input') as HTMLTextAreaElement
    fireEvent.change(drawerInput, { target: { value: '检查 @' } })
    await waitFor(() => {
      expect(screen.getByTestId('agent-mention-popover')).toHaveAttribute('data-placement', 'top')
      expect(screen.getByTestId('agent-mention-option-task-tsk_1')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('agent-mention-option-task-tsk_1'))
    expect(drawerInput).toHaveValue('检查 ')
    expect(screen.getByText('完成空间画布卡片')).toBeVisible()

    // SSE agent.chunk + M13 research.digest / canvas.updated / acp.remote.node events
    const seenTypes: string[] = []
    const off = subscribeAgentSSE((evt) => seenTypes.push(evt.type))
    act(() => {
      handleSSEPayload(
        'agent.chunk',
        JSON.stringify({ session_id: 'sess_live', kind: 'text', delta: '正在整理 3 项资产…' }),
        qc,
      )
      handleSSEPayload(
        'research.digest',
        JSON.stringify({ watch_id: 'rw_1', digest_id: 'd_1' }),
        qc,
      )
      handleSSEPayload(
        'canvas.updated',
        JSON.stringify({ board_id: 'default', action: 'move' }),
        qc,
      )
      handleSSEPayload(
        'acp.remote.node',
        JSON.stringify({ node_id: 'node_1', state: 'online' }),
        qc,
      )
    })
    off()

    await waitFor(() => {
      expect(screen.getByTestId('agent-streaming-bubble')).toHaveTextContent('正在整理 3 项资产…')
    })
    expect(seenTypes).toEqual(
      expect.arrayContaining([
        'agent.chunk',
        'research.digest',
        'canvas.updated',
        'acp.remote.node',
      ]),
    )
  })

  it('renders RemoteAcpPanel inside AgentManagerPanel with agy-acp compliance badge, node enroll & revoke 4003', async () => {
    const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : undefined
      requests.push({ url, method, body })

      if (url.startsWith('/api/v1/acp/agents') && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ag_1',
                slug: 'weft-byok',
                name: 'Weft 内置模型',
                kind: 'byok',
                command: '',
                sandbox_mode: 'read_only',
                max_concurrency: 2,
                timeout_sec: 120,
                enabled: true,
                builtin: true,
                status: 'healthy',
              },
            ],
            discovered: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/license/status') {
        return new Response(
          JSON.stringify({
            tier: 'pro',
            source: 'license_key',
            pro_active: true,
            trial_active: false,
            trial_days_left: 0,
            trial_used: true,
            entitlement_mode: 'soft',
            limits: {
              max_sync_peers: 10,
              max_research_watches: 20,
              max_workspaces: 10,
              remote_acp: true,
              white_label_branding: true,
            },
            usage: { sync_peers: 0, research_watches: 0, workspaces: 1, remote_acp_nodes: 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/acp/agents' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'ag_remote_1',
            slug: 'gpu-claude',
            name: String(body?.name ?? 'Remote'),
            kind: 'acp_remote',
            remote_node_id: 'rn_1',
            engine_id: 'claude-acp',
            sandbox_mode: 'read_only',
            max_concurrency: 2,
            timeout_sec: 120,
            enabled: true,
            builtin: false,
            status: 'healthy',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/acp/remote/engines')) {
        return new Response(
          JSON.stringify({
            protocol: 'acp.remote.v1',
            node_protocol: 'lares.node.v2',
            engines: [
              {
                engine_id: 'claude-acp',
                family: 'claude',
                label: 'Claude ACP',
                resolved_path: '~/bin/claude',
                binary_sha256: 'abcdef0123456789',
                installed: true,
                local_only_non_route: false,
              },
              {
                engine_id: 'agy-acp',
                family: 'agy',
                label: 'Antigravity ACP',
                resolved_path: '~/bin/agy',
                binary_sha256: '1234567890abcdef',
                installed: true,
                local_only_non_route: true,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/acp/remote/nodes' && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'rn_1',
                node_id: 'mac-studio-01',
                name: 'Mac Studio GPU',
                endpoint_url: 'wss://studio.internal:8443',
                transport: 'wss',
                state: 'online',
                engines: ['claude-acp', 'codex-acp'],
                sandbox_tier: 'tier1_os_sandbox',
                allowed_risk_tier: 'R2',
                redaction_count: 4,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/acp/remote/nodes:enroll' && method === 'POST') {
        return new Response(
          JSON.stringify({
            enrollment_token: 'enr_one_time_secret',
            connect_command:
              'lares-node connect --hub http://127.0.0.1:7777 --token enr_one_time_secret --protocol acp.remote.v1',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/acp/remote/nodes/rn_1:revoke' && method === 'POST') {
        return new Response(JSON.stringify({ revoked: true, close_code: 4003 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <AiHubPage />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('ai-tab-agents'))
    await waitFor(() => {
      expect(screen.getByTestId('remote-acp-panel')).toBeInTheDocument()
      expect(screen.getByTestId('engine-local-only-agy-acp')).toHaveTextContent(
        '仅限本机 · 禁止远程反代',
      )
      expect(screen.getByTestId('remote-node-card-rn_1')).toHaveTextContent('脱敏 4 次')
    })

    // Zero raw snake_case enum leaks inside AgentManagerPanel
    expect(screen.getByTestId('agent-manager-panel').textContent).not.toContain('read_only')
    expect(screen.getByTestId('agent-manager-panel').textContent).not.toContain('headless_cli')

    // Bind online remote node + non-AGY engine as acp_remote agent
    fireEvent.click(screen.getByTestId('remote-node-bind-rn_1'))
    fireEvent.click(screen.getByTestId('bind-remote-agent-submit'))
    await waitFor(() => {
      const createAgent = requests.find(
        (r) => r.url === '/api/v1/acp/agents' && r.method === 'POST',
      )
      expect(createAgent?.body?.kind).toBe('acp_remote')
      expect(createAgent?.body?.remote_node_id).toBe('rn_1')
      expect(createAgent?.body?.engine_id).toBe('claude-acp')
    })

    // Revoke node (4003)
    fireEvent.click(screen.getByTestId('remote-node-revoke-rn_1'))
    await waitFor(() => {
      expect(requests.some((r) => r.url === '/api/v1/acp/remote/nodes/rn_1:revoke')).toBe(true)
    })

    // Pair new remote node modal -> one-time enr_ token + copyable lares-node connect CLI
    fireEvent.click(screen.getByTestId('enroll-remote-node-btn'))
    fireEvent.change(screen.getByTestId('enroll-node-name'), {
      target: { value: 'linux-worker-02' },
    })
    fireEvent.click(screen.getByTestId('enroll-submit-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('remote-enroll-result')).toHaveTextContent('lares-node connect')
      expect(screen.getByTestId('remote-enroll-result')).toHaveTextContent('enr_one_time_secret')
    })
  })

  it('reopens dismissed @ / / popovers via top-rail trigger or textarea focus and clamps portal within resized drawer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [{ id: 'ast_01', title: '声景采样' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const textarea = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement
    fireEvent.focus(textarea)
    fireEvent.change(textarea, { target: { value: '@' } })
    expect(await screen.findByTestId('agent-mention-popover')).toBeInTheDocument()

    // Clicking @ trigger while open must not dismiss-lock or duplicate '@'
    const triggerAt = screen.getByTestId('floating-trigger-at')
    fireEvent.mouseDown(triggerAt)
    fireEvent.click(triggerAt)
    expect(textarea).toHaveValue('@')
    expect(screen.getByTestId('agent-mention-popover')).toBeInTheDocument()

    // Click outside dismisses, then clicking @ trigger reopens cleanly
    fireEvent.mouseDown(document.body)
    expect(screen.queryByTestId('agent-mention-popover')).not.toBeInTheDocument()
    fireEvent.mouseDown(triggerAt)
    fireEvent.click(triggerAt)
    expect(await screen.findByTestId('agent-mention-popover')).toBeInTheDocument()

    // Dismiss again via Escape, then refocusing textarea reopens
    fireEvent.keyDown(textarea, { key: 'Escape' })
    expect(screen.queryByTestId('agent-mention-popover')).not.toBeInTheDocument()
    fireEvent.focus(textarea)
    expect(await screen.findByTestId('agent-mention-popover')).toBeInTheDocument()
  })

  it('clamps mention portal within anchorRef across 320px..680px drawer resize and applies dynamic peek offset + wide bubble mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/agent/sessions/sess_wide') {
        return new Response(
          JSON.stringify({
            id: 'sess_wide',
            agent_id: 'weft-byok',
            agent_slug: 'weft-byok',
            title: 'Wide',
            status: 'completed',
            headless: false,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
            messages: [
              {
                id: 'msg_u1',
                session_id: 'sess_wide',
                role: 'user',
                content_markdown: '展示宽屏排版',
                created_at: '2026-12-08T00:00:00Z',
              },
              {
                id: 'msg_a1',
                session_id: 'sess_wide',
                role: 'assistant',
                content_markdown: '```ts\nconst x = 1\n```',
                provider_mode: 'live_llm',
                created_at: '2026-12-08T00:00:01Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [{ id: 'ast_01', title: '资产一' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    // 1. Dynamic peek offset on FloatingAgentBar using rightDrawerWidth
    act(() => {
      useUIStore.setState({
        rightDrawerPeeking: true,
        inspectorTab: 'details',
        rightDrawerWidth: 560,
      } as never)
    })
    const qc = createStudioQueryClient()
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const outerWrap = screen.getByTestId('floating-agent-bar').parentElement!
    expect(outerWrap).toHaveAttribute('data-right-offset', '580')
    expect(outerWrap.style.getPropertyValue('--floating-right-offset')).toBe('580px')
    expect(outerWrap.className).toContain('md:pr-[var(--floating-right-offset)]')
    unmount()

    // 2. Wide bubble layout + clamped portal positioning inside AgentThreadView
    act(() => {
      useUIStore.setState({ activeSessionId: 'sess_wide', rightDrawerWidth: 560 } as never)
    })
    render(
      <QueryClientProvider client={qc}>
        <AgentThreadView selectedAssetId={null} />
      </QueryClientProvider>,
    )

    const threadView = screen.getByTestId('agent-thread-view')
    expect(threadView).toHaveAttribute('data-wide', 'true')
    await waitFor(() => {
      expect(screen.getByTestId('thread-copy-msg_a1')).toBeInTheDocument()
    })
    const assistantBubble = screen.getByTestId('thread-copy-msg_a1').closest('article')!
    expect(assistantBubble).toHaveAttribute('data-wide', 'true')
    expect(assistantBubble.querySelector('.weft-prose')).not.toHaveClass('weft-prose-compact')

    // Mock narrow 320px drawer anchor rect within 1024px jsdom viewport and verify popover stays within [rect.left, rect.right]
    const card = screen.getByTestId('drawer-composer-card')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
      left: 720,
      right: 1010,
      top: 520,
      bottom: 620,
      width: 290,
      height: 100,
      x: 720,
      y: 520,
      toJSON: () => ({}),
    })
    fireEvent.change(screen.getByTestId('drawer-thread-input'), { target: { value: '@' } })
    const popover = await screen.findByTestId('agent-mention-popover')
    const popLeft = parseFloat(popover.style.left)
    const popWidth = parseFloat(popover.style.width)
    expect(popLeft).toBeGreaterThanOrEqual(720)
    expect(popLeft + popWidth).toBeLessThanOrEqual(1010)
    expect(popLeft + popWidth).toBeLessThanOrEqual(window.innerWidth - 8)
  })
})
