import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentSidebar } from './AgentSidebar'
import { FloatingAgentOrb } from './FloatingAgentOrb'

const AGENTS_FIXTURE = [
  {
    id: 'drama-director',
    slug: 'drama-director',
    name: '做剧导演 Agent',
    description: '读取剧集五阶段与设定集，辅助改写分场',
    icon: 'clapperboard',
    accent_color: 'amber',
    system_prompt: 'Director prompt',
    allowed_tools: ['weft_drama_get', 'weft_template_search'],
    builtin: true,
    enabled: true,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
]

const PROVIDERS_FIXTURE = [
  {
    id: 'prov_ollama',
    name: 'Local Ollama',
    kind: 'openai_compatible',
    base_url: 'http://127.0.0.1:11434/v1',
    default_model: 'qwen2.5:14b',
    has_api_key: false,
    is_default: true,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
]

const RUN_FIXTURE = {
  id: 'run_01',
  agent_id: 'drama-director',
  context_kind: 'drama',
  context_ref: 'prj_1:itm_1',
  prompt: '优化雨夜分镜光影',
  mode: 'offline_fallback',
  status: 'completed',
  response_markdown: '## 导演建议\n加强雨夜钠灯反光与 {{camera_lens}} 景深。',
  tool_calls: [
    {
      tool: 'weft_drama_get',
      args_summary: 'project_id=prj_1',
      status: 'ok',
      duration_ms: 14,
      result_preview: 'Found 5 drama cards',
    },
  ],
  proposals: [
    {
      id: 'prop_1',
      kind: 'drama_item_patch',
      title: '优化分镜运镜提示词',
      summary: '增强雨夜钠灯反光',
      target_ref: 'drama:prj_1/item:itm_1',
      before_text: 'Rainy street shot.',
      after_text: 'Rain-slicked sodium harbor street, 35mm anamorphic slow push-in.',
      applied: false,
    },
  ],
  applied_count: 0,
  duration_ms: 42,
  created_at: '2026-12-07T00:00:00Z',
  completed_at: '2026-12-07T00:00:00Z',
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({
    agentMode: 'closed',
    agentActiveTab: 'chat',
    activeAgentId: 'drama-director',
    agentPromptDraft: '',
    authLocked: false,
    daemonReadonly: false,
  })
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('FloatingAgentOrb & Resizable Docked AgentSidebar', () => {
  it('opens mini-window from orb, docks into 3-tab right sidebar, applies proposal, creates agent & tests provider with zero native select', async () => {
    let applied = false
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/agents' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ items: AGENTS_FIXTURE }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/agents' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            ...AGENTS_FIXTURE[0],
            id: 'custom-shot-coach',
            slug: 'custom-shot-coach',
            name: '分镜教练',
            builtin: false,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/agent/providers' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ items: PROVIDERS_FIXTURE }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/agent/providers/prov_ollama:test' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ ok: true, latency_ms: 19, message: 'Connected to Ollama' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/agent/runs') && (!init?.method || init.method === 'GET')) {
        const runItem = applied
          ? {
              ...RUN_FIXTURE,
              applied_count: 1,
              proposals: [{ ...RUN_FIXTURE.proposals[0], applied: true }],
            }
          : RUN_FIXTURE
        return new Response(JSON.stringify({ items: [runItem] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/agent/runs/run_01:apply-proposal' && init?.method === 'POST') {
        applied = true
        return new Response(
          JSON.stringify({
            run: {
              ...RUN_FIXTURE,
              applied_count: 1,
              proposals: [{ ...RUN_FIXTURE.proposals[0], applied: true }],
            },
            applied_proposal_id: 'prop_1',
            message: 'Applied to drama item',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const qc = createStudioQueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/drama?project=prj_1&stage=shot&item=itm_1']}>
          <FloatingAgentOrb activeRepoId="official" />
          <AgentSidebar activeRepoId="official" />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Open mini-window from bottom-right orb
    fireEvent.click(screen.getByTestId('floating-agent-orb-btn'))
    expect(screen.getByTestId('floating-agent-mini-window')).toBeInTheDocument()
    expect(screen.getByTestId('agent-live-context-chip')).toHaveTextContent('做剧工坊')

    // Dock to right sidebar
    fireEvent.click(screen.getByTestId('agent-dock-sidebar-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('agent-sidebar-rail')).toBeInTheDocument()
      expect(screen.getByTestId('agent-run-card-run_01')).toBeInTheDocument()
    })

    // Expand tool trace and apply patch proposal
    fireEvent.click(screen.getByTestId('agent-trace-toggle-run_01'))
    expect(screen.getByTestId('agent-run-card-run_01')).toHaveTextContent('weft_drama_get')

    fireEvent.click(screen.getByTestId('apply-proposal-btn-prop_1'))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/agent/runs/run_01:apply-proposal',
        expect.objectContaining({ method: 'POST' }),
      )
    })

    // Switch to Agent Team tab & create custom agent
    fireEvent.click(screen.getByTestId('agent-sidebar-rail-tab-team'))
    expect(screen.getByTestId('agent-team-tab')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('agent-create-btn'))
    fireEvent.change(screen.getByTestId('agent-name-input'), { target: { value: '分镜教练' } })
    fireEvent.click(screen.getByTestId('agent-save-btn'))
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/agents',
        expect.objectContaining({ method: 'POST' }),
      )
    })

    // Switch to Providers tab & test provider connectivity
    fireEvent.click(screen.getByTestId('agent-sidebar-rail-tab-providers'))
    expect(screen.getByTestId('agent-providers-tab')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('provider-test-btn-prov_ollama'))
    await waitFor(() => {
      expect(screen.getByTestId('provider-test-result-prov_ollama')).toHaveTextContent(
        'Connected to Ollama',
      )
    })

    // ZERO native <select> elements anywhere in the Agent workspace
    expect(container.querySelectorAll('select').length).toBe(0)
  })
})
