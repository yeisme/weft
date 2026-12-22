import { readFileSync } from 'node:fs'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import JSZip from 'jszip'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setSessionToken } from '../../api/client'
import { PinnedSpacesGrid } from '../../app/PinnedSpacesGrid'
import { setStudioLocale } from '../../i18n'
import { galleryCraftCopy, translateGalleryCraft } from '../../i18n/galleryCraftCopy'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useLibraryZoomStore } from '../../state/libraryZoom'
import { useUIStore } from '../../state/ui'
import {
  extractFolderPreviewIds,
  FanningFolderCard,
  type CollectionWithPreviews,
} from './FanningFolderCard'
import { buildFolderTree } from './folderTree'
import { LibraryBatchDock } from './LibraryBatchDock'
import { LibrarySubfolderGrid } from './LibrarySubfolderGrid'
import { packSelectedAssets } from './packSelectedAssets'
import {
  computeMarqueeSelection,
  normalizeMarqueeRect,
  rectsIntersect,
} from './useMarqueeSelection'
import { VirtualAssetGrid } from './VirtualAssetGrid'

const fanningCss = readFileSync('src/features/vault/fanningFolder.css', 'utf8') as string
const NOW = '2026-12-18T00:00:00Z'

function makeAsset(id: string, title: string, mime = 'image/png'): AssetDTO {
  return {
    id,
    blob_sha256: `${id}_sha`,
    title,
    stage: 'curated',
    rating: 4,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'tag', value: 'atelier' }],
    blob: {
      sha256: `${id}_sha`,
      size: 4096,
      mime,
      media_kind: mime.startsWith('image/') ? 'image' : 'document',
      width: 1200,
      height: 800,
      created_at: NOW,
    },
    revision: 1,
    created_at: NOW,
    updated_at: NOW,
  }
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  }
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useLibraryZoomStore.setState({ tileSizePx: 220 })
  useUIStore.setState({
    theme: 'light',
    reducedMotion: false,
    selectedAssetId: null,
    selectedAssetIds: [],
    floatingComposerOpen: false,
    agentContextPrompt: null,
    agentFocusNonce: 0,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    daemonReadonly: false,
  })
  useUIStore.getState().clearToasts()
})

afterEach(() => {
  cleanup()
  setSessionToken(null)
  vi.restoreAllMocks()
})

describe('Gallery Craft i18n parity', () => {
  it('maintains 100% key parity between en and zh-CN and interpolates params', () => {
    const enKeys = Object.keys(galleryCraftCopy.en).sort()
    const zhKeys = Object.keys(galleryCraftCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(galleryCraftCopy.en[key as keyof typeof galleryCraftCopy.en].length).toBeGreaterThan(0)
      expect(galleryCraftCopy['zh-CN'][key as keyof typeof galleryCraftCopy.en].length).toBeGreaterThan(0)
    }
    expect(translateGalleryCraft('en', 'marquee.countMany', { count: 3 })).toBe('3 items')
    expect(translateGalleryCraft('zh-CN', 'marquee.countMany', { count: 3 })).toBe('3 项')
    expect(translateGalleryCraft('en', 'folder.dropHint', { name: 'Stills' })).toBe('Drop to file in Stills')
    expect(translateGalleryCraft('zh-CN', 'folder.dropHint', { name: '剧照' })).toBe('松手归档至 剧照')
  })
})

