import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useDecisionStore } from '../../state/decisionStore'
import { useUIStore } from '../../state/ui'
import { ASSET_ID_MIME } from '../vault/dragPayload'
import { AssetInspector } from '../vault/AssetInspector'
import { QuickCaptureModal } from '../vault/QuickCaptureModal'
import { removeEntityToken, type AttachedEntity } from './agentEntities'
import { AGENT_MENTION_QUERY_KEY } from './agentMentionData'
import { AgentManagerPanel } from './AgentManagerPanel'
import { AgentSessionBar } from './AgentSessionBar'
import { AgentThreadView } from './AgentThreadView'
import {
  analyzeCaptureInput,
  buildDecisionAgentInstruction,
  DECISION_MODEL_STORAGE_KEY,
} from './decisionModels'
import { FloatingAgentBar } from './FloatingAgentBar'

const SAMPLE_ASSET_ENTITY: AttachedEntity = {
  kind: 'asset',
  id: 'ast_01',
  title: '瑞士海报参考',
  subtitle: '12 栏网格比例与字距系统',
  mediaKind: 'image',
  thumbUrl: '/thumb/ast_01.png',
}

function makeAsset(overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id: 'ast_dec_1',
    blob_sha256: 'abc123def456',
    title: 'Design System Grid Spec',
    summary: 'Reusable 12-column grid layout pattern for creator dashboards.',
    note: 'Target: reduce layout latency by 40% across projects.',
    stage: 'spark',
    rating: 4,
    source_type: 'web',
    source_url: 'https://linear.app/method',
    rights: 'user-private',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'user', value: 'grid' }],
    revision: 1,
    etag: '"v1"',
    created_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-10T10:00:00Z',
    ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
  useDecisionStore.getState().clearAll()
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
    captureModalOpen: false,
    captureModalTab: 'local',
    daemonReadonly: false,
    toasts: [],
  })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.restoreAllMocks()
})

