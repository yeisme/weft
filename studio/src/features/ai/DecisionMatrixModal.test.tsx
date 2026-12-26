import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { useDecisionStore } from '../../state/decisionStore'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { DecisionMatrixModal } from './DecisionMatrixModal'

function makeCandidate(id: string, title: string, extra: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id,
    blob_sha256: `sha_${id}`,
    title,
    summary: `Summary for ${title}`,
    stage: 'spark',
    rating: 3,
    source_type: 'web',
    rights: 'user-private',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'user', value: 'design' }],
    revision: 1,
    etag: `"v1-${id}"`,
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
    ...extra,
  }
}

const CANDIDATES = [
  makeCandidate('c1', 'Alpha Editorial'),
  makeCandidate('c2', 'Beta Minimal'),
  makeCandidate('c3', 'Gamma Motion'),
]

describe('DecisionMatrixModal', () => {
  beforeEach(() => {
    localStorage.clear()
    useDecisionStore.getState().clearAll()
    setStudioLocale('zh-CN')
    useUIStore.setState({
      daemonReadonly: false,
      agentContextPrompt: null,
      inspectorOpen: false,
      inspectorTab: 'details',
      rightDrawerMode: 'collapsed',
      toasts: [],
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('runs pairwise PK voting with rationale, flags A>B>C>A cycles, and switches to Matrix & Radar/Quadrant', () => {
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <DecisionMatrixModal open assets={CANDIDATES} onClose={vi.fn()} />
      </QueryClientProvider>,
    )

    // Round 1 (c1 vs c2): strong-a (c1 > c2) + rationale
    fireEvent.click(screen.getByTestId('pk-vote-strong-a'))
    fireEvent.change(screen.getByTestId('pk-rationale-input'), { target: { value: '节奏更稳' } })
    expect(screen.getByTestId('pk-leaderboard')).toHaveTextContent('#1')
    expect(useDecisionStore.getState().pkSessions).toHaveLength(1)

    // Round 2 (c1 vs c3): strong-b (c3 > c1)
    fireEvent.click(screen.getByTestId('pk-next-pair'))
    fireEvent.click(screen.getByTestId('pk-vote-strong-b'))

    // Round 3 (c2 vs c3): strong-a (c2 > c3) -> triggers c1 > c2 > c3 > c1 cycle warning!
    fireEvent.click(screen.getByTestId('pk-next-pair'))
    fireEvent.click(screen.getByTestId('pk-vote-strong-a'))
    expect(screen.getByTestId('pk-consistency-warning')).toBeVisible()
    expect(screen.getByTestId('pk-consistency-warning')).toHaveTextContent('环状偏好')

    // Switch to Matrix & Radar tab, drag slider, verify live score + radar/quadrant toggle
    fireEvent.click(screen.getByTestId('matrix-tab-matrix'))
    expect(screen.getByTestId('matrix-radar-radar-svg')).toBeInTheDocument()
    const beforeScore = Number(screen.getByTestId('matrix-score-c1').textContent)
    fireEvent.change(screen.getByTestId('matrix-slider-c1-value'), { target: { value: '96' } })
    expect(Number(screen.getByTestId('matrix-score-c1').textContent)).toBeGreaterThanOrEqual(beforeScore)
    expect(useDecisionStore.getState().getOverride('c1', 'jev')?.scores.value).toBe(96)

    // Toggle to 2x2 Quadrant view
    fireEvent.click(screen.getByTestId('matrix-radar-mode-quadrant'))
    expect(screen.getByTestId('matrix-radar-quadrant-svg')).toBeInTheDocument()
  })

  it('promotes champion to building, saves decision board to canvas, and dispatches final review to Agent', async () => {
    const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      requests.push({ url, method, body })

      if (url.startsWith('/api/v1/vault/assets/') && method === 'PATCH') {
        return new Response(JSON.stringify({ ...CANDIDATES[0], stage: 'building', etag: '"v2"' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/v1/canvas/boards/default') && method === 'GET') {
        return new Response(JSON.stringify({ board: { id: 'default' }, nodes: [], edges: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/canvas/nodes' && method === 'POST') {
        return new Response(JSON.stringify({ id: 'node_pk_1', board_id: 'default', kind: 'note', x: 64, y: 64, w: 280, h: 204 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const onClose = vi.fn()
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <DecisionMatrixModal open assets={CANDIDATES.slice(0, 2)} onClose={onClose} />
      </QueryClientProvider>,
    )

    // Vote c1 strong winner
    fireEvent.click(screen.getByTestId('pk-vote-strong-a'))

    // 1. Promote winner to building
    fireEvent.click(screen.getByTestId('matrix-promote-winner'))
    await waitFor(() => {
      const patch = requests.find((r) => r.url === '/api/v1/vault/assets/c1' && r.method === 'PATCH')
      expect(patch?.body?.stage).toBe('building')
      expect(typeof patch?.body?.rating).toBe('number')
    })

    // 2. Save board to canvas
    fireEvent.click(screen.getByTestId('matrix-save-canvas'))
    await waitFor(() => {
      const nodePost = requests.find((r) => r.url === '/api/v1/canvas/nodes' && r.method === 'POST')
      expect(nodePost).toBeDefined()
      expect(String(nodePost?.body?.body_md)).toContain('Alpha Editorial')
    })

    // 3. Send to Agent final review
    fireEvent.click(screen.getByTestId('matrix-send-agent'))
    expect(useUIStore.getState()).toMatchObject({
      agentPanel: 'thread', aiDockTab: 'thread', rightDrawerMode: 'collapsed',
    })
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://asset/c1')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