describe('Select & Pack Marquee Selection', () => {
  it('normalizes drag rects, tests intersection, and applies replace / Shift-add / Alt-subtract', () => {
    const r = normalizeMarqueeRect(220, 180, 40, 20)
    expect(r).toEqual({ left: 40, top: 20, width: 180, height: 160 })
    expect(rectsIntersect(r, { left: 100, top: 100, width: 50, height: 50 })).toBe(true)
    expect(rectsIntersect(r, { left: 260, top: 20, width: 40, height: 40 })).toBe(false)

    const order = ['a1', 'a2', 'a3', 'a4']
    expect(computeMarqueeSelection(['a1'], ['a3', 'a2'], order, 'replace')).toEqual(['a2', 'a3'])
    expect(computeMarqueeSelection(['a1'], ['a3'], order, 'add')).toEqual(['a1', 'a3'])
    expect(computeMarqueeSelection(['a1', 'a2', 'a3'], ['a2'], order, 'subtract')).toEqual(['a1', 'a3'])
  })

  it('draws marquee on empty space (>6px), shows cursor pill, supports Shift/Alt, and ignores tile drags', () => {
    const items = [
      makeAsset('a1', 'Swiss Poster 1'),
      makeAsset('a2', 'Swiss Poster 2'),
      makeAsset('a3', 'Swiss Poster 3'),
    ]
    let currentSelection: string[] = []
    const onMarqueeChange = vi.fn((ids: string[]) => {
      currentSelection = ids
    })

    const { rerender } = render(
      <VirtualAssetGrid
        items={items}
        viewMode="grid"
        selectedAssetId={null}
        selectedAssetIds={currentSelection}
        onSelectAsset={vi.fn()}
        onOpenAsset={vi.fn()}
        onToggleCheck={vi.fn()}
        onMarqueeSelectionChange={onMarqueeChange}
      />,
    )

    const canvas = screen.getByTestId('library-virtual-canvas')
    expect(screen.getByTestId('gallery-scroll-blur-scrim')).toHaveAttribute('data-progressive-blur-edge', 'top')
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 900, 600))
    const tile1 = screen.getByTestId('asset-tile-a1')
    const tile2 = screen.getByTestId('asset-tile-a2')
    const tile3 = screen.getByTestId('asset-tile-a3')
    vi.spyOn(tile1, 'getBoundingClientRect').mockReturnValue(makeRect(20, 20, 180, 180))
    vi.spyOn(tile2, 'getBoundingClientRect').mockReturnValue(makeRect(220, 20, 180, 180))
    vi.spyOn(tile3, 'getBoundingClientRect').mockReturnValue(makeRect(420, 20, 180, 180))

    // 1. Dragging from an AssetTile NEVER triggers marquee (protects asset drag-start).
    fireEvent.pointerDown(tile1, { button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(window, { clientX: 250, clientY: 160 })
    expect(screen.queryByTestId('marquee-selection-rect')).toBeNull()
    fireEvent.pointerUp(window, { clientX: 250, clientY: 160 })

    // 2. Small drag (<=6px) on empty canvas does NOT activate marquee.
    fireEvent.pointerDown(canvas, { button: 0, clientX: 5, clientY: 5 })
    fireEvent.pointerMove(window, { clientX: 9, clientY: 8 })
    expect(screen.queryByTestId('marquee-selection-rect')).toBeNull()
    fireEvent.pointerUp(window, { clientX: 9, clientY: 8 })

    // 3. Dragging >6px on empty space selects tile1 & tile2 with floating cursor pill.
    fireEvent.pointerDown(canvas, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(window, { clientX: 300, clientY: 180 })
    expect(screen.getByTestId('marquee-selection-rect')).toBeInTheDocument()
    const pill = screen.getByTestId('marquee-cursor-pill')
    expect(pill).toHaveAttribute('data-phase', 'dragging')
    expect(pill).toHaveTextContent('2 items')
    expect(currentSelection).toEqual(['a1', 'a2'])

    fireEvent.pointerUp(window, { clientX: 300, clientY: 180 })
    expect(screen.queryByTestId('marquee-selection-rect')).toBeNull()
    expect(screen.getByTestId('marquee-cursor-pill')).toHaveAttribute('data-phase', 'settling')

    // 4. Shift-add adds tile3 to existing [a1, a2].
    rerender(
      <VirtualAssetGrid
        items={items}
        viewMode="grid"
        selectedAssetId={null}
        selectedAssetIds={currentSelection}
        onSelectAsset={vi.fn()}
        onOpenAsset={vi.fn()}
        onToggleCheck={vi.fn()}
        onMarqueeSelectionChange={onMarqueeChange}
      />,
    )
    fireEvent.pointerDown(canvas, { button: 0, shiftKey: true, clientX: 410, clientY: 10 })
    fireEvent.pointerMove(window, { clientX: 520, clientY: 150 })
    expect(screen.getByTestId('marquee-cursor-pill')).toHaveTextContent('3 items')
    expect(currentSelection).toEqual(['a1', 'a2', 'a3'])
    fireEvent.pointerUp(window, { clientX: 520, clientY: 150 })

    // 5. Alt-subtract removes tile2 from [a1, a2, a3].
    rerender(
      <VirtualAssetGrid
        items={items}
        viewMode="grid"
        selectedAssetId={null}
        selectedAssetIds={currentSelection}
        onSelectAsset={vi.fn()}
        onOpenAsset={vi.fn()}
        onToggleCheck={vi.fn()}
        onMarqueeSelectionChange={onMarqueeChange}
      />,
    )
    fireEvent.pointerDown(canvas, { button: 0, altKey: true, clientX: 215, clientY: 10 })
    fireEvent.pointerMove(window, { clientX: 310, clientY: 120 })
    expect(currentSelection).toEqual(['a1', 'a3'])
    fireEvent.pointerUp(window, { clientX: 310, clientY: 120 })
  })
})

describe('Pack .zip & LibraryBatchDock', () => {
  it('sends session auth headers + same-origin credentials, bundles assets + manifest.json, and tracks failures', async () => {
    setSessionToken('wft_session_secret_123')
    const seenInits: Array<RequestInit | undefined> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seenInits.push(init)
      const url = String(input)
      if (url.includes('a2')) {
        return new Response(null, { status: 500 })
      }
      return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 })
    })

    const assets = [makeAsset('ast_001', 'Cover Shot'), makeAsset('ast_a2', 'Missing Binary')]
    const ratios: number[] = []
    const result = await packSelectedAssets(assets, {
      note: 'Editorial pack',
      fetcher: fetchMock as unknown as typeof fetch,
      onProgress: (p) => ratios.push(p.ratio),
    })

    expect(seenInits).toHaveLength(2)
    expect(seenInits[0]?.credentials).toBe('same-origin')
    expect(new Headers(seenInits[0]?.headers).get('X-Weft-Token')).toBe('wft_session_secret_123')
    expect(result.filename).toMatch(/^weft-pack-\d{8}-2items\.zip$/)
    expect(result.bundledCount).toBe(1)
    expect(result.failedCount).toBe(1)
    expect(result.totalCount).toBe(2)
    expect(ratios[ratios.length - 1]).toBe(1)

    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer())
    expect(zip.file('manifest.json')).toBeTruthy()
    expect(zip.file('index.md')).toBeTruthy()
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string')) as {
      count: number
      bundled_count: number
      items: Array<{ id: string; status: string }>
    }
    expect(manifest.count).toBe(2)
    expect(manifest.bundled_count).toBe(1)
    expect(manifest.items.find((i) => i.id === 'ast_001')?.status).toBe('bundled')
    expect(manifest.items.find((i) => i.id === 'ast_a2')?.status).toBe('metadata_only')
  })

  it('surfaces error toast (no silent empty download) when all binary fetches fail and warning toast on partial failure', async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:weft-test')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }))
    const qc = createStudioQueryClient()
    const assets = [makeAsset('ast_e1', 'Locked One'), makeAsset('ast_e2', 'Locked Two')]
    render(
      <QueryClientProvider client={qc}>
        <LibraryBatchDock
          selectedAssets={assets}
          onRunBatch={vi.fn().mockResolvedValue(undefined)}
          onClearSelection={vi.fn()}
        />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('batch-dock-zip-btn'))
    await waitFor(() => {
      expect(useUIStore.getState().toasts[0]?.tone).toBe('error')
    })
    expect(clickSpy).not.toHaveBeenCalled()

    // Partial failure (1 ok, 1 failing) downloads zip and warns user.
    useUIStore.getState().clearToasts()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('ast_e1')
        ? new Response(new Uint8Array([1, 2, 3]), { status: 200 })
        : new Response(null, { status: 404 }),
    )
    fireEvent.click(screen.getByTestId('batch-dock-zip-btn'))
    await waitFor(() => {
      expect(useUIStore.getState().toasts[0]?.tone).toBe('warning')
    })
    expect(clickSpy).toHaveBeenCalledTimes(1)
  })

  it('renders Pack .zip with progress ring and @Agent action inside LibraryBatchDock', async () => {
    const resolvers: Array<(r: Response) => void> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolvers.push(resolve)
        }),
    )
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:weft-test')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const qc = createStudioQueryClient()
    const assets = [makeAsset('ast_1', 'Poster One'), makeAsset('ast_2', 'Poster Two')]
    render(
      <QueryClientProvider client={qc}>
        <LibraryBatchDock
          selectedAssets={assets}
          onRunBatch={vi.fn().mockResolvedValue(undefined)}
          onClearSelection={vi.fn()}
        />
      </QueryClientProvider>,
    )

    // @Agent action hands off selected asset references to FloatingAgentBar.
    const agentBtn = screen.getByTestId('batch-dock-agent-btn')
    expect(agentBtn).toHaveTextContent('@Agent')
    fireEvent.click(agentBtn)
    expect(useUIStore.getState().floatingComposerOpen).toBe(true)
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://asset/ast_1')
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://asset/ast_2')

    // Pack .zip displays radial progress ring while bundling.
    const zipBtn = screen.getByTestId('batch-dock-zip-btn')
    expect(zipBtn).toHaveTextContent('Pack .zip')
    fireEvent.click(zipBtn)
    expect(screen.getByTestId('pack-progress-ring')).toBeInTheDocument()

    await waitFor(() => expect(resolvers.length).toBeGreaterThanOrEqual(1))
    await act(async () => {
      resolvers.shift()?.(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
    })
    await waitFor(() => expect(resolvers.length).toBeGreaterThanOrEqual(1))
    await act(async () => {
      resolvers.shift()?.(new Response(new Uint8Array([4, 5, 6]), { status: 200 }))
    })
    await waitFor(() => {
      expect(screen.queryByTestId('pack-progress-ring')).toBeNull()
    })
  })
})