describe('1. @ Entity Chip Sync Delete, Tighter Docking, Hover Preview & Jump-to-Flash', () => {
  it('removeEntityToken strips inline @Title and legacy [[weft:...]] cleanly without corrupting newlines or sibling mentions', () => {
    expect(removeEntityToken('分析 @瑞士海报参考 的构图', SAMPLE_ASSET_ENTITY)).toBe('分析 的构图')
    expect(removeEntityToken('@瑞士海报参考 ', SAMPLE_ASSET_ENTITY)).toBe('')
    expect(removeEntityToken('第一行 @瑞士海报参考\n第二行继续', SAMPLE_ASSET_ENTITY)).toBe(
      '第一行\n第二行继续',
    )
    expect(
      removeEntityToken('对比 [[weft:asset/ast_01|瑞士海报参考]] 与基准', SAMPLE_ASSET_ENTITY),
    ).toBe('对比 与基准')
    expect(
      removeEntityToken('检查 @A 与 @AB 差异', { kind: 'asset', id: 'a', title: 'A' }),
    ).toBe('检查 与 @AB 差异')
  })

  it('never duplicates entities across drag-drop, top chip click, and inline @ mentions, and restores atomically on Undo', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    for (const surface of ['floating', 'drawer'] as const) {
      cleanup()
      const qc = createStudioQueryClient()
      qc.setQueryData(AGENT_MENTION_QUERY_KEY, [SAMPLE_ASSET_ENTITY])
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/library']}>
            {surface === 'floating' ? (
              <FloatingAgentBar />
            ) : (
              <AgentThreadView selectedAssetId={null} />
            )}
          </MemoryRouter>
        </QueryClientProvider>,
      )

      const input = screen.getByTestId(
        surface === 'floating' ? 'floating-agent-input' : 'drawer-thread-input',
      ) as HTMLTextAreaElement

      // 1. Typing inline '@' renders ONLY inline (no duplicate floating chip above)
      fireEvent.change(input, { target: { value: '请对比 @' } })
      fireEvent.click(await screen.findByTestId('agent-mention-option-asset-ast_01'))
      expect(input).toHaveValue('请对比 @瑞士海报参考 ')
      expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent('@瑞士海报参考')
      expect(screen.queryByTestId('entity-pill-asset-ast_01')).toBeNull()

      // 2. Legacy/attached entity (without inline @Title text) renders ONCE in FloatingEntityIsland
      fireEvent.change(input, { target: { value: '请对比 ' } })
      const island = screen.getByTestId(`${surface}-entity-island`)
      expect(island.className).toContain('bottom-[calc(100%+4px)]')
      expect(island.className).not.toContain('-top-9')

      const pill = screen.getByTestId('entity-pill-asset-ast_01')
      expect(pill.className).not.toMatch(/weft-pill-anim-/)

      // Click × removes the chip cleanly, and Atomic Undo (⌘Z) restores it
      fireEvent.click(screen.getByRole('button', { name: '移除 瑞士海报参考' }))
      expect(screen.queryByTestId('entity-pill-asset-ast_01')).toBeNull()
      fireEvent.keyDown(input, { key: 'z', metaKey: true })
      expect(screen.getByTestId('entity-pill-asset-ast_01')).toBeInTheDocument()
    }
  })

  it('shows hover preview card after intent delay, jumps + flashes tile on chip click, and never spawns a duplicate FloatingContextChip', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const qc = createStudioQueryClient()
    qc.setQueryData(AGENT_MENTION_QUERY_KEY, [SAMPLE_ASSET_ENTITY])
    qc.setQueryData(
      queryKeys.vaultAsset('ast_01'),
      makeAsset({ id: 'ast_01', title: '瑞士海报参考', summary: '12 栏网格比例与字距系统' }),
    )
    const scrollSpy = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <div data-testid="asset-tile-ast_01" />
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const tile = screen.getByTestId('asset-tile-ast_01')
    tile.scrollIntoView = scrollSpy

    // Drag-drop an asset onto FloatingAgentBar -> renders EXACTLY 1 chip in FloatingEntityIsland, empty input, 0 FloatingContextChip
    const bar = screen.getByTestId('floating-agent-bar')
    const input = screen.getByTestId('floating-agent-input')
    const dt = {
      types: [ASSET_ID_MIME],
      files: [],
      getData: (mime: string) => (mime === ASSET_ID_MIME ? 'ast_01' : ''),
    }
    await act(async () => {
      fireEvent.drop(bar, { dataTransfer: dt })
      await Promise.resolve()
    })
    expect(input).toHaveValue('')
    expect(screen.getAllByText('瑞士海报参考')).toHaveLength(1)
    expect(screen.queryByTestId('floating-context-pill')).toBeNull()

    const chipBody = screen.getByText('瑞士海报参考').closest('button')!
    fireEvent.mouseEnter(chipBody)
    // Not shown immediately before intent delay
    expect(screen.queryByTestId('entity-chip-preview')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(240)
    })
    const preview = screen.getByTestId('entity-chip-preview')
    expect(preview).toHaveTextContent('瑞士海报参考')
    expect(preview).toHaveTextContent('12 栏网格比例与字距系统')
    expect(preview).toHaveTextContent('点击定位闪烁')

    // Leaving cancels / hides preview
    fireEvent.mouseLeave(chipBody)
    expect(screen.queryByTestId('entity-chip-preview')).toBeNull()

    // Clicking chip body selects asset, scrolls tile into view, flashes tile, and does NOT render a duplicate FloatingContextChip!
    fireEvent.click(chipBody)
    expect(useUIStore.getState().selectedAssetId).toBe('ast_01')
    expect(scrollSpy).toHaveBeenCalledTimes(1)
    expect(tile.classList.contains('weft-jump-flash')).toBe(true)
    expect(screen.queryByTestId('floating-context-pill')).toBeNull()
    expect(screen.getAllByText('瑞士海报参考')).toHaveLength(1)

    act(() => {
      vi.advanceTimersByTime(1350)
    })
    expect(tile.classList.contains('weft-jump-flash')).toBe(false)
  })
})

