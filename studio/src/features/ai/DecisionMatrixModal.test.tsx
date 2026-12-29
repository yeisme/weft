import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { useDecisionStore } from '../../state/decisionStore'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { DecisionMatrix } from './DecisionMatrixModal'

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

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}

function show(assets: AssetDTO[] = CANDIDATES, onClose = vi.fn()) {
  render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <MemoryRouter>
        <DecisionMatrix assets={assets} onClose={onClose} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return onClose
}

const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })
const sessions = () => useDecisionStore.getState().pkSessions

type Sent = { url: string; method: string; body?: Record<string, unknown> }
function daemon() {
  const sent: Sent[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
    sent.push({ url, method, body })
    if (method === 'PATCH') return Response.json({ ...CANDIDATES[0], stage: 'building', etag: '"v2"' })
    if (url.includes('/api/v1/canvas/boards/default') && method === 'GET') return Response.json({ board: { id: 'default' }, nodes: [], edges: [] })
    if (url === '/api/v1/canvas/nodes') return Response.json({ id: 'node_1', board_id: 'default', kind: 'note', x: 64, y: 64, w: 280, h: 204 })
    if (url === '/api/v1/projects' && method === 'POST') return Response.json({ id: 'prj_new', title: 'Alpha Editorial' })
    return Response.json({ items: [] })
  })
  return sent
}

