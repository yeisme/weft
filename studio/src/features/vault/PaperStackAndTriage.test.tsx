import { readFileSync } from 'node:fs'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, CollectionDTO } from '../../api/types.gen'
import { StudioRoutes } from '../../app/AppRoutes'
import {
  createSpringPointerState,
  isSpringSettled,
  MAX_PAPER_TILT_DEG,
  stepSpringPointer,
} from '../../components/ui/useSpringPointer'
import { setStudioLocale } from '../../i18n'
import { galleryCraftCopy } from '../../i18n/galleryCraftCopy'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { daemon, renderAt } from '../../test/library'
import { attachDragStackGhost, endPaperDragSession, setPaperDragTargetActive } from './DragStackGhost'
import { PaperDragOverlay } from './PaperDragOverlay'
import { isLoose } from './sorting/loose'
import { SortingDialog } from './sorting/SortingDialog'

const paperDragCss = readFileSync('src/features/vault/paperDrag.css', 'utf8') as string
const NOW = '2026-12-18T00:00:00Z'

function makeAsset(id: string, title: string, overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id,
    blob_sha256: `${id}_sha`,
    title,
    stage: 'spark',
    rating: 0,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'pending',
    tags: [],
    blob: {
      sha256: `${id}_sha`,
      size: 2048,
      mime: 'image/png',
      media_kind: 'image',
      width: 1200,
      height: 800,
      created_at: NOW,
    },
    revision: 1,
    etag: 'W/"1"',
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  }
}

const FOLDERS: CollectionDTO[] = [
  { id: 'col_brand', kind: 'folder', name: 'Brand System', item_count: 2, revision: 1, created_at: NOW, updated_at: NOW },
  { id: 'col_type', kind: 'folder', name: 'Typography', item_count: 1, revision: 1, created_at: NOW, updated_at: NOW },
]

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  endPaperDragSession()
  useUIStore.setState({
    theme: 'light',
    reducedMotion: true,
    daemonReadonly: false,
    selectedAssetId: null,
    selectedAssetIds: [],
    filterStripOpen: false,
  })
  useUIStore.getState().clearToasts()
})

afterEach(() => {
  endPaperDragSession()
  cleanup()
  vi.restoreAllMocks()
})

describe('Tactile Paper Stack (spring pointer + PaperDragOverlay)', () => {
  it('converges spring pointer smoothly, clamps tilt to ±12deg, and snaps under reducedMotion', () => {
    let s = createSpringPointerState(0, 0)
    // Strong impulse should clamp tilt strictly to MAX_PAPER_TILT_DEG
    s = stepSpringPointer(s, 4000, 100, 16, false)
    expect(Math.abs(s.tiltDeg)).toBeLessThanOrEqual(MAX_PAPER_TILT_DEG)
    expect(s.tiltDeg).toBeGreaterThan(0)

    // Converges to target over frames
    let current = createSpringPointerState(0, 0)
    for (let i = 0; i < 80; i += 1) {
      current = stepSpringPointer(current, 200, 120, 16, false)
    }
    expect(isSpringSettled(current, 200, 120)).toBe(true)

    // Reduced motion snaps immediately with zero tilt/lag
    const reduced = stepSpringPointer(createSpringPointerState(0, 0), 320, 180, 16, true)
    expect(reduced).toEqual({ x: 320, y: 180, vx: 0, vy: 0, tiltDeg: 0, lagX: 0, lagY: 0 })
  })

  it('renders up to 3 layered cards + count badge, reacts to valid drop targets, and respects reduced-motion', () => {
    render(<PaperDragOverlay />)
    const assets = [
      makeAsset('a1', 'Poster 1'),
      makeAsset('a2', 'Poster 2'),
      makeAsset('a3', 'Poster 3'),
      makeAsset('a4', 'Poster 4'),
    ]
    const setDragImage = vi.fn()
    const fakeEvent = {
      clientX: 140,
      clientY: 220,
      dataTransfer: { setDragImage },
    } as unknown as React.DragEvent<HTMLElement>

    let dispose!: () => void
    act(() => {
      dispose = attachDragStackGhost(fakeEvent, assets, '4 items')
    })

    // Native OS ghost is hidden via opacity 0 while PaperDragOverlay takes over
    const ghost = setDragImage.mock.calls[0][0] as HTMLElement
    expect(ghost.style.opacity).toBe('0')

    const overlay = screen.getByTestId('paper-drag-overlay')
    expect(overlay).toBeInTheDocument()
    expect(overlay).toHaveAttribute('data-reduced-motion', 'true')
    expect(screen.getByTestId('paper-drag-card-0')).toBeInTheDocument()
    expect(screen.getByTestId('paper-drag-card-1')).toBeInTheDocument()
    expect(screen.getByTestId('paper-drag-card-2')).toBeInTheDocument()
    expect(screen.queryByTestId('paper-drag-card-3')).toBeNull()
    expect(screen.getByTestId('paper-drag-count')).toHaveTextContent('4')

    // Hovering valid drop target (e.g., Agent composer dropzone) tightens stack & shows drop-ready pill
    act(() => {
      setPaperDragTargetActive(true)
    })
    expect(overlay).toHaveAttribute('data-over-target', 'true')
    expect(screen.getByTestId('paper-drag-drop-ready')).toHaveTextContent('Release to attach')

    act(() => {
      dispose()
    })
    expect(screen.queryByTestId('paper-drag-overlay')).toBeNull()

    // Reduced-motion CSS rules present
    expect(paperDragCss).toContain('@media (prefers-reduced-motion: reduce)')
    expect(paperDragCss).toContain("data-reduced-motion='true'")
  })
})