describe('2. Right Drawer Multi-Line Wrapped Composer Clipping Fix', () => {
  it('keeps drawer-composer-card one fixed rounded-2xl shape whether the text is short, wraps without newlines or exceeds a single line', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <AgentThreadView selectedAssetId={null} />
      </QueryClientProvider>,
    )

    const card = screen.getByTestId('drawer-composer-card')
    const input = screen.getByTestId('drawer-thread-input') as HTMLTextAreaElement

    // The card never morphs between a pill and a box: 4+ wrapped lines can never clip against a pill radius.
    expect(card.className).toContain('rounded-2xl')
    expect(card.className).not.toContain('rounded-full')

    fireEvent.change(input, { target: { value: '帮我总结' } })
    expect(card.className).toContain('rounded-2xl')
    expect(card.className).not.toContain('rounded-full')

    // Long wrapped text (> 34 chars, no '\n') keeps the same shape
    fireEvent.change(input, {
      target: {
        value: '这是一段非常长的连续中文输入，没有任何手动换行符，但会在窄侧边栏里自动折行成四五行的内容测试。',
      },
    })
    expect(card.className).toContain('rounded-2xl')
    expect(card.className).not.toContain('rounded-full')

    // So does a measured scrollHeight taller than one line on shorter text
    Object.defineProperty(input, 'scrollHeight', { configurable: true, value: 72 })
    fireEvent.change(input, { target: { value: '短文本但超高度' } })
    expect(card.className).toContain('rounded-2xl')
    expect(card.className).not.toContain('rounded-full')
  })
})

