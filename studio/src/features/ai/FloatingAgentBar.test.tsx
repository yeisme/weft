import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload } from '../../api/sse'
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

describe('FloatingAgentBar, Live SSE Thread & AI Hub Consoles', () => {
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

    // Collapsed slim pill expands on click
    fireEvent.click(screen.getByTestId('floating-agent-pill'))
    expect(screen.getByTestId('floating-agent-expanded')).toBeInTheDocument()
    expect(screen.getByTestId('floating-context-pill')).toHaveTextContent('stage:spark')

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

  it('streams agent.chunk SSE tokens into AgentThreadView without polling', async () => {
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
            messages: [],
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
    })
  })

  it('renders 5-tab AiHubPage with localized Agent Manager & Automation Rules Dry-Run', async () => {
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

    // Switch to Agent Manager tab -> zero raw snake_case enums visible
    fireEvent.click(screen.getByTestId('ai-tab-agents'))
    await waitFor(() => {
      expect(screen.getByTestId('agent-manager-panel')).toBeInTheDocument()
      expect(screen.getByTestId('discovered-cli-claude')).toBeInTheDocument()
      expect(screen.getByTestId('agent-card-weft-byok')).toHaveTextContent('只读审阅')
    })
    expect(screen.getByTestId('agent-manager-panel').textContent).not.toContain('read_only')
    expect(screen.getByTestId('agent-manager-panel').textContent).not.toContain('headless_cli')

    // Switch to Automation Rules tab & run Dry-Run test -> localized builtin rule & zero raw enum leaks
    fireEvent.click(screen.getByTestId('ai-tab-rules'))
    await waitFor(() => {
      expect(screen.getByTestId('automation-rules-panel')).toBeInTheDocument()
      expect(screen.getByTestId('rule-card-high-rated-translate-en')).toHaveTextContent('高分素材自动译为英文')
      expect(screen.getByTestId('rule-card-high-rated-translate-en')).toHaveTextContent('资产入库或更新')
    })
    fireEvent.click(screen.getByTestId('rule-test-high-rated-translate-en'))
    await waitFor(() => {
      const dryRunEl = screen.getByTestId('rule-dryrun-result-high-rated-translate-en')
      expect(dryRunEl).toHaveTextContent('命中 5 项')
      expect(dryRunEl).toHaveTextContent('自动翻译 (en)')
      expect(dryRunEl.textContent).not.toContain('auto_translate')
    })
  })
})
