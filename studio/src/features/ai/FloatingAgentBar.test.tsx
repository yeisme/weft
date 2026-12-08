import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload } from '../../api/sse'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentThreadView } from './AgentThreadView'
import { AiHubPage } from './AiHubPage'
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
    agentStreaming: false,
    selectedAssetId: null,
    daemonReadonly: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('FloatingAgentBar Dynamic Island, Live SSE Thread & AI Hub 2x Usability', () => {
  it('expands pill, opens / slash skill picker, selects skill, and sends localized prompt', async () => {
    const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      requests.push({ url, method, body })

      if (url.startsWith('/api/v1/acp/agents')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ag_byok',
                slug: 'weft-byok',
                name: '内置模型',
                kind: 'byok',
                command: '',
                sandbox_mode: 'read_only',
                max_concurrency: 2,
                timeout_sec: 120,
                enabled: true,
                builtin: true,
                status: 'idle',
              },
            ],
            discovered: [],
          }),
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
                description: 'English raw description',
                system_prompt: 'tag',
                builtin: true,
                enabled: true,
              },
              {
                id: 'sk_2',
                slug: 'distill-sparks',
                name: 'Distill Sparks',
                description: 'English raw description',
                system_prompt: 'distill',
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
            agent_id: 'ag_byok',
            agent_slug: 'weft-byok',
            title: '整理标签',
            status: 'running',
            headless: false,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/agent/sessions/sess_01:prompt' && method === 'POST') {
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

    // Collapsed slim island shows quick micro-chips (整理 / 翻译)
    expect(screen.getByTestId('floating-quick-curate')).toHaveTextContent('整理')
    expect(screen.getByTestId('floating-quick-translate')).toHaveTextContent('翻译')

    // Expands on click and renders 4 contextual library intent chips
    fireEvent.click(screen.getByTestId('floating-agent-pill'))
    expect(screen.getByTestId('floating-agent-expanded')).toBeInTheDocument()
    expect(screen.getByTestId('floating-context-pill')).toHaveTextContent('stage:spark')
    expect(screen.getByTestId('floating-intent-suggest-tags')).toHaveTextContent('建议标签')
    expect(screen.getByTestId('floating-intent-translate')).toHaveTextContent('双语翻译')
    expect(screen.getByTestId('floating-intent-summarize')).toHaveTextContent('提炼摘要')
    expect(screen.getByTestId('floating-intent-blueprint')).toHaveTextContent('生成蓝图')

    // Typing '/' opens slash skill picker with localized Chinese builtin skill names
    const textarea = screen.getByTestId('floating-agent-input')
    fireEvent.change(textarea, { target: { value: '/auto' } })
    await waitFor(() => {
      expect(screen.getByTestId('floating-slash-menu')).toBeInTheDocument()
      expect(screen.getByTestId('slash-skill-auto-tagger')).toHaveTextContent('建议标签')
    })

    // Selecting skill attaches chip & clears slash token
    fireEvent.click(screen.getByTestId('slash-skill-auto-tagger'))
    expect(screen.getByTestId('floating-selected-skill')).toHaveTextContent('/auto-tagger')

    // Send prompt -> creates session + sends prompt with zh-CN locale + opens right AI drawer
    fireEvent.change(textarea, { target: { value: '帮我补全标签' } })
    fireEvent.click(screen.getByTestId('floating-agent-send'))

    await waitFor(() => {
      expect(requests.some((r) => r.url === '/api/v1/agent/sessions' && r.method === 'POST')).toBe(
        true,
      )
      const promptReq = requests.find((r) => r.url === '/api/v1/agent/sessions/sess_01:prompt')
      expect(promptReq?.body?.locale).toBe('zh-CN')
      expect(promptReq?.body?.skill_slug).toBe('auto-tagger')
    })
    expect(useUIStore.getState().activeSessionId).toBe('sess_01')
    expect(useUIStore.getState().inspectorTab).toBe('ai')
    expect(useUIStore.getState().rightDrawerPeeking).toBe(true)
  })

  it('reacts to sendAssetToAgent by auto-expanding, resolving asset title, focusing & prefilling, and fires collapsed quick chips', async () => {
    const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      requests.push({ url, method, body })

      if (url === '/api/v1/vault/assets/ast_hero_01') {
        return new Response(
          JSON.stringify({
            id: 'ast_hero_01',
            title: '瑞士网格排版参考图',
            blob: { media_kind: 'image', mime: 'image/png' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/agent/sessions' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'sess_quick',
            agent_id: 'weft-byok',
            agent_slug: 'weft-byok',
            title: 'Quick',
            status: 'completed',
            headless: false,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/agent/sessions/sess_quick:prompt' && method === 'POST') {
        return new Response(
          JSON.stringify({ status: 'completed', session: { id: 'sess_quick', status: 'completed' } }),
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
        <MemoryRouter initialEntries={['/build']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Clicking collapsed quick translate fires contextual request immediately
    fireEvent.click(screen.getByTestId('floating-quick-translate'))
    await waitFor(() => {
      const promptReq = requests.find((r) => r.url === '/api/v1/agent/sessions/sess_quick:prompt')
      expect(promptReq).toBeDefined()
      expect(String(promptReq?.body?.prompt)).toContain('中英双语')
    })

    // External trigger via sendAssetToAgent auto-expands, focuses input, prefills prompt & shows real title
    act(() => {
      useUIStore.getState().sendAssetToAgent('ast_hero_01', '提取配色与版式要点')
    })

    await waitFor(() => {
      expect(screen.getByTestId('floating-agent-expanded')).toBeInTheDocument()
      expect(screen.getByTestId('floating-context-pill')).toHaveTextContent('瑞士网格排版参考图')
      const inputEl = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement
      expect(inputEl.value).toBe('提取配色与版式要点')
      expect(document.activeElement).toBe(inputEl)
      // Build route displays Build/Monetize intent chips
      expect(screen.getByTestId('floating-intent-bilingual')).toHaveTextContent('补全双语')
      expect(screen.getByTestId('floating-intent-listing')).toHaveTextContent('起草上架文案')
    })
  })

  it('streams agent.chunk SSE tokens into AgentThreadView with hidden markdown meta strip & quiet copy button', async () => {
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
                content_markdown: '这是一条干净的回复内容，不应出现字数工具条。',
                provider_mode: 'live_llm',
                duration_ms: 88,
                created_at: '2026-12-08T00:00:01Z',
              },
            ],
          }),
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
      expect(screen.getByTestId('agent-thread-view')).toBeInTheDocument()
      expect(screen.getByTestId('thread-copy-msg_a1')).toBeInTheDocument()
    })
    // hideMeta suppresses the noisy word-count / source-copy toolbar inside chat bubbles
    expect(screen.queryByTestId('weft-md-meta-strip')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('thread-copy-msg_a1'))
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith('这是一条干净的回复内容，不应出现字数工具条。')
    })

    act(() => {
      handleSSEPayload(
        'agent.chunk',
        JSON.stringify({ session_id: 'sess_live', kind: 'text', delta: '正在整理 3 项资产…' }),
        qc,
      )
    })

    await waitFor(() => {
      expect(screen.getByTestId('agent-streaming-bubble')).toHaveTextContent('正在整理 3 项资产…')
      expect(screen.queryByTestId('weft-md-meta-strip')).not.toBeInTheDocument()
    })
  })

  it('renders PageFrame AiHubPage with AgentQuickTest, Live Event Feed & 5 MCP Client Config Cards', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.startsWith('/api/v1/acp/agents')) {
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
            discovered: [
              {
                slug: 'claude',
                name: 'Claude Code',
                command: 'claude',
                kind: 'headless_cli',
                version: '1.0.0',
                available: true,
                registered: false,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/agent/sessions' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'sess_qt_1',
            agent_id: 'ag_1',
            agent_slug: 'weft-byok',
            title: 'QuickTest',
            status: 'completed',
            headless: false,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/agent/sessions/sess_qt_1:prompt' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            status: 'completed',
            assistant_message: {
              id: 'm_qt_1',
              session_id: 'sess_qt_1',
              role: 'assistant',
              content_markdown: '内置模型连接正常，可随时处理资产。',
              provider_mode: 'live_llm',
              duration_ms: 42,
              created_at: '2026-12-08T00:00:01Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/engine/rules/rule_1:test' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            rule_id: 'rule_1',
            matched_count: 5,
            planned_action: 'auto_translate(en)',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/engine/rules')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'rule_1',
                slug: 'high-rated-translate-en',
                name: 'High-Rated Auto-Translate (EN)',
                description: 'Generate an English translation version when an asset reaches rating >= 4.',
                trigger_event: 'vault.asset',
                filter_query: 'rating:>=4',
                action_kind: 'auto_translate',
                action_config: { target_locale: 'en' },
                enabled: false,
                builtin: true,
                run_count: 0,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/mcp/status')) {
        return new Response(
          JSON.stringify({
            protocol_version: '2024-11-05',
            http_endpoint: '/api/v1/mcp',
            tool_count: 1,
            tools: [{ name: 'weft_find', description: 'Search local assets', read_only: true }],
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
        <AiHubPage />
      </QueryClientProvider>,
    )

    // Switch to Agent Manager tab -> zero raw snake_case enums & 3-second inline QuickTest works
    fireEvent.click(screen.getByTestId('ai-tab-agents'))
    await waitFor(() => {
      expect(screen.getByTestId('agent-manager-panel')).toBeInTheDocument()
      expect(screen.getByTestId('discovered-cli-claude')).toBeInTheDocument()
      expect(screen.getByTestId('agent-card-weft-byok')).toHaveTextContent('只读审阅')
    })
    expect(screen.getByTestId('agent-manager-panel').textContent).not.toContain('read_only')
    expect(screen.getByTestId('agent-manager-panel').textContent).not.toContain('headless_cli')

    fireEvent.click(screen.getByTestId('agent-quicktest-toggle-weft-byok'))
    expect(screen.getByTestId('agent-quicktest-box-weft-byok')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('agent-quicktest-run-weft-byok'))
    await waitFor(() => {
      expect(screen.getByTestId('agent-quicktest-result-weft-byok')).toHaveTextContent(
        '内置模型连接正常，可随时处理资产。',
      )
      expect(screen.getByTestId('agent-quicktest-latency-weft-byok')).toHaveTextContent('42ms')
    })

    // Switch to Automation Rules tab -> Dry-Run & Live Event Feed receive engine.run SSE
    fireEvent.click(screen.getByTestId('ai-tab-rules'))
    await waitFor(() => {
      expect(screen.getByTestId('automation-rules-panel')).toBeInTheDocument()
      expect(screen.getByTestId('live-event-feed-card')).toBeInTheDocument()
      expect(screen.getByTestId('rule-card-high-rated-translate-en')).toHaveTextContent('高分素材自动译为英文')
      expect(screen.getByTestId('rule-card-high-rated-translate-en')).toHaveTextContent('资产入库或更新')
    })
    act(() => {
      handleSSEPayload(
        'engine.run',
        JSON.stringify({ rule_name: '网页剪藏自动打标', summary: '命中 2 项', status: 'completed' }),
        qc,
      )
    })
    await waitFor(() => {
      expect(screen.getByTestId('live-event-feed-card')).toHaveTextContent('规则触发')
      expect(screen.getByTestId('live-event-feed-card')).toHaveTextContent('网页剪藏自动打标')
    })
    fireEvent.click(screen.getByTestId('rule-test-high-rated-translate-en'))
    await waitFor(() => {
      const dryRunEl = screen.getByTestId('rule-dryrun-result-high-rated-translate-en')
      expect(dryRunEl).toHaveTextContent('命中 5 项')
      expect(dryRunEl).toHaveTextContent('自动翻译 (en)')
      expect(dryRunEl.textContent).not.toContain('auto_translate')
    })

    // Switch to MCP tab -> 5 visual client cards + 1-click copy
    fireEvent.click(screen.getByTestId('ai-tab-mcp'))
    await waitFor(() => {
      expect(screen.getByTestId('mcp-client-cards')).toBeInTheDocument()
      for (const id of ['claude', 'cursor', 'windsurf', 'antigravity', 'codex']) {
        expect(screen.getByTestId(`mcp-client-card-${id}`)).toBeInTheDocument()
      }
    })
    fireEvent.click(screen.getByTestId('mcp-copy-codex'))
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith(expect.stringContaining('[mcp_servers.weft]'))
      expect(screen.getByTestId('mcp-copy-codex')).toHaveTextContent('已复制')
    })
  })
})