describe('3. Unified Quick Capture Omnibox + Smart Auto-Classify + Decision Models (JEV / Google / ICE)', () => {
  it('auto-detects URL vs code vs note in analyzeCaptureInput and scores across JEV, Google, and ICE', () => {
    const urlRes = analyzeCaptureInput(
      'https://linear.app/method\nCore product principles for creator velocity',
      0,
      false,
      'jev',
      'zh-CN',
    )
    expect(urlRes.detectedKind).toBe('url')
    expect(urlRes.extractedUrl).toBe('https://linear.app/method')
    expect(urlRes.evaluation.modelId).toBe('jev')
    expect(urlRes.evaluation.totalScore).toBeGreaterThanOrEqual(40)
    expect(urlRes.evaluation.criteria).toHaveLength(3)

    const codeRes = analyzeCaptureInput(
      'export function scoreItem(impact: number, ease: number) {\n  return impact * 0.6 + ease * 0.4;\n}',
      0,
      false,
      'google',
      'zh-CN',
    )
    expect(codeRes.detectedKind).toBe('code')
    expect(codeRes.detectedLanguage).toBe('typescript')
    expect(codeRes.evaluation.criteria).toHaveLength(4)
    expect(codeRes.evaluation.priorityBadge).toContain('Type-')

    const noteRes = analyzeCaptureInput(
      '我们要构建一套可复用的设计规范与评估工作流，目标减少 50% 整理耗时。',
      0,
      false,
      'ice',
      'zh-CN',
    )
    expect(noteRes.detectedKind).toBe('thought')
    expect(noteRes.evaluation.criteria).toHaveLength(3)
    expect(noteRes.evaluation.priorityBadge).toMatch(/^P[012]/)
  })

  it('keeps QuickCapture collapsed to a quiet triage pill with attachEval=false by default, then expands interactive sliders/radar on click', async () => {
    const capturedBodies: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/capture/url' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        capturedBodies.push({ url, body })
        return new Response(
          JSON.stringify({ asset: makeAsset({ id: 'ast_cap_1', title: 'Linear Method' }), deduplicated: false, fetched: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    useUIStore.setState({ captureModalOpen: true, captureModalTab: 'local' })
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <QuickCaptureModal />
      </QueryClientProvider>,
    )

    const omnibox = screen.getByTestId('capture-omnibox')
    fireEvent.change(omnibox, {
      target: {
        value: 'https://linear.app/method\n优化产品工作流与设计系统规范，提升 40% 交付效率',
      },
    })

    expect(screen.getByTestId('capture-detected-badge')).toHaveTextContent('链接剪藏')
    // Collapsed by default: quiet single-line triage pill is visible, full panel is NOT mounted
    expect(screen.getByTestId('capture-decision-pill')).toBeInTheDocument()
    expect(screen.queryByTestId('capture-decision-panel')).toBeNull()

    // Submit immediately without expanding -> attachEval defaults to false (zero unsolicited scorecard spam!)
    fireEvent.click(screen.getByRole('button', { name: '存入收集箱' }))
    await waitFor(() => expect(capturedBodies).toHaveLength(1))
    await waitFor(() => expect(useUIStore.getState().captureModalOpen).toBe(false))
    expect(capturedBodies[0].body.url).toBe('https://linear.app/method')
    expect(String(capturedBodies[0].body.note ?? '')).not.toContain('### JEV')

    // Re-open, expand interactive decision panel, switch models, adjust slider, and submit with scorecard attached
    act(() => {
      useUIStore.setState({ captureModalOpen: true, captureModalTab: 'local' })
    })
    fireEvent.change(screen.getByTestId('capture-omnibox'), {
      target: { value: 'https://linear.app/method\n核心设计系统评估' },
    })
    fireEvent.click(screen.getByTestId('capture-decision-expand'))
    expect(screen.getByTestId('capture-decision-panel')).toHaveAttribute('data-model', 'jev')

    fireEvent.click(screen.getByTestId('capture-decision-model-google'))
    expect(screen.getByTestId('capture-decision-panel')).toHaveAttribute('data-model', 'google')
    expect(localStorage.getItem(DECISION_MODEL_STORAGE_KEY)).toBe('google')

    fireEvent.click(screen.getByTestId('capture-decision-model-ice'))
    expect(screen.getByTestId('capture-decision-panel')).toHaveAttribute('data-model', 'ice')

    // Adjusting a slider auto-enables attaching the scorecard and recomputes live score
    fireEvent.change(screen.getByTestId('capture-decision-slider-impact'), { target: { value: '95' } })
    fireEvent.click(screen.getByTestId('capture-decision-view-radar'))
    expect(screen.getByTestId('capture-decision-radar-radar-svg')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('capture-decision-view-sliders'))

    fireEvent.click(screen.getByTestId('capture-decision-apply-suggestions'))
    expect(screen.getByTestId('capture-selected-stage')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '存入收集箱' }))
    await waitFor(() => expect(capturedBodies).toHaveLength(2))
    expect(String(capturedBodies[1].body.note)).toContain('ICE')
    expect(useDecisionStore.getState().getOverride('ast_cap_1', 'ice')?.scores.impact).toBe(95)
  })
})

