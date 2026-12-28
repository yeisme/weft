import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, CollectionDTO } from '../../api/types.gen'
import { setSessionToken } from '../../api/client'
import { setStudioLocale } from '../../i18n'
import { galleryCraftCopy, translateGalleryCraft } from '../../i18n/galleryCraftCopy'
import { createStudioQueryClient } from '../../state/queryClient'
import { useLibraryZoomStore } from '../../state/libraryZoom'
import { useUIStore } from '../../state/ui'
import { daemon, folder, renderAt } from '../../test/library'
import { useDragSession } from './dragSession'
import { SubfolderPockets } from './folders/SubfolderPockets'
import { LibraryBatchDock } from './LibraryBatchDock'
import { ObjectWall } from './objects/ObjectWall'
import { packSelectedAssets } from './packSelectedAssets'
import {
  computeMarqueeSelection,
  normalizeMarqueeRect,
  rectsIntersect,
} from './useMarqueeSelection'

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
  useDragSession.setState({ now: null })
})

afterEach(() => {
  cleanup()
  setSessionToken(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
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

  it('draws a frame from empty space only, counts at the pointer, and adds with ⇧ or takes away with ⌥', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    const items = [makeAsset('a1', 'Swiss Poster 1'), makeAsset('a2', 'Swiss Poster 2'), makeAsset('a3', 'Swiss Poster 3')]
    function Wall() {
      const picked = useUIStore((state) => state.selectedAssetIds)
      return <ObjectWall items={items} selectedAssetId={null} selectedAssetIds={picked} onSelectAsset={vi.fn()} onOpenAsset={vi.fn()} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />
    }
    render(<Wall />)
    const picked = () => useUIStore.getState().selectedAssetIds

    const canvas = screen.getByTestId('library-virtual-canvas')
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 900, 600))
    const [tile1, tile2, tile3] = ['a1', 'a2', 'a3'].map((id) => screen.getByTestId(`asset-tile-${id}`))
    vi.spyOn(tile1, 'getBoundingClientRect').mockReturnValue(makeRect(20, 20, 180, 180))
    vi.spyOn(tile2, 'getBoundingClientRect').mockReturnValue(makeRect(220, 20, 180, 180))
    vi.spyOn(tile3, 'getBoundingClientRect').mockReturnValue(makeRect(420, 20, 180, 180))
    const drag = (from: [number, number], to: [number, number], keys: { shiftKey?: boolean; altKey?: boolean } = {}, start: Element = canvas) => {
      fireEvent.pointerDown(start, { button: 0, clientX: from[0], clientY: from[1], ...keys })
      fireEvent.pointerMove(window, { clientX: to[0], clientY: to[1] })
    }
    const release = (at: [number, number]) => fireEvent.pointerUp(window, { clientX: at[0], clientY: at[1] })

    // Dragging from a tile carries the asset, it does not draw a frame.
    drag([50, 50], [250, 160], {}, tile1)
    expect(screen.queryByTestId('marquee-selection-rect')).toBeNull()
    release([250, 160])

    // A small slip of the hand is not a frame either.
    drag([5, 5], [9, 8])
    expect(screen.queryByTestId('marquee-selection-rect')).toBeNull()
    release([9, 8])

    drag([10, 10], [300, 180])
    expect(screen.getByTestId('marquee-selection-rect')).toBeInTheDocument()
    expect(screen.getByTestId('marquee-cursor-pill')).toHaveTextContent('2 items')
    expect(picked()).toEqual(['a1', 'a2'])
    release([300, 180])
    expect(screen.queryByTestId('marquee-selection-rect')).toBeNull()

    drag([410, 10], [520, 150], { shiftKey: true })
    expect(screen.getByTestId('marquee-cursor-pill')).toHaveTextContent('3 items')
    expect(picked()).toEqual(['a1', 'a2', 'a3'])
    release([520, 150])

    drag([215, 10], [310, 120], { altKey: true })
    expect(picked()).toEqual(['a1', 'a3'])
    release([310, 120])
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
        <LibraryBatchDock selectedAssets={assets} onClearSelection={vi.fn()} />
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

  it('hands the picked ones to the Agent, and shows how far packing them has got', async () => {
    const resolvers: Array<(r: Response) => void> = []
    // Only the files themselves are held back, the lists the bar reads are answered at once.
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      String(input).includes('/content')
        ? new Promise<Response>((resolve) => { resolvers.push(resolve) })
        : Promise.resolve(Response.json({ items: [] })),
    )
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:weft-test')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const qc = createStudioQueryClient()
    const assets = [makeAsset('ast_1', 'Poster One'), makeAsset('ast_2', 'Poster Two')]
    render(
      <QueryClientProvider client={qc}>
        <LibraryBatchDock selectedAssets={assets} onClearSelection={vi.fn()} />
      </QueryClientProvider>,
    )

    // The sign for the Agent hands every picked one over to it.
    fireEvent.click(screen.getByRole('button', { name: 'Send 2 selected items to Agent' }))
    expect(useUIStore.getState().floatingComposerOpen).toBe(true)
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://asset/ast_1')
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://asset/ast_2')

    // Pack .zip displays radial progress ring while bundling.
    fireEvent.click(screen.getByRole('button', { name: 'Pack .zip' }))
    expect(screen.getByTestId('pack-progress-ring')).toBeInTheDocument()
    expect(screen.getByTestId('batch-dock-zip-btn')).toBeDisabled()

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

describe('the folders inside a folder', () => {
  const folders: CollectionDTO[] = [
    folder('col_root', 'Archive'),
    folder('col_sub', 'Lookbook', { parent_id: 'col_root', item_count: 3, preview_asset_ids: ['ast_1', 'ast_2', 'ast_3', 'ast_4'] }),
    folder('col_bare', 'Loose', { parent_id: 'col_root' }),
  ]
  const show = () => {
    daemon({ folders })
    renderAt('/library?folder=col_root', <SubfolderPockets parentId="col_root" folders={folders} readOnly={false} />)
    return screen.getByTestId('folder-card-col_sub')
  }
  const address = () => screen.getByTestId('address').textContent

  it('show three prints at the most, and leave out one that will not load', () => {
    const pocket = show()
    expect(pocket.querySelectorAll('img')).toHaveLength(3)
    fireEvent.error(pocket.querySelectorAll('img')[0])
    // The fourth moves up in its place.
    expect([...pocket.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([expect.stringContaining('ast_2'), expect.stringContaining('ast_3'), expect.stringContaining('ast_4')])
    expect(screen.getByTestId('folder-card-col_bare').querySelectorAll('img')).toHaveLength(0)
  })

  it.each([
    ['a press', (pocket: HTMLElement) => fireEvent.click(pocket)],
    ['Enter', (pocket: HTMLElement) => fireEvent.keyDown(pocket, { key: 'Enter' })],
    ['Space', (pocket: HTMLElement) => fireEvent.keyDown(pocket, { key: ' ' })],
  ] as const)('open with %s', (_how, open) => {
    const pocket = show()
    expect(pocket).toHaveAttribute('tabindex', '0')
    expect(within(pocket).queryAllByRole('button')).toHaveLength(0)
    open(pocket)
    expect(address()).toBe('/library?folder=col_sub')
  })

  it('show that they would take assets that are dragged over them', async () => {
    const pocket = show()
    act(() => useDragSession.setState({ now: { kind: 'assets', assetIds: ['ast_9'], folderIds: [] } }))
    // A drag over that is taken is one the browser is told to allow.
    expect(fireEvent.dragOver(pocket, { dataTransfer: {} })).toBe(false)
    expect(pocket).toHaveAttribute('data-over', 'true')
    fireEvent.dragLeave(pocket)
    expect(pocket).not.toHaveAttribute('data-over')
  })

  it('have a menu of their own, about the folder under the pointer', () => {
    const pocket = show()
    fireEvent.contextMenu(pocket)
    const menu = within(screen.getByTestId('folder-card-menu'))
    fireEvent.click(menu.getByRole('menuitem', { name: 'Open' }))
    expect(address()).toBe('/library?folder=col_sub')
  })
})