describe('Sorting what lies loose, one thing after the other', () => {
  it('takes only what lies in no folder and was not said to be fine', () => {
    const enKeys = Object.keys(galleryCraftCopy.en).sort()
    const zhKeys = Object.keys(galleryCraftCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)

    const unfiledSpark = makeAsset('u1', 'Fresh Spark', { stage: 'spark', collection_ids: [] })
    const filedSpark = makeAsset('u2', 'Filed Spark', { stage: 'spark', collection_ids: ['col_brand'] })
    const curatedUnfiled = makeAsset('u3', 'Curated', { stage: 'curated', collection_ids: [] })

    expect([unfiledSpark, filedSpark, curatedUnfiled].filter(isLoose).map((a) => a.id)).toEqual(['u1'])
  })

  it('offers to sort the loose ones one by one, from Unsorted in the side bar', async () => {
    const loose = [makeAsset('s1', 'Spark One'), makeAsset('s2', 'Spark Two')]
    daemon({ assets: [...loose, makeAsset('s3', 'Filed Spark', { collection_ids: ['col_brand'] })], folders: FOLDERS, facets: { unfiled_count: 2 } })
    useUIStore.setState({ inspectorTab: 'details', inspectorOpen: true, rightDrawerMode: 'pinned' })
    renderAt('/library', <StudioRoutes />, createStudioQueryClient())

    const row = await screen.findByTestId('left-rail-unsorted')
    await waitFor(() => expect(row).toHaveTextContent('2'))
    expect(screen.queryByTestId('start-triage')).toBeNull()
    fireEvent.click(row)
    expect(screen.getByTestId('address')).toHaveTextContent('view=unsorted')
    // The page behind listens for it, so wait until its wall is there.
    await screen.findByTestId('asset-tile-s1')
    fireEvent.click(await screen.findByRole('button', { name: 'Sort them one by one' }))
    expect(await screen.findByTestId('sorting-dialog')).toBeInTheDocument()
    expect(screen.getByTestId('sorting-s1')).toBeInTheDocument()
    // Only what lies loose is in the pile.
    expect(screen.queryByTestId('sorting-s3')).toBeNull()
    expect(screen.getByTestId('sorting-left')).toHaveTextContent('1 of 2')
  })

  it('can be done with the keyboard alone: 1-5, T, Space, F, S, Backspace, and ⌘Z for the way back', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = []
    const assets = [
      makeAsset('t1', 'Editorial Layout'),
      makeAsset('t2', 'Type Specimen'),
      makeAsset('t3', 'Audio Loop', { blob: { sha256: 'x', size: 100, mime: 'audio/mpeg', media_kind: 'audio', duration_ms: 42000, created_at: NOW } }),
      makeAsset('t4', 'Draft Note', { blob: { sha256: 'y', size: 100, mime: 'text/markdown', media_kind: 'document', created_at: NOW }, excerpt: 'Quick sketch note' }),
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ url, method, body })

      if (method === 'PATCH' && url.includes('/api/v1/vault/assets/')) {
        const id = url.split('/').pop()!
        const base = assets.find((a) => a.id === id) ?? assets[0]
        const nextTags = Array.isArray((body as { tags?: string[] })?.tags)
          ? (body as { tags: string[] }).tags.map((v) => ({ ns: 'tag', value: v }))
          : base.tags
        return Response.json({ ...base, ...(body as Record<string, unknown>), tags: nextTags })
      }
      if (method === 'POST' && url.includes('/collections/') && url.endsWith('/items')) {
        return Response.json(FOLDERS[1])
      }
      if (method === 'DELETE' && url.includes('/api/v1/vault/assets/')) {
        return Response.json({ deleted: 't4' })
      }
      if (method === 'POST' && url.includes('/api/v1/vault/trash:restore')) {
        return Response.json({ restored_ids: ['t4'], restored_count: 1 })
      }
      return Response.json({ items: url.includes('/collections') ? FOLDERS : [] })
    })

    const qc = createStudioQueryClient()
    const onMutated = vi.fn()
    const onClose = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <SortingDialog assets={assets} onMutated={onMutated} onClose={onClose} />
      </QueryClientProvider>,
    )

    const here = (id: string) => waitFor(() => expect(screen.getByTestId(`sorting-${id}`)).toBeInTheDocument())
    const sent = (method: string, end: string) => calls.filter((c) => c.method === method && c.url.includes(end))
    expect(screen.getByTestId('sorting-t1')).toBeInTheDocument()
    expect(screen.getByTestId('sorting-left')).toHaveTextContent('1 of 4')
    // The keys belong to the pile, although there is a field to type in.
    expect(document.activeElement).toBe(screen.getByTestId('sorting-dialog'))

    fireEvent.keyDown(window, { key: '5' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rate 5 stars' })).toHaveAttribute('aria-pressed', 'true'))
    expect(sent('PATCH', '/t1').at(-1)?.body).toEqual({ rating: 5 })

    fireEvent.keyDown(window, { key: 't' })
    const tags = within(await screen.findByTestId('tag-picker')).getByRole('combobox')
    fireEvent.change(tags, { target: { value: 'swiss' } })
    fireEvent.keyDown(tags, { key: 'Enter' })
    await waitFor(() => expect(screen.getByTestId('sorting-tags')).toHaveTextContent('swiss'))
    fireEvent.keyDown(tags, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('tag-picker')).toBeNull())
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(window, { key: ' ' })
    await here('t2')
    expect(sent('PATCH', '/t1').at(-1)?.body).toEqual({ stage: 'curated' })

    fireEvent.keyDown(window, { key: 'f' })
    const folders = within(screen.getByTestId('sorting-folders')).getByRole('combobox')
    expect(document.activeElement).toBe(folders)
    fireEvent.change(folders, { target: { value: 'Typo' } })
    fireEvent.keyDown(folders, { key: 'Enter' })
    await here('t3')
    expect(sent('POST', '/collections/col_type/items')).toHaveLength(1)

    await waitFor(() => expect(screen.getByTestId('sorting-skip')).toBeEnabled())
    fireEvent.keyDown(window, { key: 's' })
    await here('t4')
    fireEvent.keyDown(window, { key: 'Backspace' })
    expect(await screen.findByTestId('sorting-became')).toHaveTextContent('1 filed · 1 fine as they are · 1 skipped · 1 in the trash')
    expect(sent('DELETE', '/t4')).toHaveLength(1)

    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await here('t4')
    expect(sent('POST', '/vault/trash:restore')).toHaveLength(1)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('refreshes or clears ETag on Cmd+Z undo so subsequent actions never send stale If-Match (409)', async () => {
    const patchHeaders: Array<{ url: string; ifMatch: string | null }> = []
    let revision = 1
    const u1 = makeAsset('u1', 'Card One', { etag: 'W/"1"' })
    const u2 = makeAsset('u2', 'Card Two', { etag: 'W/"1"' })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const headers = new Headers(init?.headers)
      if (method === 'PATCH' && url.includes('/api/v1/vault/assets/')) {
        patchHeaders.push({ url, ifMatch: headers.get('If-Match') })
        revision += 1
        const nextEtag = `W/"${revision}"`
        const id = url.split('/').pop()!
        const base = id === 'u1' ? u1 : u2
        const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
        return new Response(JSON.stringify({ ...base, ...body, revision, etag: nextEtag }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: nextEtag },
        })
      }
      if (method === 'DELETE' && url.includes('/api/v1/vault/assets/')) {
        return Response.json({ deleted: 'u2' })
      }
      if (method === 'POST' && url.includes('/api/v1/vault/trash:restore')) {
        return Response.json({ restored_ids: ['u2'], restored_count: 1 })
      }
      return Response.json({ items: [] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SortingDialog assets={[u1, u2]} onMutated={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>,
    )

    // 1. Curate u1 (sends W/"1", server bumps to W/"2") -> Undo u1 (server bumps to W/"3") -> Re-curate u1 (must send W/"3", NOT W/"1")
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => expect(screen.getByTestId('sorting-u2')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => expect(screen.getByTestId('sorting-u1')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => expect(screen.getByTestId('sorting-u2')).toBeInTheDocument())

    const u1Patches = patchHeaders.filter((h) => h.url.endsWith('/u1'))
    expect(u1Patches.map((h) => h.ifMatch)).toEqual(['W/"1"', null, 'W/"3"'])

    // 2. Trash u2 -> Undo u2 (clears stale W/"1") -> Re-curate u2 (must NOT send stale W/"1")
    fireEvent.keyDown(window, { key: 'Backspace' })
    await waitFor(() => expect(screen.getByTestId('sorting-end')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => expect(screen.getByTestId('sorting-u2')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => expect(screen.getByTestId('sorting-end')).toBeInTheDocument())

    const u2Patches = patchHeaders.filter((h) => h.url.endsWith('/u2'))
    expect(u2Patches).toHaveLength(1)
    expect(u2Patches[0]?.ifMatch).toBeNull()
  })
})