describe('4. Right Sidebar Decision Model Lens, Synthetic BYOK Toggle & AssetInspector 409 ETag Retry', () => {
  it('toggles synthetic weft-byok trust mode locally without 404 API call and injects active Decision Lens into Agent prompt', async () => {
    const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      requests.push({ url, method, body })

      if (url === '/api/v1/agent/sessions' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'sess_dec',
            agent_id: 'weft-byok',
            agent_slug: 'weft-byok',
            title: 'Decision',
            status: 'completed',
            headless: false,
            created_at: '2026-12-10T00:00:00Z',
            updated_at: '2026-12-10T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/acp/sessions/sess_dec:prompt' && method === 'POST') {
        return new Response(
          JSON.stringify({ status: 'completed', session: { id: 'sess_dec', status: 'completed' } }),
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
        <AgentThreadView selectedAssetId={null} />
      </QueryClientProvider>,
    )

    // 1. Toggle synthetic weft-byok trust mode -> succeeds locally, zero PATCH 404, zero error toast
    const trustBtn = screen.getByTestId('agent-trust-mode-toggle')
    expect(trustBtn).toHaveTextContent('协作')
    fireEvent.click(trustBtn)
    expect(trustBtn).toHaveTextContent('审阅')
    expect(requests.some((r) => r.url.includes('/api/v1/acp/agents/weft-byok'))).toBe(false)
    expect(useUIStore.getState().toasts.some((item) => item.tone === 'error')).toBe(false)
    expect(useUIStore.getState().toasts.some((item) => item.tone === 'success')).toBe(true)

    // 2. Select JEV decision lens in AgentSessionBar -> augments dispatched prompt cleanly
    fireEvent.click(screen.getByTestId('agent-lens-jev'))
    expect(localStorage.getItem(DECISION_MODEL_STORAGE_KEY)).toBe('jev')

    const input = screen.getByTestId('drawer-thread-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '请评估这个新交互方向' } })
    expect(input.value).toBe('请评估这个新交互方向')
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => {
      const promptReq = requests.find((r) => r.url === '/api/v1/acp/sessions/sess_dec:prompt')
      expect(promptReq).toBeDefined()
      expect(String(promptReq?.body?.prompt)).toContain('请评估这个新交互方向')
      expect(String(promptReq?.body?.prompt)).toContain(
        buildDecisionAgentInstruction('jev', 'zh-CN'),
      )
    })
  })

  it('AssetInspector retries stale ETag 409 automatically once with fresh ETag and supports Decision Evaluation card actions', async () => {
    const assetV1 = makeAsset({ etag: '"v1"', stage: 'spark' })
    const assetV2 = makeAsset({ etag: '"v2"', stage: 'spark' })
    const assetPatched = makeAsset({ etag: '"v3"', stage: 'building' })
    let patchCalls = 0
    const seenIfMatches: Array<string | null> = []
    let lastPatchBody: Record<string, unknown> | undefined
    const actionRequests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      actionRequests.push({ url, method, body })
      if (url === `/api/v1/vault/assets/${assetV1.id}` && method === 'GET') {
        return new Response(JSON.stringify(patchCalls === 0 ? assetV1 : assetV2), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: patchCalls === 0 ? '"v1"' : '"v2"' },
        })
      }
      if (url === `/api/v1/vault/assets/${assetV1.id}` && method === 'PATCH') {
        patchCalls += 1
        lastPatchBody = body
        const headers = new Headers(init?.headers)
        seenIfMatches.push(headers.get('If-Match'))
        if (patchCalls === 1) {
          return new Response(
            JSON.stringify({
              error: { code: 'REVISION_CONFLICT', message: 'ETag mismatch', details: { current: '"v2"' } },
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify(assetPatched), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"v3"' },
        })
      }
      if (url.includes('/api/v1/canvas/boards/default') && method === 'GET') {
        return new Response(JSON.stringify({ board: { id: 'default' }, nodes: [], edges: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/canvas/nodes' && method === 'POST') {
        return new Response(JSON.stringify({ id: 'node_dec_1', board_id: 'default', kind: 'note', x: 64, y: 64, w: 280, h: 204 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/tasks' && method === 'POST') {
        return new Response(JSON.stringify({ id: 'task_dec_1', title: '推进 · Design System Grid Spec', status: 'todo', priority: 'p0' }), {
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
        <AssetInspector assetId={assetV1.id} initialAsset={assetV1} />
      </QueryClientProvider>,
    )

    // Expand interactive Decision Instrument, tune slider + rationale, execute decision -> triggers 409 retry with rating + note!
    fireEvent.click(screen.getByTestId('inspector-decision-toggle'))
    expect(screen.getByTestId('inspector-decision-panel')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('inspector-decision-slider-value'), { target: { value: '95' } })
    fireEvent.change(screen.getByTestId('inspector-decision-rationale'), { target: { value: '跨项目复用率极高' } })
    fireEvent.click(screen.getByTestId('inspector-decision-apply-suggestions'))

    await waitFor(() => {
      expect(patchCalls).toBe(2)
      expect(seenIfMatches).toEqual(['"v1"', '"v2"'])
    })
    expect(typeof lastPatchBody?.rating).toBe('number')
    expect(String(lastPatchBody?.note)).toContain('跨项目复用率极高')
    expect(useUIStore.getState().toasts.some((item) => item.tone === 'error')).toBe(false)

    // Save to Canvas & Convert to Task actions work directly from Inspector
    fireEvent.click(screen.getByTestId('inspector-decision-save-canvas'))
    await waitFor(() => expect(actionRequests.some((r) => r.url === '/api/v1/canvas/nodes' && r.method === 'POST')).toBe(true))
    fireEvent.click(screen.getByTestId('inspector-decision-create-task'))
    await waitFor(() => expect(actionRequests.some((r) => r.url === '/api/v1/tasks' && r.method === 'POST')).toBe(true))

    // Clicking "质询盲区" (Devil's Advocate) opens Agent drawer with prefilled @asset + synced Google model + challenge prompt
    fireEvent.click(screen.getByTestId('inspector-decision-model-google'))
    fireEvent.click(screen.getByTestId('inspector-decision-send-agent'))
    expect(useUIStore.getState().inspectorTab).toBe('ai')
    expect(useUIStore.getState().agentContextPrompt).toContain(`weft://asset/${assetV1.id}`)
    expect(useUIStore.getState().agentContextPrompt).toContain('盲区质询')
    expect(localStorage.getItem(DECISION_MODEL_STORAGE_KEY)).toBe('google')
  })
})

const agent = (over: Partial<AcpAgentDTO>): AcpAgentDTO => ({
  id: 'agt_weft_byok',
  slug: 'weft-byok',
  name: 'Weft',
  kind: 'byok',
  command: '',
  sandbox_mode: 'read_only',
  permission_support: 'enforced',
  max_concurrency: 2,
  timeout_sec: 120,
  enabled: true,
  builtin: true,
  status: 'idle',
  ...over,
})

describe('5. Permission labels say what the setting does', () => {
  function renderSessionBar(first: AcpAgentDTO, daemonReadonly = false) {
    const patches: Array<{ url: string; body: unknown }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.method === 'PATCH') patches.push({ url: String(input), body: JSON.parse(String(init.body)) })
      return Response.json({ items: [] })
    })
    const qc = createStudioQueryClient()
    const bar = (current: AcpAgentDTO) => (
      <QueryClientProvider client={qc}>
        <AgentSessionBar
          enabledAgents={[current]}
          currentAgent={current}
          activeSessionId={null}
          isRunning={false}
          daemonReadonly={daemonReadonly}
          onSelectSession={vi.fn()}
          onNewSession={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>
    )
    const view = render(bar(first))
    const toggle = screen.getByTestId('agent-trust-mode-toggle')
    return { toggle, patches, show: (next: AcpAgentDTO) => view.rerender(bar(next)) }
  }

  it('reads 只读, 审阅 or 协作 and never clicks into read-only', async () => {
    const { toggle, patches, show } = renderSessionBar(agent({ sandbox_mode: 'read_only' }))
    const steps = [
      { mode: 'read_only', label: '只读', next: 'confirm_all' },
      { mode: 'confirm_all', label: '审阅', next: 'workspace_write' },
      { mode: 'workspace_write', label: '协作', next: 'confirm_all' },
    ] as const
    for (const [index, step] of steps.entries()) {
      show(agent({ sandbox_mode: step.mode }))
      expect(toggle).toHaveTextContent(step.label)
      expect(toggle).toHaveAccessibleName(`权限：${step.label}`)
      await waitFor(() => expect(toggle).toBeEnabled())
      fireEvent.click(toggle)
      await waitFor(() => expect(patches).toHaveLength(index + 1))
      expect(patches[index]).toEqual({ url: '/api/v1/acp/agents/agt_weft_byok', body: { sandbox_mode: step.next } })
    }
  })

  it('tells the truth about review mode for tools outside Weft', () => {
    const cli = { id: 'agt_cli', slug: 'claude', kind: 'headless_cli', command: 'claude', builtin: false } as const
    const { toggle, show } = renderSessionBar(agent({ ...cli, sandbox_mode: 'confirm_all' }))
    expect(toggle.title).toContain('Agent 只读运行，给出修改建议')
    expect(toggle.title).not.toContain('审批卡片')

    show(agent({ ...cli, sandbox_mode: 'confirm_all', permission_support: 'unsupported' }))
    expect(toggle.title).toBe('Weft 控制不了这个命令行工具，它可能直接改动文件')

    show(agent({ ...cli, kind: 'acp_remote', sandbox_mode: 'workspace_write', permission_support: 'remote_policy' }))
    expect(toggle.title).toBe('由远程节点的策略决定')
  })

  it.each([
    {
      support: 'unsupported', icon: '.lucide-triangle-alert',
      zh: ['不受控', 'Weft 控制不了这个命令行工具，它可能直接改动文件'],
      en: ['Uncontrolled', 'Weft cannot control this command-line tool; it may change files directly'],
    },
    {
      support: 'remote_policy', icon: '.lucide-globe',
      zh: ['远程策略', '由远程节点的策略决定'],
      en: ['Remote policy', 'Decided by the remote node’s policy'],
    },
  ] as const)('does not repeat a setting that has no effect ($support)', async ({ support, icon, zh, en }) => {
    const external = (sandbox_mode: AcpAgentDTO['sandbox_mode']) =>
      agent({ id: 'agt_x', slug: 'x', kind: 'headless_cli', command: 'x', builtin: false, permission_support: support, sandbox_mode })
    // A read-only daemon still answers: the press changes nothing.
    const { toggle, patches, show } = renderSessionBar(external('read_only'), true)

    for (const [locale, [label, note], name] of [
      ['zh-CN', zh, `权限：${zh[0]}。${zh[1]}`],
      ['en', en, `Permissions: ${en[0]}. ${en[1]}`],
    ] as const) {
      act(() => setStudioLocale(locale))
      for (const mode of ['read_only', 'confirm_all', 'workspace_write'] as const) {
        show(external(mode))
        expect(toggle.textContent).toBe(label)
        expect(toggle).toHaveAccessibleName(name)
      }
      expect(toggle.querySelector(icon)).not.toBeNull()
      expect(toggle.className).not.toContain('var(--danger)')
      expect(toggle).toBeEnabled()

      useUIStore.setState({ toasts: [] })
      await act(async () => { fireEvent.click(toggle) })
      expect(useUIStore.getState().toasts).toMatchObject([{ tone: 'info', title: label, description: note }])
    }
    expect(patches).toEqual([])
  })

  it.each(['on_request', undefined] as const)('keeps switching when support is %s', async (permission_support) => {
    const peer = (sandbox_mode: AcpAgentDTO['sandbox_mode']) =>
      agent({ id: 'agt_p', slug: 'p', kind: 'acp_stdio', command: 'p', builtin: false, permission_support, sandbox_mode })
    const { toggle, patches, show } = renderSessionBar(peer('confirm_all'))
    expect(toggle).toHaveTextContent('审阅')
    fireEvent.click(toggle)
    await waitFor(() => expect(patches).toEqual([{ url: '/api/v1/acp/agents/agt_p', body: { sandbox_mode: 'workspace_write' } }]))

    show(peer('workspace_write'))
    expect(toggle).toHaveTextContent('协作')
    await waitFor(() => expect(toggle).toBeEnabled())
    fireEvent.click(toggle)
    await waitFor(() => expect(patches.at(-1)?.body).toEqual({ sandbox_mode: 'confirm_all' }))
  })

  it('notes in agent settings when Weft cannot enforce the setting itself', async () => {
    const agents = [
      agent({}),
      agent({ id: 'a_acp', slug: 'peer', kind: 'acp_stdio', command: 'peer', builtin: false, permission_support: 'on_request' }),
      agent({ id: 'a_cli', slug: 'tool', kind: 'headless_cli', command: 'tool', builtin: false, permission_support: 'unsupported' }),
      agent({ id: 'a_far', slug: 'node', kind: 'acp_remote', builtin: false, permission_support: 'remote_policy' }),
    ]
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      Response.json(String(input) === '/api/v1/acp/agents' ? { items: agents } : { items: [], engines: [] }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AgentManagerPanel />
      </QueryClientProvider>,
    )
    const card = await screen.findByTestId('agent-card-tool')
    expect(card).toHaveTextContent('Weft 控制不了这个命令行工具，它可能直接改动文件')
    expect(screen.getByTestId('agent-card-peer')).toHaveTextContent('改动前由 Agent 询问，Weft 按此设置答复')
    expect(screen.getByTestId('agent-card-node')).toHaveTextContent('由远程节点的策略决定')
    expect(screen.queryByTestId('agent-permission-note-weft-byok')).toBeNull()

    fireEvent.click(within(card).getByRole('button', { name: '编辑' }))
    const form = screen.getByRole('dialog')
    expect(form).toHaveTextContent('Weft 控制不了这个命令行工具，它可能直接改动文件')
    expect(form).toHaveTextContent('留空时使用 Weft 为它单独准备的文件夹')
    // The permission choice has a row to itself, so its longest option is not cut off.
    expect(within(form).getByRole('combobox', { name: '权限' }).closest('.grid-cols-2')).toBeNull()
    // The daemon judged the saved command; a different one is unknown until it is saved.
    fireEvent.change(within(form).getByPlaceholderText('claude'), { target: { value: 'claude' } })
    expect(form).not.toHaveTextContent('Weft 控制不了这个命令行工具')

    act(() => setStudioLocale('en'))
    expect(card).toHaveTextContent('Weft cannot control this command-line tool; it may change files directly')
    expect(form).toHaveTextContent('Leave empty to use a folder Weft keeps for this agent')
  })

  it('sums up each agent with the word the session bar uses', async () => {
    const rows = [
      { slug: 'ro', sandbox_mode: 'read_only', permission_support: 'enforced', zh: '只读', en: 'Read-only' },
      { slug: 'review', sandbox_mode: 'confirm_all', permission_support: 'on_request', zh: '审阅', en: 'Review' },
      { slug: 'collab', sandbox_mode: 'workspace_write', permission_support: undefined, zh: '协作', en: 'Collab' },
      { slug: 'loose', sandbox_mode: 'read_only', permission_support: 'unsupported', zh: '不受控', en: 'Uncontrolled' },
      { slug: 'far', sandbox_mode: 'read_only', permission_support: 'remote_policy', zh: '远程策略', en: 'Remote policy' },
    ] as const
    const agents = rows.map(({ slug, sandbox_mode, permission_support }) =>
      agent({ id: `a_${slug}`, slug, kind: 'headless_cli', command: slug, builtin: false, sandbox_mode, permission_support }),
    )
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      Response.json(String(input) === '/api/v1/acp/agents' ? { items: agents } : { items: [], engines: [] }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AgentManagerPanel />
      </QueryClientProvider>,
    )
    await screen.findByTestId('agent-card-ro')
    const summary = (slug: string) => screen.getByTestId(`agent-summary-${slug}`).textContent
    for (const { slug, zh } of rows) expect(summary(slug)).toBe(`权限：${zh} · 并发上限 2 · 超时 120s · ${slug}`)
    act(() => setStudioLocale('en'))
    for (const { slug, en } of rows) expect(summary(slug)).toBe(`Permissions: ${en} · Max concurrency 2 · Timeout 120s · ${slug}`)
  })

  it('promises a folder of its own only to agents Weft runs on this machine', async () => {
    const agents = [agent({}), agent({ id: 'a_far', slug: 'node', kind: 'acp_remote', builtin: false, permission_support: 'remote_policy' })]
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      Response.json(String(input) === '/api/v1/acp/agents' ? { items: agents } : { items: [], engines: [] }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AgentManagerPanel />
      </QueryClientProvider>,
    )
    for (const slug of ['weft-byok', 'node']) {
      fireEvent.click(within(await screen.findByTestId(`agent-card-${slug}`)).getByRole('button', { name: '编辑' }))
      const form = screen.getByRole('dialog')
      expect(form, slug).not.toHaveTextContent('留空时使用 Weft 为它单独准备的文件夹')
      fireEvent.click(within(form).getByRole('button', { name: '取消' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
  })
})
