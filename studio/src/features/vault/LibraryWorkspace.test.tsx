import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { TILE_SIZE_DEFAULT, useLibraryZoomStore } from '../../state/libraryZoom'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { extractPredicateTokens, removeQueryToken, toggleQueryPredicate } from './querySyntax'

beforeEach(() => {
  setStudioLocale('en')
  useUndoStore.getState().clear()
  useLibraryZoomStore.getState().setTileSizePx(TILE_SIZE_DEFAULT)
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    inspectorOpen: true,
    rightDrawerMode: 'pinned',
    inspectorTab: 'details',
    filterStripOpen: false,
    selectedAssetId: null,
    selectedAssetIds: [],
    captureModalOpen: false,
    undoBanner: null,
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const MOCK_ASSETS = [
  {
    id: 'ast_img_1',
    blob_sha256: 'a'.repeat(64),
    title: 'Lake Poster Reference',
    stage: 'curated',
    rating: 5,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'tag', value: 'ui' }],
    blob: { sha256: 'a'.repeat(64), size: 204800, mime: 'image/png', media_kind: 'image', width: 1600, height: 1000, palette: ['#6AA68D'], created_at: '2026-12-07T00:00:00Z' },
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
  {
    id: 'ast_aud_2',
    blob_sha256: 'b'.repeat(64),
    title: 'Ambient Rain Texture',
    stage: 'spark',
    rating: 4,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'pending',
    blob: { sha256: 'b'.repeat(64), size: 512000, mime: 'audio/wav', media_kind: 'audio', duration_ms: 18000, created_at: '2026-12-07T00:00:00Z' },
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
  {
    id: 'ast_code_3',
    blob_sha256: 'c'.repeat(64),
    title: 'bitset.go',
    language: 'go',
    summary: 'Short prose summary that should not hide code excerpt',
    excerpt: 'func (b *Bitset) And(other *Bitset) { ... }',
    stage: 'building',
    rating: 5,
    source_type: 'cli',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    blob: { sha256: 'c'.repeat(64), size: 2048, mime: 'text/plain', media_kind: 'document', created_at: '2026-12-07T00:00:00Z' },
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
  {
    id: 'ast_web_4',
    blob_sha256: 'd'.repeat(64),
    title: 'SOOTY Search Syntax Guide',
    summary: 'Minimalist query syntax for local-first creative libraries.',
    source_url: 'https://sooty.app/help/search/',
    stage: 'curated',
    rating: 5,
    source_type: 'web',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    blob: { sha256: 'd'.repeat(64), size: 3000, mime: 'text/markdown', media_kind: 'document', created_at: '2026-12-07T00:00:00Z' },
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
]

describe('SOOTY Query Syntax & 3-Pane Creator Workbench', () => {
  it('parses, toggles, and removes SOOTY query predicates cleanly', () => {
    const tokens = extractPredicateTokens('tag:ai -tag:archive stage:curated color:#6AA68D "hello"')
    expect(tokens.map((t) => `${t.negated ? '-' : ''}${t.field}:${t.value}`)).toEqual([
      'tag:ai',
      '-tag:archive',
      'stage:curated',
      'color:#6AA68D',
    ])
    expect(removeQueryToken('tag:ai -tag:archive stage:curated', '-tag:archive')).toBe(
      'tag:ai stage:curated',
    )
    expect(toggleQueryPredicate('tag:ai', 'stage', 'spark')).toBe('tag:ai stage:spark')
    expect(toggleQueryPredicate('tag:ai stage:spark', 'stage', 'spark')).toBe('tag:ai')
  })

  it('renders 3-pane SOOTY shell with micro-preview tiles (image, audio waveform, code, web clip) and live query tokens', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/facets')) {
        return new Response(
          JSON.stringify({
            total: 4,
            untagged_count: 1,
            by_stage: { spark: 1, curated: 2, building: 1, realized: 0, monetized: 0 },
            by_media_kind: { image: 1, audio: 1, document: 2, video: 0, interactive: 0 },
            by_source_type: { local: 2, web: 1, cli: 1 },
            by_aspect: {},
            by_qa: {},
            tags: [{ value: 'ui', count: 1 }],
            top_colors: ['#6AA68D'],
            smart_folder_counts: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({ items: MOCK_ASSETS, total: 4, query_ms: 0.14 }),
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
        <MemoryRouter initialEntries={['/library?q=tag:ui+-tag:archive']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('weft-shell')).toBeInTheDocument()
    expect(screen.getByTestId('left-rail')).toBeInTheDocument()
    expect(screen.getByTestId('top-query-bar')).toBeInTheDocument()
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()

    // Top search capsule stays pure (no clipped predicate chips in TopQueryBar)
    expect(screen.getByTestId('top-query-bar').querySelector('[data-testid="query-token-tag"]')).toBeNull()

    await waitFor(() => {
      // Live query token chips render unclipped inside LibraryActiveFilterBar
      expect(screen.getByTestId('library-active-filter-bar')).toBeInTheDocument()
      expect(screen.getAllByTestId('query-token-tag').length).toBe(2)
      expect(screen.getByTestId('asset-tile-ast_img_1')).toBeInTheDocument()
      expect(screen.getByTestId('audio-tile-wave-ast_aud_2')).toBeInTheDocument()
      expect(screen.getByText('bitset.go')).toBeInTheDocument()
      expect(screen.getByText(/func \(b \*Bitset\)/)).toBeInTheDocument()
      expect(screen.getByText('sooty.app')).toBeInTheDocument()
    })

    // Toggle zero-shift downward floating filter popover & open 3-source Quick Capture Modal
    fireEvent.click(screen.getByTestId('toggle-filter-strip'))
    const filterPopover = screen.getByTestId('library-filter-popover')
    expect(filterPopover).toBeInTheDocument()
    expect(filterPopover.className).toContain('bg-[var(--bg-surface)]')
    expect(filterPopover.className).toContain('z-[80]')
    expect(screen.queryByTestId('library-filter-strip')).toBeNull()

    fireEvent.click(screen.getByTestId('top-capture-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('capture-tab-local')).toBeInTheDocument()
      expect(screen.getByTestId('capture-tab-url')).toBeInTheDocument()
      expect(screen.getByTestId('capture-tab-thought')).toBeInTheDocument()
    })
  })

  it('shows First-Launch Welcome Canvas on empty library and seeds curated starter workspace on click', async () => {
    let seeded = false
    const calls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/vault/starter:seed' && init?.method === 'POST') {
        seeded = true
        return new Response(
          JSON.stringify({ seeded: true, asset_count: 4, project_count: 2 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({ items: seeded ? MOCK_ASSETS : [], total: seeded ? 4 : 0, query_ms: 0.1 }),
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
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('library-welcome-canvas')).toBeInTheDocument()
    })
    expect(screen.getByTestId('welcome-capture-btn')).toBeInTheDocument()
    expect(screen.getByTestId('welcome-import-pack-btn')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('welcome-seed-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('asset-tile-ast_img_1')).toBeInTheDocument()
    })
    expect(calls).toContain('POST /api/v1/vault/starter:seed')
  })

  it('supports Arrow navigation, 1-5 rating, Space Quick Look, and Cmd+Z undo in library', async () => {
    const patchBodies: Array<{ url: string; body: unknown }> = []
    let undoCalled = false

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets/ast_aud_2') && init?.method === 'PATCH') {
        const parsed = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>
        patchBodies.push({ url, body: parsed })
        return new Response(
          JSON.stringify({ ...MOCK_ASSETS[1], rating: parsed.rating ?? 4 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/changes:undo' && init?.method === 'POST') {
        undoCalled = true
        return new Response(
          JSON.stringify({ undone_change_id: 'chg_1', restored_count: 1 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({ items: MOCK_ASSETS, total: 4, query_ms: 0.12 }),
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
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('asset-tile-ast_img_1')).toBeInTheDocument()
    })

    // A handled resize or other sidebar key must not move the grid selection.
    const resizer = screen.getByTestId('right-drawer-resizer')
    const width = useUIStore.getState().rightDrawerWidth
    fireEvent.keyDown(resizer, { key: 'ArrowLeft' })
    expect(useUIStore.getState().rightDrawerWidth).toBeGreaterThan(width)
    fireEvent.keyDown(screen.getByTestId('right-inspector'), { key: 'j' })
    expect(useUIStore.getState().selectedAssetId).toBeNull()
    fireEvent.keyDown(resizer, { key: 'ArrowRight' })

    // ArrowRight selects first, then second tile
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1')
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(useUIStore.getState().selectedAssetId).toBe('ast_aud_2')

    // Digit '5' immediately patches star rating on selected asset
    fireEvent.keyDown(window, { key: '5' })
    await waitFor(() => {
      expect(patchBodies.some((p) => p.url.includes('ast_aud_2'))).toBe(true)
    })
    expect(patchBodies[0]?.body).toEqual({ rating: 5 })

    // Space opens Quick Look Lightbox
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => {
      expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()
    })

    // Escape closes Lightbox, then first Cmd+Z runs M13 global reversible undo (restores previous rating)
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByTestId('asset-lightbox')).not.toBeInTheDocument()
    })
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(patchBodies).toHaveLength(2)
    })
    expect(patchBodies[1]?.body).toEqual({ rating: MOCK_ASSETS[1].rating })

    // Second Cmd+Z (now that local undo stack is empty) falls back to /api/v1/changes:undo
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(undoCalled).toBe(true)
    })

    // Pressing '/' focuses the top search capsule input directly
    fireEvent.keyDown(window, { key: '/' })
    expect(document.activeElement).toBe(screen.getByTestId('sooty-query-input'))
  })

  it('supports AssetCardHoverBar 5 quick actions, inline audio toggle, cardScale zoom, and pb-24 clearance', async () => {
    const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets/') && init?.method === 'PATCH') {
        const parsed = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>
        patchCalls.push({ url, body: parsed })
        const found = MOCK_ASSETS.find((a) => url.includes(a.id)) ?? MOCK_ASSETS[0]
        return new Response(JSON.stringify({ ...found, ...parsed }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({ items: MOCK_ASSETS, total: 4, query_ms: 0.15 }),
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
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('asset-tile-ast_img_1')).toBeInTheDocument()
    })

    // Consistent glass caption strip on image card & pb-24 clearance on virtual canvas
    expect(screen.getByTestId('image-caption-ast_img_1')).toBeInTheDocument()
    const canvas = screen.getByTestId('library-virtual-canvas')
    expect(canvas.className).toContain('pb-24')
    expect(canvas).toHaveAttribute('data-tile-density', 'standard')
    expect(canvas).toHaveAttribute('data-tile-size', '236')

    // Apple Photos continuous zoom slider (120-420px) adapts density breakpoints smoothly
    const slider = screen.getByTestId('library-zoom-slider') as HTMLInputElement
    fireEvent.change(slider, { target: { value: '140' } })
    await waitFor(() => {
      expect(screen.getByTestId('library-virtual-canvas')).toHaveAttribute('data-tile-density', 'compact')
      expect(screen.getByTestId('library-virtual-canvas')).toHaveAttribute('data-card-scale', 'sm')
    })

    fireEvent.change(slider, { target: { value: '340' } })
    await waitFor(() => {
      expect(screen.getByTestId('library-virtual-canvas')).toHaveAttribute('data-tile-density', 'hero')
      expect(screen.getByTestId('library-virtual-canvas')).toHaveAttribute('data-card-scale', 'lg')
    })

    act(() => {
      useLibraryZoomStore.getState().setTileSizePx(236)
    })

    // Hover dock: 1-5 Star picker calls patchAsset({ rating }) and emits weft:register-undo
    const undoEvents: string[] = []
    const onUndoReg = (e: Event) => {
      const detail = (e as CustomEvent<{ label: string }>).detail
      if (detail?.label) undoEvents.push(detail.label)
    }
    window.addEventListener('weft:register-undo', onUndoReg)

    fireEvent.click(screen.getByTestId('hover-rate-ast_aud_2'))
    fireEvent.click(screen.getByTestId('hover-rate-star-ast_aud_2-5'))
    await waitFor(() => {
      expect(patchCalls.some((c) => c.url.includes('ast_aud_2') && c.body.rating === 5)).toBe(true)
    })
    expect(undoEvents.length).toBeGreaterThan(0)

    // Hover dock: Advance stage (spark -> curated)
    fireEvent.click(screen.getByTestId('hover-advance-ast_aud_2'))
    await waitFor(() => {
      expect(
        patchCalls.some((c) => c.url.includes('ast_aud_2') && c.body.stage === 'curated'),
      ).toBe(true)
    })

    // Native macOS right-click ContextMenu on AssetTile
    fireEvent.contextMenu(screen.getByTestId('asset-tile-ast_web_4'), { clientX: 240, clientY: 180 })
    const ctxMenu = screen.getByTestId('asset-context-menu')
    expect(ctxMenu).toBeInTheDocument()
    expect(ctxMenu.className).toContain('bg-[var(--bg-surface)]')
    expect(screen.getByTestId('context-menu-item-open-url')).toBeInTheDocument()
    expect(screen.getByTestId('context-menu-item-add-to-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('context-menu-item-start-watch')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('asset-context-menu')).toBeNull()
    window.removeEventListener('weft:register-undo', onUndoReg)

    // Hover dock: Send to Agent invokes sendAssetToAgent
    const beforeNonce = useUIStore.getState().agentFocusNonce
    fireEvent.click(screen.getByTestId('hover-agent-ast_img_1'))
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1')
    expect(useUIStore.getState().floatingComposerOpen).toBe(true)
    expect(useUIStore.getState().agentFocusNonce).toBe(beforeNonce + 1)

    // Hover dock: Copy weft:// ref pushes toast
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    fireEvent.click(screen.getByTestId('hover-copy-ref-ast_img_1'))
    await waitFor(() => {
      expect(
        useUIStore.getState().toasts.some((toast) => toast.title.includes('weft://asset/ast_img_1')),
      ).toBe(true)
    })

    // Inline audio Play/Pause control exists on audio card
    expect(screen.getByTestId('audio-play-toggle-ast_aud_2')).toBeInTheDocument()
  })

  it('supports M14 LibraryBatchDock, full-window drag-drop ingest, Lightbox 1-5 rating & Space toggle, and AssetSimilarSection', async () => {
    const batchCalls: Array<Record<string, unknown>> = []
    const canvasPosts: Array<Record<string, unknown>> = []
    const canvasDeletes: string[] = []
    const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = []
    let ingestCount = 0

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/vault/assets:batch' && method === 'POST') {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        batchCalls.push(parsed)
        const ids = Array.isArray(parsed.asset_ids) ? parsed.asset_ids : []
        return new Response(
          JSON.stringify({
            updated: parsed.delete ? 0 : ids.length,
            deleted: parsed.delete ? ids.length : 0,
            change_id: 'chg_batch_1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/vault/assets:ingest' && method === 'POST') {
        ingestCount += 1
        return new Response(
          JSON.stringify({
            asset: {
              ...MOCK_ASSETS[0],
              id: `ast_drop_${ingestCount}`,
              title: `Dropped File ${ingestCount}`,
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets/ast_img_1/similar')) {
        return new Response(
          JSON.stringify({
            asset_id: 'ast_img_1',
            items: [
              { asset: MOCK_ASSETS[3], similarity_score: 0.89, reason: 'visual_phash' },
              { asset: MOCK_ASSETS[2], similarity_score: 0.64, reason: 'shared_tags' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets/') && method === 'PATCH') {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        patchCalls.push({ url, body: parsed })
        const found = MOCK_ASSETS.find((a) => url.includes(a.id)) ?? MOCK_ASSETS[0]
        return new Response(JSON.stringify({ ...found, ...parsed }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/canvas/nodes' && method === 'POST') {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        canvasPosts.push(parsed)
        return new Response(
          JSON.stringify({ id: `cn_${canvasPosts.length}`, ...parsed }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/canvas/nodes/') && method === 'DELETE') {
        canvasDeletes.push(url)
        return new Response(JSON.stringify({ deleted: url }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/vault/assets/') && method === 'GET' && !url.includes('/similar')) {
        const found = MOCK_ASSETS.find((a) => url.endsWith(`/${a.id}`)) ?? MOCK_ASSETS[0]
        return new Response(JSON.stringify(found), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({ items: MOCK_ASSETS, total: 4, query_ms: 0.11 }),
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
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('asset-tile-ast_img_1')).toBeInTheDocument()
    })

    // 1. Selecting 2 assets renders floating LibraryBatchDock offset above FloatingAgentBar
    act(() => {
      useUIStore.setState({ selectedAssetIds: ['ast_img_1', 'ast_aud_2'] })
    })
    await waitFor(() => {
      expect(screen.getByTestId('library-batch-dock')).toBeInTheDocument()
    })
    expect(screen.getByTestId('library-batch-dock')).toHaveAttribute('data-offset', 'above-agent')
    expect(screen.getByTestId('batch-dock-count')).toHaveTextContent('2 selected')

    // Batch Tag opaque popover
    fireEvent.click(screen.getByTestId('batch-dock-tag-btn'))
    const tagPop = screen.getByTestId('batch-dock-tag-popover')
    expect(tagPop.className).toContain('bg-[var(--bg-surface)]')
    fireEvent.change(screen.getByTestId('batch-dock-tag-input'), { target: { value: 'swiss' } })
    fireEvent.click(screen.getByTestId('batch-dock-tag-apply'))
    await waitFor(() => {
      expect(batchCalls.some((b) => Array.isArray(b.add_tags) && b.add_tags[0] === 'swiss')).toBe(
        true,
      )
    })

    // Batch Stage + Send to Spatial Canvas + Undo
    act(() => {
      useUIStore.setState({ selectedAssetIds: ['ast_img_1', 'ast_aud_2'] })
    })
    await waitFor(() => {
      expect(screen.getByTestId('batch-dock-stage-btn')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('batch-dock-stage-btn'))
    fireEvent.click(screen.getByTestId('batch-dock-stage-building'))
    await waitFor(() => {
      expect(batchCalls.some((b) => b.stage === 'building')).toBe(true)
    })

    act(() => {
      useUIStore.setState({ selectedAssetIds: ['ast_img_1', 'ast_aud_2'] })
    })
    await waitFor(() => {
      expect(screen.getByTestId('batch-dock-canvas-btn')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('batch-dock-canvas-btn'))
    await waitFor(() => {
      expect(canvasPosts).toHaveLength(2)
    })
    expect(canvasPosts[0]?.x).not.toBe(canvasPosts[1]?.x)

    // Undo restores canvas nodes via DELETE
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(canvasDeletes).toHaveLength(2)

    // Batch Delete 2-step confirmation
    act(() => {
      useUIStore.setState({ selectedAssetIds: ['ast_img_1', 'ast_aud_2'] })
    })
    await waitFor(() => {
      expect(screen.getByTestId('batch-dock-delete-btn')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('batch-dock-delete-btn'))
    expect(batchCalls.some((b) => b.delete === true)).toBe(false)
    fireEvent.click(screen.getByTestId('batch-dock-delete-btn'))
    await waitFor(() => {
      expect(batchCalls.some((b) => b.delete === true)).toBe(true)
    })

    // 2. Full-window drag-and-drop overlay & sequential file ingest
    const dragFile = new File(['hello'], 'poster.png', { type: 'image/png' })
    fireEvent.dragEnter(window, { dataTransfer: { types: ['Files'], files: [dragFile] } })
    expect(screen.getByTestId('library-drop-overlay')).toBeInTheDocument()
    fireEvent.drop(window, { dataTransfer: { types: ['Files'], files: [dragFile] } })
    await waitFor(() => {
      expect(ingestCount).toBe(1)
    })

    // 3. AssetSimilarSection in AssetInspector + click-to-select
    act(() => {
      useUIStore.setState({ selectedAssetId: 'ast_img_1', inspectorOpen: true, inspectorTab: 'details' })
    })
    await waitFor(() => {
      expect(screen.getByTestId('asset-similar-section')).toBeInTheDocument()
      expect(screen.getByTestId('similar-score-ast_web_4')).toHaveTextContent('89%')
      expect(screen.getByTestId('similar-reason-ast_web_4')).toHaveTextContent('Visual Match')
      expect(screen.getByTestId('similar-reason-ast_code_3')).toHaveTextContent('Shared Tags')
    })

    // 4. Space toggles AssetLightbox open -> 1-5 rating & ArrowRight stepping -> Space closes
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => {
      expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()
    })
    fireEvent.keyDown(window, { key: '4' })
    await waitFor(() => {
      expect(patchCalls.some((p) => p.url.includes('ast_img_1') && p.body.rating === 4)).toBe(true)
    })
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await waitFor(() => {
      expect(useUIStore.getState().selectedAssetId).toBe('ast_aud_2')
    })
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    await waitFor(() => {
      expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1')
    })
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => {
      expect(screen.queryByTestId('asset-lightbox')).not.toBeInTheDocument()
    })

    // Clicking similar asset selects it
    fireEvent.click(screen.getByTestId('similar-asset-ast_web_4'))
    expect(useUIStore.getState().selectedAssetId).toBe('ast_web_4')
  })
})
