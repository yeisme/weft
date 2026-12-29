import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useInRouterContext } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload, subscribeAgentSSE } from '../../api/sse'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useAgentRunStore } from '../../state/agentRunStore'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentThreadView } from './AgentThreadView'
import { AgentManagerPanel } from './AgentManagerPanel'
import { ContextBudgetMeter } from './ContextBudgetMeter'
import { AgentLayer } from './layer/AgentLayer'

vi.mock('./layer/useStartResearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./layer/useStartResearch')>()
  return { ...actual, useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } }, isError: false, isLoading: false }) }
})

function FloatingAgentBar({ activeQuery }: { activeQuery?: string }) {
  const inRouter = useInRouterContext()
  const layer = <AgentLayer activeQuery={activeQuery} stageRef={{ current: null }} />
  return inRouter ? layer : <MemoryRouter>{layer}</MemoryRouter>
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useAgentRunStore.getState().clearRun()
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
    activeBuildDocument: null,
    activePrototypeContext: null,
    activeCanvasBoardId: null,
    daemonReadonly: false,
  })
})

afterEach(() => {
  useAgentRunStore.getState().clearRun()
  cleanup()
  vi.restoreAllMocks()
})

describe('AgentLayer and AgentComposer behavior', () => {
  it('yields until the last modal closes without losing the draft or the opener', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: [] }))
    const client = createStudioQueryClient()
    const app = (depth: number) => (
      <QueryClientProvider client={client}>
        <FloatingAgentBar />
        <Modal bare open={depth > 0} title="Commands" onClose={vi.fn()}><input aria-label="Command" /></Modal>
        <Modal open={depth > 1} title="Details" onClose={vi.fn()}>Details</Modal>
      </QueryClientProvider>
    )
    const { rerender } = render(app(0))
    const layer = screen.getByTestId('agent-layer')
    const field = screen.getByTestId('floating-agent-input')
    act(() => field.focus())
    fireEvent.change(field, { target: { value: 'keep this draft' } })
    rerender(app(1))
    expect(layer).toHaveAttribute('inert')
    expect(screen.getByLabelText('Command')).toHaveFocus()
    rerender(app(2))
    rerender(app(1))
    expect(layer).toHaveAttribute('inert')
    rerender(app(0))
    expect(layer).not.toHaveAttribute('inert')
    expect(field).toHaveValue('keep this draft')
    expect(field).toHaveFocus()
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
        <MemoryRouter><AgentThreadView selectedAssetId={null} /></MemoryRouter>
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
    expect(drawerInput).toHaveValue('检查 @完成空间画布卡片 ')
    expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent('@完成空间画布卡片')
    expect(screen.queryByTestId('entity-pill-task-tsk_1')).toBeNull()

    // SSE agent.chunk + M13 research.digest / canvas.updated / acp.remote.node events
    const seenTypes: string[] = []
    const off = subscribeAgentSSE((evt) => seenTypes.push(evt.type))
    act(() => {
      handleSSEPayload(
        'agent.chunk',
        JSON.stringify({ session_id: 'sess_live', kind: 'text', delta: '正在整理 3 项素材…' }),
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
      expect(screen.getByTestId('agent-streaming-bubble')).toHaveTextContent('正在整理 3 项素材…')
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
        <AgentManagerPanel />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('remote-acp-panel')).toBeInTheDocument()
      expect(screen.getByTestId('engine-local-only-agy-acp')).toHaveTextContent('只能在本机用')
      expect(screen.getByTestId('remote-node-card-rn_1')).toHaveTextContent('涂掉过 4 处密钥')
    })

    const details = screen.getByTestId('remote-diagnostics')
    expect(details).not.toHaveAttribute('open')
    expect(screen.getByTestId('remote-acp-protocol')).not.toBeVisible()
    expect(screen.getByTestId('remote-engine-card-claude-acp')).not.toHaveTextContent('sha256')
    fireEvent.click(screen.getByText('技术诊断'))
    expect(screen.getByTestId('remote-acp-protocol')).toBeVisible()
    expect(details).toHaveTextContent('sha256:abcdef0123456789')
    fireEvent.click(screen.getByText('技术诊断'))
    expect(details).not.toHaveAttribute('open')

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

    // Revoke node (4003): in the menu of its line, and asked before it is done
    await waitFor(() => expect(screen.queryByTestId('bind-remote-agent-form')).not.toBeInTheDocument())
    fireEvent.click(screen.getByTestId('remote-node-more-rn_1'))
    fireEvent.click(screen.getByTestId('context-menu-item-revoke'))
    expect(requests.some((r) => r.url === '/api/v1/acp/remote/nodes/rn_1:revoke')).toBe(false)
    fireEvent.click(screen.getByTestId('remote-node-revoke-yes'))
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

  it('opens @ picker after CJK punctuation with fuzzy search across Assets/Projects/Folders/Prototypes and syncs atomic Backspace deletion', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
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
          JSON.stringify({ items: [{ id: 'prj_01', title: '品牌视觉文档', stage: 'building' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/collections')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'col_01', kind: 'folder', name: '灵感收藏夹', item_count: 5 }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/prototypes')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'proto_01', slug: 'hero-proto', title: '首页交互原型', device_type: 'desktop' }] }),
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
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const textarea = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement

    // Email addresses must NOT falsely trigger the @ picker
    fireEvent.change(textarea, { target: { value: 'contact user@example.com' } })
    expect(screen.queryByTestId('agent-mention-popover')).toBeNull()

    // Typing @ directly after CJK punctuation reliably opens picker across Assets, Projects, Folders, Prototypes
    fireEvent.change(textarea, { target: { value: '请先参考。@' } })
    await waitFor(() => {
      expect(screen.getByTestId('agent-mention-option-asset-ast_01')).toBeInTheDocument()
      expect(screen.getByTestId('agent-mention-option-project-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('agent-mention-option-folder-col_01')).toBeInTheDocument()
      expect(screen.getByTestId('agent-mention-option-prototype-proto_01')).toBeInTheDocument()
    })

    // ArrowDown / ArrowUp navigates cleanly across mention options
    expect(screen.getByTestId('agent-mention-option-asset-ast_01')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(textarea, { key: 'ArrowDown' })
    expect(screen.getByTestId('agent-mention-option-project-prj_01')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(textarea, { key: 'ArrowUp' })
    expect(screen.getByTestId('agent-mention-option-asset-ast_01')).toHaveAttribute('aria-selected', 'true')

    // Fuzzy subsequence search ('海参' -> '瑞士海报参考') ranks the match first and Tab inserts cleanly ONCE
    fireEvent.change(textarea, { target: { value: '请先参考。@海参' } })
    await waitFor(() => {
      expect(screen.getByTestId('agent-mention-option-asset-ast_01')).toBeInTheDocument()
      expect(screen.queryByTestId('agent-mention-option-folder-col_01')).toBeNull()
    })
    fireEvent.keyDown(textarea, { key: 'Tab' })
    expect(textarea).toHaveValue('请先参考。@瑞士海报参考 ')
    expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent('@瑞士海报参考')
    expect(screen.queryByTestId('entity-pill-asset-ast_01')).toBeNull()

    // Backspacing INSIDE the @Title token atomically deletes the token AND removes the entity (zero orphan chip!)
    textarea.setSelectionRange(9, 9) // inside '@瑞士海报参考'
    fireEvent.keyDown(textarea, { key: 'Backspace' })
    expect(textarea).toHaveValue('请先参考。 ')
    expect(screen.queryByTestId('composer-inline-mention')).toBeNull()
    expect(screen.queryByTestId('entity-pill-asset-ast_01')).toBeNull()
  })

})
