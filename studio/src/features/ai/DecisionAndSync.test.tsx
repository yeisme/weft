import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useDecisionStore } from '../../state/decisionStore'
import { useUIStore } from '../../state/ui'
import { ASSET_ID_MIME } from '../vault/dragPayload'
import { AssetInspector } from '../vault/AssetInspector'
import { QuickCaptureModal } from '../vault/QuickCaptureModal'
import { removeEntityToken, type AttachedEntity } from './agentEntities'
import { AGENT_MENTION_QUERY_KEY } from './agentMentionData'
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
