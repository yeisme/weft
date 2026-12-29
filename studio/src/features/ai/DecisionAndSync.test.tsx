import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useDecisionStore } from '../../state/decisionStore'
import { useUIStore } from '../../state/ui'
import { AssetInspector } from '../vault/AssetInspector'
import { QuickCaptureModal } from '../vault/QuickCaptureModal'
import { removeEntityToken, type AttachedEntity } from './agentEntities'
import {
  analyzeCaptureInput,
  DECISION_MODEL_STORAGE_KEY,
} from './decisionModels'
import { mount, Sheet } from './layer/agentTestKit'

vi.mock('./layer/useStartResearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./layer/useStartResearch')>()
  return { ...actual, useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } }, isError: false, isLoading: false }) }
})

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

describe('AgentComposer entity behavior', () => {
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

})

/** The way of judging is picked from a list that says what each looks at. */
function pickModel(prefix: string, name: RegExp) {
  fireEvent.click(screen.getByTestId(`${prefix}-model`))
  fireEvent.click(screen.getByRole('option', { name }))
}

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
    expect(['改得回来', '难改回来']).toContain(codeRes.evaluation.priorityBadge)

    const noteRes = analyzeCaptureInput(
      '我们要构建一套可复用的设计规范与评估工作流，目标减少 50% 整理耗时。',
      0,
      false,
      'ice',
      'zh-CN',
    )
    expect(noteRes.detectedKind).toBe('thought')
    expect(noteRes.evaluation.criteria).toHaveLength(3)
    expect(['先做', '接着做', '以后再说']).toContain(noteRes.evaluation.priorityBadge)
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

    expect(screen.getByTestId('capture-tab-auto')).toHaveTextContent('自动（网页）')
    // Folded in: one line says what it comes to, and the measures are not there yet.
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

    pickModel('capture-decision', /Google/)
    expect(screen.getByTestId('capture-decision-panel')).toHaveAttribute('data-model', 'google')
    expect(localStorage.getItem(DECISION_MODEL_STORAGE_KEY)).toBe('google')

    pickModel('capture-decision', /ICE/)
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

describe('the decision card in the details panel', () => {
  it('applies a judgement past a stale ETag, keeps it on the canvas or as a task, and hands it to the Agent to question', async () => {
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
      if (url === '/api/v1/agent/sessions' && method === 'POST') return Response.json({ id: 'sess_dec', status: 'idle' })
      if (url.endsWith(':prompt')) return Response.json({ session: { id: 'sess_dec', status: 'completed' }, status: 'completed' })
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

    mount(<><AssetInspector assetId={assetV1.id} initialAsset={assetV1} /><Sheet /></>)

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

    // Asking for the blind spots opens the conversation with the question written and the asset named in it.
    pickModel('inspector-decision', /Google/)
    expect(screen.queryByTestId('thread-scroll')).toBeNull()
    fireEvent.click(screen.getByTestId('inspector-decision-send-agent'))
    expect(screen.getByTestId('thread-scroll')).toBeInTheDocument()
    const box = () => screen.getByTestId('floating-agent-input') as HTMLTextAreaElement
    await waitFor(() => expect(box().value).toContain('哪里没想到'))
    expect(box().value).toContain(`@${assetV1.title}`)
    expect(box().value).not.toContain('weft://')
    expect(localStorage.getItem(DECISION_MODEL_STORAGE_KEY)).toBe('google')
    // Nothing has been asked yet: the person reads it first.
    const asked = () => actionRequests.filter((r) => r.url.endsWith(':prompt'))
    expect(asked()).toEqual([])
    fireEvent.click(screen.getByTestId('agent-send'))
    await waitFor(() => expect(asked()).toHaveLength(1))
    expect(asked()[0].body?.asset_ids).toEqual([assetV1.id])
    expect(String(asked()[0].body?.prompt)).toContain(`(weft://asset/${assetV1.id})`)
  })

  it('hands over the way of judging the card was showing, even if nobody picked one', async () => {
    const asset = makeAsset()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => Response.json(String(input).endsWith(`/assets/${asset.id}`) ? asset : { items: [] }))
    mount(<><AssetInspector assetId={asset.id} initialAsset={asset} /><Sheet /></>)
    fireEvent.click(screen.getByTestId('inspector-decision-toggle'))
    expect(screen.queryByTestId('agent-pieces')).toBeNull()
    fireEvent.click(screen.getByTestId('inspector-decision-send-agent'))
    await waitFor(() => expect(screen.getByTestId('agent-pieces')).toHaveTextContent('判断 · 证据 · 价值'))
  })
})
