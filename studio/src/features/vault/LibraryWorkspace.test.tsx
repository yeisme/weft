import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { TILE_SIZE_DEFAULT, useLibraryZoomStore } from '../../state/libraryZoom'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { host } from '../../host'
import { daemon, json, renderAt } from '../../test/library'
import type { AssetDTO } from '../../api/types.gen'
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
    toasts: [],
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

  const assets = MOCK_ASSETS as unknown as AssetDTO[]
  const library = (at = '/library') => renderAt(at, <StudioRoutes />, createStudioQueryClient())
  const press = (key: string, more: Record<string, boolean> = {}) => fireEvent.keyDown(window, { key, ...more })

  it('shows the shell with the side bar, the wall and the details, and the predicates of the address as chips', async () => {
    daemon({
      assets,
      facets: { total: 4, by_media_kind: { image: 1, audio: 1, document: 2 }, tags: [{ value: 'ui', count: 1 }], top_colors: ['#6AA68D'] },
    })
    library('/library?q=tag:ui+-tag:archive')

    expect(screen.getByTestId('weft-shell')).toBeInTheDocument()
    expect(screen.getByTestId('left-rail')).toBeInTheDocument()
    expect(screen.getByTestId('top-query-bar')).toBeInTheDocument()
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
    // The search capsule at the top stays free of chips, they stand above the wall.
    expect(within(screen.getByTestId('top-query-bar')).queryByTestId('query-token-tag')).toBeNull()

    await waitFor(() => {
      expect(screen.getByTestId('library-active-filter-bar')).toBeInTheDocument()
      expect(screen.getAllByTestId('query-token-tag')).toHaveLength(2)
      for (const item of assets) expect(screen.getByTestId(`asset-tile-${item.id}`)).toBeInTheDocument()
      expect(within(screen.getByTestId('asset-tile-ast_web_4')).getByText('sooty.app')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('toggle-filter-strip'))
    expect(screen.getByTestId('library-filter-popover')).toHaveAttribute('role', 'dialog')
    fireEvent.click(screen.getByTestId('top-capture-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('capture-tab-local')).toBeInTheDocument()
      expect(screen.getByTestId('capture-tab-url')).toBeInTheDocument()
      expect(screen.getByTestId('capture-tab-thought')).toBeInTheDocument()
    })
  })

  it('welcomes somebody with an empty library and puts a few examples in it on request', async () => {
    const library_: AssetDTO[] = []
    const api = daemon({
      assets: library_,
      answer: ({ url }) => {
        if (url !== '/api/v1/vault/starter:seed') return undefined
        library_.push(...assets)
        return json({ seeded: true, asset_count: 4, project_count: 2 })
      },
    })
    library()

    expect(await screen.findByTestId('library-welcome-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('welcome-capture-btn')).toBeInTheDocument()
    expect(screen.getByTestId('welcome-import-pack-btn')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('welcome-seed-btn'))

    expect(await screen.findByTestId('asset-tile-ast_img_1')).toBeInTheDocument()
    expect(api.writes().map((call) => `${call.method} ${call.url}`)).toEqual(['POST /api/v1/vault/starter:seed'])
  })

  it('walks with the arrows, rates with a digit, looks with Space and takes the rating back with ⌘Z', async () => {
    const api = daemon({
      assets,
      answer: ({ url }) => {
        if (url === '/api/v1/vault/assets:batch') return json({ updated: 1, deleted: 0, change_id: 'chg_rate' })
        if (url.startsWith('/api/v1/changes:')) return json({ change_id: 'chg_rate', restored_count: 1 })
        return undefined
      },
    })
    library()
    await screen.findByTestId('asset-tile-ast_img_1')

    // A key that the right side bar has used must not move the selection of the wall.
    const resizer = screen.getByTestId('right-drawer-resizer')
    const width = useUIStore.getState().rightDrawerWidth
    fireEvent.keyDown(resizer, { key: 'ArrowLeft' })
    expect(useUIStore.getState().rightDrawerWidth).toBeGreaterThan(width)
    fireEvent.keyDown(screen.getByTestId('right-inspector'), { key: 'j' })
    expect(useUIStore.getState().selectedAssetId).toBeNull()
    fireEvent.keyDown(resizer, { key: 'ArrowRight' })

    press('ArrowRight')
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1')
    press('ArrowRight')
    expect(useUIStore.getState().selectedAssetId).toBe('ast_aud_2')

    press('5')
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/assets:batch', body: { asset_ids: ['ast_aud_2'], rating: 5 } }]))
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))

    press(' ')
    expect(await screen.findByTestId('asset-lightbox')).toBeInTheDocument()
    press('Escape')
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).not.toBeInTheDocument())

    press('z', { metaKey: true })
    await waitFor(() => expect(api.writes().at(-1)).toMatchObject({ url: '/api/v1/changes:undo', body: { change_id: 'chg_rate' } }))
    // With nothing left of its own, ⌘Z takes back what the server changed last.
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(0))
    const before = api.writes().length
    press('z', { metaKey: true })
    await waitFor(() => expect(api.writes()).toHaveLength(before + 1))
    expect(api.writes().at(-1)).toMatchObject({ url: '/api/v1/changes:undo' })
    expect(api.writes().at(-1)!.body?.change_id).toBeUndefined()

    press('/')
    expect(document.activeElement).toBe(screen.getByTestId('sooty-query-input'))
  })

  it('has a menu under the pointer that knows where a link came from, and Escape closes it', async () => {
    daemon({ assets })
    const visit = vi.spyOn(host, 'openExternal').mockResolvedValue(undefined)
    library()
    await screen.findByTestId('asset-tile-ast_img_1')

    fireEvent.contextMenu(screen.getByTestId('asset-tile-ast_web_4'), { clientX: 240, clientY: 180 })
    const menu = within(screen.getByTestId('asset-context-menu'))
    fireEvent.click(menu.getByRole('menuitem', { name: 'Open the page' }))
    expect(visit).toHaveBeenCalledWith('https://sooty.app/help/search/')

    fireEvent.contextMenu(screen.getByTestId('asset-tile-ast_img_1'), { clientX: 40, clientY: 60 })
    expect(screen.getByTestId('asset-context-menu')).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Open the page' })).toBeNull()
    press('Escape')
    expect(screen.queryByTestId('asset-context-menu')).toBeNull()
  })

  it('keeps the Agent and a sound within reach on the tile itself, without picking anything else', async () => {
    daemon({ assets })
    library()
    const tile = within(await screen.findByTestId('asset-tile-ast_aud_2'))

    const play = tile.getByRole('button', { name: 'Play audio' })
    fireEvent.click(play)
    expect(useAudioPlayerStore.getState().currentTrack()?.asset_id).toBe('ast_aud_2')
    expect(await tile.findByRole('button', { name: 'Pause audio' })).toHaveAttribute('aria-pressed', 'true')
    expect(useUIStore.getState().selectedAssetId).toBeNull()

    const nonce = useUIStore.getState().agentFocusNonce
    fireEvent.click(tile.getByRole('button', { name: 'Send to Agent' }))
    expect(useUIStore.getState()).toMatchObject({ selectedAssetId: 'ast_aud_2', floatingComposerOpen: true, agentFocusNonce: nonce + 1 })
    useAudioPlayerStore.getState().stopAndClear()
  })

  it('rates, moves on a stage and copies from the menu of one tile', async () => {
    const api = daemon({
      assets,
      answer: ({ url, method, body }) => {
        if (url === '/api/v1/vault/assets:batch') return json({ updated: 1, deleted: 0, change_id: 'chg_rate' })
        if (url.startsWith('/api/v1/vault/assets/') && method === 'PATCH') return json({ ...assets[1], ...body })
        return undefined
      },
    })
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    library()
    const tile = within(await screen.findByTestId('asset-tile-ast_web_4'))
    const menu = () => {
      fireEvent.click(tile.getByRole('button', { name: 'More actions' }))
      return within(screen.getByTestId('asset-context-menu'))
    }

    fireEvent.click(menu().getByRole('button', { name: 'Rate 3 stars' }))
    await waitFor(() => expect(api.writes().at(-1)).toMatchObject({ url: '/api/v1/vault/assets:batch', body: { asset_ids: ['ast_web_4'], rating: 3 } }))

    fireEvent.click(menu().getByRole('menuitem', { name: 'Mark as Building' }))
    await waitFor(() => expect(api.writes().at(-1)).toMatchObject({ method: 'PATCH', url: '/api/v1/vault/assets/ast_web_4', body: { stage: 'building' } }))
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(2))

    fireEvent.click(menu().getByRole('menuitem', { name: /^Copy/ }))
    await waitFor(() => expect(copy).toHaveBeenCalledWith('https://sooty.app/help/search/'))
  })

  it('makes the pictures of the wall larger and smaller from the view options', async () => {
    daemon({ assets })
    library()
    const width = () => parseFloat(screen.getByTestId('asset-tile-ast_img_1').style.width)
    await screen.findByTestId('asset-tile-ast_img_1')
    const before = width()

    fireEvent.click(screen.getByTestId('top-display-btn'))
    fireEvent.change(screen.getByRole('slider', { name: /size/i }), { target: { value: '400' } })
    await waitFor(() => expect(width()).toBeGreaterThan(before))
    fireEvent.change(screen.getByRole('slider', { name: /size/i }), { target: { value: '128' } })
    await waitFor(() => expect(width()).toBeLessThan(before))
  })

  it('works on two ticked things at once: tags, status, the canvas and the trash, then takes files that are dropped', async () => {
    let nodes = 0
    const api = daemon({
      assets,
      answer: ({ url, method, body }) => {
        if (url === '/api/v1/vault/assets:batch') return json({ updated: 2, deleted: 0, change_id: 'chg_batch' })
        if (url === '/api/v1/vault/trash' && method === 'POST') return json({ change_id: 'chg_trash', asset_ids: body.asset_ids, folder_ids: [], kept_assets: 0 })
        if (url === '/api/v1/canvas/nodes' && method === 'POST') return json({ id: `cn_${++nodes}`, ...body }, 201)
        if (url.startsWith('/api/v1/canvas/nodes/') && method === 'DELETE') return json({ deleted: url })
        if (url === '/api/v1/vault/assets:ingest') return json({ asset: { ...assets[0], id: 'ast_drop', title: 'Dropped File' } }, 201)
        return undefined
      },
    })
    library()
    await screen.findByTestId('asset-tile-ast_img_1')
    const pickTwo = async () => {
      act(() => { useUIStore.setState({ selectedAssetIds: ['ast_img_1', 'ast_aud_2'] }) })
      return screen.findByTestId('library-batch-dock')
    }
    const dock = await pickTwo()
    // It keeps clear of the Agent's box below.
    expect(dock).toHaveAttribute('data-offset', 'above-agent')
    expect(screen.getByTestId('batch-dock-count')).toHaveTextContent('2 selected')

    fireEvent.click(screen.getByTestId('batch-dock-tag-btn'))
    const field = screen.getByRole('combobox', { name: 'Add tags' })
    fireEvent.change(field, { target: { value: 'swiss' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(api.writes().at(-1)?.body).toEqual({ asset_ids: ['ast_img_1', 'ast_aud_2'], add_tags: ['swiss'] }))
    press('Escape')

    await pickTwo()
    fireEvent.click(screen.getByTestId('batch-dock-stage-btn'))
    fireEvent.click(screen.getByTestId('batch-dock-stage-building'))
    await waitFor(() => expect(api.writes().at(-1)?.body).toEqual({ asset_ids: ['ast_img_1', 'ast_aud_2'], stage: 'building' }))

    await pickTwo()
    fireEvent.click(screen.getByTestId('batch-dock-canvas-btn'))
    await waitFor(() => expect(api.writes().filter((call) => call.url === '/api/v1/canvas/nodes')).toHaveLength(2))
    const [left, right] = api.writes().filter((call) => call.url === '/api/v1/canvas/nodes')
    expect(left.body.x).not.toBe(right.body.x)
    await waitFor(() => expect(useUndoStore.getState().past.at(-1)?.scope).not.toBe('vault'))
    await act(async () => { await useUndoStore.getState().undo() })
    expect(api.writes().filter((call) => call.method === 'DELETE')).toHaveLength(2)

    await pickTwo()
    fireEvent.click(screen.getByTestId('batch-dock-delete-btn'))
    await waitFor(() => expect(api.writes().at(-1)).toEqual({ method: 'POST', url: '/api/v1/vault/trash', body: { asset_ids: ['ast_img_1', 'ast_aud_2'] } }))

    const file = new File(['hello'], 'poster.png', { type: 'image/png' })
    fireEvent.dragEnter(window, { dataTransfer: { types: ['Files'], files: [file] } })
    expect(screen.getByTestId('library-drop-overlay')).toBeInTheDocument()
    fireEvent.drop(window, { dataTransfer: { types: ['Files'], files: [file] } })
    await waitFor(() => expect(api.writes().filter((call) => call.url === '/api/v1/vault/assets:ingest')).toHaveLength(1))
  })

  it('shows what is like the picked one, and looks, rates and steps along in Quick Look', async () => {
    const api = daemon({
      assets,
      answer: ({ url, method, body }) => {
        if (url.startsWith('/api/v1/vault/assets/ast_img_1/similar')) {
          return json({ asset_id: 'ast_img_1', items: [{ asset: assets[3], similarity_score: 0.89, reason: 'visual_phash' }, { asset: assets[2], similarity_score: 0.64, reason: 'shared_tags' }] })
        }
        if (url.startsWith('/api/v1/vault/assets/') && method === 'PATCH') return json({ ...assets[0], ...body })
        return undefined
      },
    })
    library()
    await screen.findByTestId('asset-tile-ast_img_1')

    act(() => { useUIStore.setState({ selectedAssetId: 'ast_img_1', inspectorOpen: true, inspectorTab: 'details' }) })
    await waitFor(() => {
      expect(screen.getByTestId('asset-similar-section')).toBeInTheDocument()
      expect(screen.getByTestId('similar-score-ast_web_4')).toHaveTextContent('89%')
      expect(screen.getByTestId('similar-reason-ast_web_4')).toHaveTextContent('Visual Match')
      expect(screen.getByTestId('similar-reason-ast_code_3')).toHaveTextContent('Shared Tags')
    })

    press(' ')
    expect(await screen.findByTestId('asset-lightbox')).toBeInTheDocument()
    press('4')
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/v1/vault/assets/ast_img_1', body: { rating: 4 } }]))
    press('ArrowRight')
    await waitFor(() => expect(useUIStore.getState().selectedAssetId).toBe('ast_aud_2'))
    press('ArrowLeft')
    await waitFor(() => expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1'))
    press(' ')
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).not.toBeInTheDocument())

    fireEvent.click(await screen.findByTestId('similar-asset-ast_web_4'))
    expect(useUIStore.getState().selectedAssetId).toBe('ast_web_4')
  })
})