describe('Interactive Fanning Folders', () => {
  it('extracts up to 3 preview_asset_ids safely and falls back gracefully when absent', () => {
    expect(
      extractFolderPreviewIds({
        id: 'c1',
        kind: 'folder',
        name: 'Posters',
        item_count: 4,
        preview_asset_ids: ['a1', 'a2', 'a3', 'a4'],
        revision: 1,
        created_at: NOW,
        updated_at: NOW,
      }),
    ).toEqual(['a1', 'a2', 'a3'])

    expect(
      extractFolderPreviewIds({
        id: 'c2',
        kind: 'folder',
        name: 'Empty',
        item_count: 0,
        revision: 1,
        created_at: NOW,
        updated_at: NOW,
      }),
    ).toEqual([])
  })

  it('renders 3 preview thumbnails, graceful empty-sheet fallback, drag-over hint, and obeys L1 anti-box-in-box', () => {
    const { rerender } = render(
      <FanningFolderCard
        testId="fan-card-full"
        name="Editorial Stills"
        subtitle="3 items"
        previewAssetIds={['ast_p1', 'ast_p2', 'ast_p3']}
      />,
    )

    const card = screen.getByTestId('fan-card-full')
    expect(screen.getByTestId('fanning-sheet-0')).toHaveAttribute('data-sheet-count', '3')
    expect(screen.getByTestId('fanning-sheet-1')).toHaveAttribute('data-sheet-count', '3')
    expect(screen.getByTestId('fanning-sheet-2')).toHaveAttribute('data-sheet-count', '3')

    // L1 Anti-Box-in-Box: descendants inside card MUST NOT carry border classes.
    const innerWithBorder = Array.from(card.querySelectorAll('*')).filter((el) =>
      /\bborder\b/.test(el.className || ''),
    )
    expect(innerWithBorder).toEqual([])

    // Broken image falls back gracefully when all fail -> empty sheets.
    const imgs = card.querySelectorAll('img')
    expect(imgs).toHaveLength(3)
    fireEvent.error(imgs[0])
    expect(card.querySelectorAll('img')).toHaveLength(2)

    // Drag-over widens flap and renders signal drop hint.
    rerender(
      <FanningFolderCard
        testId="fan-card-full"
        name="Editorial Stills"
        subtitle="0 items"
        previewAssetIds={[]}
        dropActive
      />,
    )
    expect(screen.getByTestId('fan-card-full')).toHaveAttribute('data-drop-active', 'true')
    expect(screen.getByTestId('fanning-blank-sheet-0')).toBeInTheDocument()
    expect(screen.getByTestId('fanning-folder-drop-hint')).toHaveTextContent('Drop to file in Editorial Stills')
  })

  it('enforces -8deg/0/+8deg fan geometry, drag-over flap widen, and prefers-reduced-motion 3D disable in CSS', () => {
    expect(fanningCss).toContain('--sheet-fan-rot: -8deg;')
    expect(fanningCss).toContain('--sheet-fan-rot: 0deg;')
    expect(fanningCss).toContain('--sheet-fan-rot: 8deg;')
    expect(fanningCss).toContain('rotateX(-12deg)')
    expect(fanningCss).toContain('rotateX(-22deg)')
    expect(fanningCss).toContain('@media (prefers-reduced-motion: reduce)')
    expect(fanningCss).toContain("data-reduced-motion='true'")
    expect(fanningCss).toContain('perspective: none;')
  })

  it('upgrades LibrarySubfolderGrid and PinnedSpacesGrid with FanningFolderCard', () => {
    const folders: CollectionWithPreviews[] = [
      {
        id: 'col_root',
        kind: 'folder',
        name: 'Archive',
        item_count: 5,
        preview_asset_ids: ['ast_1', 'ast_2'],
        revision: 1,
        created_at: NOW,
        updated_at: NOW,
      },
      {
        id: 'col_sub',
        kind: 'folder',
        name: 'Lookbook',
        parent_id: 'col_root',
        item_count: 3,
        preview_asset_ids: ['ast_1', 'ast_2', 'ast_3'],
        revision: 1,
        created_at: NOW,
        updated_at: NOW,
      },
    ]
    const forest = buildFolderTree(folders)
    const onOpen = vi.fn()
    render(
      <LibrarySubfolderGrid
        subfolders={[folders[1]]}
        forest={forest}
        readOnly={false}
        dropTarget="col_sub"
        onOpenFolder={onOpen}
        onEditFolder={vi.fn()}
        onDragStartFolder={vi.fn()}
        onDragEndFolder={vi.fn()}
        onDragOverFolder={vi.fn()}
        onDragLeaveFolder={vi.fn()}
        onDropFolder={vi.fn()}
      />,
    )
    const subCard = screen.getByTestId('folder-card-col_sub')
    expect(subCard).toHaveClass('weft-fan-card')
    expect(subCard).toHaveAttribute('data-drop-active', 'true')
    // No nested buttons: primary card button and rename action button must be siblings.
    expect(subCard.querySelectorAll('button button, [role="button"] button')).toHaveLength(0)
    expect(subCard.querySelectorAll('button')).toHaveLength(2)
    expect(screen.getByTestId('fanning-folder-drop-hint')).toHaveTextContent('Drop to file in Lookbook')
    fireEvent.click(subCard)
    expect(onOpen).toHaveBeenCalledWith('col_sub')

    cleanup()

    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.vaultCollectionsAll, { items: folders })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <PinnedSpacesGrid
            totalAssets={12}
            projectsCount={2}
            openTasksCount={4}
            monetizedCount={1}
            isAllActive
            isBuildActive={false}
            isTasksActive={false}
            isMonetizeActive={false}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const allCard = screen.getByTestId('pinned-space-card-all')
    expect(allCard).toHaveClass('weft-rail-tile', 'weft-fan-card', 'weft-fan-compact')
    expect(allCard).toHaveAttribute('aria-current', 'page')
    expect(allCard.querySelectorAll('img')).toHaveLength(3)
  })
})