describe('choosing between things', () => {
  beforeEach(() => {
    localStorage.clear()
    useDecisionStore.getState().clearAll()
    setStudioLocale('zh-CN')
    useUIStore.setState({ daemonReadonly: false, agentContextPrompt: null, inspectorOpen: false, inspectorTab: 'details', rightDrawerMode: 'collapsed', toasts: [] })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('goes on by itself after each answer, keeps a reason, and shows the order at the end', () => {
    show()
    expect(screen.getByText('第 1 组，共 3 组')).toBeVisible()
    expect(screen.getByTestId('pk-card-a')).toHaveTextContent('Alpha Editorial')
    expect(screen.getByTestId('pk-card-b')).toHaveTextContent('Beta Minimal')

    // A reason alone is no answer. It goes with the answer that follows.
    fireEvent.change(screen.getByTestId('pk-rationale-input'), { target: { value: '节奏更稳' } })
    expect(sessions()).toHaveLength(0)
    fireEvent.click(screen.getByTestId('pk-vote-strong-a'))
    expect(sessions()[0].votes).toEqual([{ aId: 'c1', bId: 'c2', choice: 'strong-a', rationale: '节奏更稳' }])
    expect(screen.getByText('第 2 组，共 3 组')).toBeVisible()
    expect(screen.getByTestId('pk-rationale-input')).toHaveValue('')

    press('5')
    expect(screen.getByText('第 3 组，共 3 组')).toBeVisible()
    press('ArrowLeft')
    expect(sessions()).toHaveLength(1)
    expect(sessions()[0].votes.map((v) => v.choice)).toEqual(['strong-a', 'strong-b', 'lean-a'])

    // The three answers go round in a circle, and it says so in names.
    expect(screen.getByTestId('pk-consistency-warning')).toHaveTextContent('Alpha Editorial 胜过 Beta Minimal 胜过 Gamma Motion 胜过 Alpha Editorial')
    const first = within(screen.getByTestId('pk-leaderboard')).getAllByRole('listitem')[0]
    expect(first).toHaveTextContent('第 1')
    expect(first).toHaveTextContent('Gamma Motion')
    expect(screen.getByTestId('matrix-winner')).toHaveTextContent('Gamma Motion')

    // Going through them again steps on one by one, with what was said still there.
    fireEvent.click(screen.getByTestId('pk-review'))
    expect(screen.getByTestId('pk-vote-strong-a')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('pk-rationale-input')).toHaveValue('节奏更稳')
    fireEvent.click(screen.getByTestId('pk-vote-tie'))
    expect(screen.getByText('第 2 组，共 3 组')).toBeVisible()
  })

  it('keeps the keys from the page behind, and leaves them to a field', () => {
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    show()
    fireEvent.keyDown(screen.getByTestId('pk-rationale-input'), { key: '1' })
    press('1', { metaKey: true })
    expect(screen.getByText('第 1 组，共 3 组')).toBeVisible()
    behind.mockClear()
    press('3')
    expect(screen.getByText('第 2 组，共 3 组')).toBeVisible()
    // In the library a digit gives stars. It must not get this one.
    expect(behind).not.toHaveBeenCalled()
    window.removeEventListener('keydown', behind)
  })

  it('reads a kept comparison from whichever side the two stand on', () => {
    useDecisionStore.getState().savePkSession({ assetIds: ['c2', 'c1'], modelId: 'jev', votes: [{ aId: 'c2', bId: 'c1', choice: 'strong-a' }] })
    show(CANDIDATES.slice(0, 2))
    expect(within(screen.getByTestId('pk-leaderboard')).getAllByRole('listitem')[0]).toHaveTextContent('Beta Minimal')
    fireEvent.click(screen.getByTestId('pk-review'))
    expect(screen.getByTestId('pk-vote-strong-b')).toHaveAttribute('aria-pressed', 'true')
  })

  it('gives points in a table, with the chart on asking', () => {
    show()
    fireEvent.click(screen.getByTestId('matrix-tab-matrix'))
    expect(screen.queryByTestId('matrix-radar-radar-svg')).toBeNull()
    const before = Number(screen.getByTestId('matrix-score-c1').textContent)
    fireEvent.change(screen.getByTestId('matrix-slider-c1-value'), { target: { value: '96' } })
    expect(Number(screen.getByTestId('matrix-score-c1').textContent)).toBeGreaterThan(before)
    expect(useDecisionStore.getState().getOverride('c1', 'jev')?.scores.value).toBe(96)

    // What counts more is one choice for all of them.
    fireEvent.click(screen.getByTestId('matrix-preset-velocity'))
    expect(['c1', 'c2', 'c3'].map((id) => useDecisionStore.getState().getOverride(id, 'jev')?.preset)).toEqual(['velocity', 'velocity', 'velocity'])

    // Another way of judging says what it looks at, and has its own rows.
    fireEvent.click(screen.getByTestId('matrix-model'))
    fireEvent.click(screen.getByRole('option', { name: /ICE 优先级.*有把握/ }))
    expect(screen.getByRole('rowheader', { name: /好做/ })).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('matrix-show-chart'))
    expect(screen.getByTestId('matrix-radar-radar-svg')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('matrix-radar-mode-quadrant'))
    expect(screen.getByTestId('matrix-radar-quadrant-svg')).toBeInTheDocument()
  })

  it('puts the result on the canvas and hands it to the Agent', async () => {
    const sent = daemon()
    const onClose = show(CANDIDATES.slice(0, 2))
    fireEvent.click(screen.getByTestId('pk-vote-strong-a'))
    fireEvent.click(screen.getByTestId('matrix-save-canvas'))
    await waitFor(() => expect(screen.getByTestId('matrix-save-canvas')).toHaveTextContent('放好了'))
    const note = String(sent.find((r) => r.url === '/api/v1/canvas/nodes')?.body?.body_md)
    expect(note).toContain('## 比一比（2 份）')
    expect(note).toMatch(/1\. \*\*Alpha Editorial\*\* · \d+ 分/)
    expect(note).toContain('1 胜 0 平 0 负')

    fireEvent.click(screen.getByTestId('matrix-send-agent'))
    expect(useUIStore.getState()).toMatchObject({ agentPanel: 'thread', aiDockTab: 'thread', rightDrawerMode: 'collapsed' })
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://asset/c1')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('makes a document of the one that came first, marks it, and goes there', async () => {
    const sent = daemon()
    const onClose = show(CANDIDATES.slice(0, 2))
    fireEvent.click(screen.getByTestId('pk-vote-strong-a'))
    fireEvent.click(screen.getByTestId('matrix-promote-winner'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/build/prj_new'))
    const patch = sent.find((r) => r.method === 'PATCH')
    expect(patch?.url).toBe('/api/v1/vault/assets/c1')
    expect(patch?.body).toMatchObject({ stage: 'building', rating: expect.any(Number) })
    const made = sent.find((r) => r.url === '/api/v1/projects' && r.method === 'POST')
    expect(made?.body).toEqual({ title: 'Alpha Editorial', stage: 'building', markdown_doc: '# Alpha Editorial\n\n@[Alpha Editorial](weft://asset/c1)\n', asset_ids: ['c1'] })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('changes nothing while the vault is read-only', () => {
    useUIStore.setState({ daemonReadonly: true })
    show()
    expect(screen.getByTestId('matrix-promote-winner')).toBeDisabled()
    expect(screen.getByTestId('matrix-save-canvas')).toBeDisabled()
    expect(screen.getByTestId('matrix-send-agent')).toBeEnabled()
  })
})
