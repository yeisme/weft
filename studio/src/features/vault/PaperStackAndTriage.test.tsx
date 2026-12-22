import { readFileSync } from 'node:fs'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, CollectionDTO } from '../../api/types.gen'
import { LeftRailGroups } from '../../app/LeftRailGroups'
import {
  createSpringPointerState,
  isSpringSettled,
  MAX_PAPER_TILT_DEG,
  stepSpringPointer,
} from '../../components/ui/useSpringPointer'
import { setStudioLocale } from '../../i18n'
import { galleryCraftCopy } from '../../i18n/galleryCraftCopy'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { attachDragStackGhost, endPaperDragSession, setPaperDragTargetActive } from './DragStackGhost'
import { InboxTriageModal } from './InboxTriageModal'
import { LibraryWorkspaceBar } from './LibraryWorkspaceBar'
import { PaperDragOverlay } from './PaperDragOverlay'
import {
  filterUnfiledSparkAssets,
  isUnfiledSparkAsset,
  OPEN_INBOX_TRIAGE_EVENT,
} from './TriageCardDeck'

const paperDragCss = readFileSync('src/features/vault/paperDrag.css', 'utf8') as string
const triageDeckCss = readFileSync('src/features/vault/triageDeck.css', 'utf8') as string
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

describe('Unfiled Inbox Triage Deck', () => {
  it('filters strictly unfiled sparks and maintains bilingual copy parity', () => {
    const enKeys = Object.keys(galleryCraftCopy.en).sort()
    const zhKeys = Object.keys(galleryCraftCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)

    const unfiledSpark = makeAsset('u1', 'Fresh Spark', { stage: 'spark', collection_ids: [] })
    const filedSpark = makeAsset('u2', 'Filed Spark', { stage: 'spark', collection_ids: ['col_brand'] })
    const curatedUnfiled = makeAsset('u3', 'Curated', { stage: 'curated', collection_ids: [] })

    expect(isUnfiledSparkAsset(unfiledSpark)).toBe(true)
    expect(isUnfiledSparkAsset(filedSpark)).toBe(false)
    expect(isUnfiledSparkAsset(curatedUnfiled)).toBe(false)
    expect(filterUnfiledSparkAssets([unfiledSpark, filedSpark, curatedUnfiled]).map((a) => a.id)).toEqual(['u1'])
  })

  it('shows unfiled triage entry triggers in LibraryWorkspaceBar and LeftRailGroups', () => {
    const onOpenTriage = vi.fn()
    const qc = createStudioQueryClient()
    const unfiled = [makeAsset('s1', 'Spark One'), makeAsset('s2', 'Spark Two')]
    qc.setQueryData(queryKeys.vaultAssetsAll, { items: unfiled, total: 2 })
    qc.setQueryData(queryKeys.vaultFacets, { total: 2, top_colors: [], by_stage: { spark: 2 } })

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <LibraryWorkspaceBar
            items={unfiled}
            query=""
            viewMode="justified"
            onChangeQuery={vi.fn()}
            onChangeViewMode={vi.fn()}
            frameless={false}
            onToggleFrameless={vi.fn()}
            kbdHintOpen={false}
            onToggleKbdHint={vi.fn()}
            unfiledCount={2}
            onOpenTriage={onOpenTriage}
          />
          <LeftRailGroups
            facets={{ total: 2, untagged_count: 2, by_stage: { spark: 2 }, by_media_kind: {}, by_source_type: {}, by_aspect: {}, by_qa: {}, tags: [], top_colors: [], smart_folder_counts: {} }}
            smartFolders={[]}
            folders={FOLDERS}
            activeTopicsCount={0}
            urlParams={{}}
            daemonReadonly={false}
            openSections={{ workspace: true, types: false, smart: false, creator: false, folders: false }}
            onToggleSection={vi.fn()}
            onOpenSmartFolderModal={vi.fn()}
            onOpenContextMenu={vi.fn()}
            onFolderDrop={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('library-triage-count')).toHaveTextContent('2')
    fireEvent.click(screen.getByTestId('library-triage-trigger'))
    expect(onOpenTriage).toHaveBeenCalledTimes(1)

    const eventSpy = vi.fn()
    window.addEventListener(OPEN_INBOX_TRIAGE_EVENT, eventSpy)
    fireEvent.click(screen.getByTestId('left-rail-triage-btn'))
    expect(eventSpy).toHaveBeenCalledTimes(1)
    window.removeEventListener(OPEN_INBOX_TRIAGE_EVENT, eventSpy)
  })

  it('completes keyboard-first triage (1-5 rate, T tag, Space curate, F folder, S skip, Backspace trash -> Inbox Zero, Cmd+Z undo)', async () => {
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
      return Response.json({ items: [] })
    })

    const qc = createStudioQueryClient()
    const onMutated = vi.fn()
    const onClose = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <InboxTriageModal
          open
          initialAssets={assets}
          folders={FOLDERS}
          onMutated={onMutated}
          onClose={onClose}
        />
      </QueryClientProvider>,
    )

    // Stack renders front card + 2 peeking cards behind
    expect(screen.getByTestId('triage-active-card-t1')).toBeInTheDocument()
    expect(screen.getByTestId('triage-behind-card-1')).toBeInTheDocument()
    expect(screen.getByTestId('triage-behind-card-2')).toBeInTheDocument()
    expect(screen.getByTestId('triage-progress-ring')).toHaveAttribute('data-done', '0')

    // 1. Key '5' rates t1 to 5 stars
    fireEvent.keyDown(window, { key: '5' })
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/t1') && (c.body as { rating?: number })?.rating === 5)).toBe(true)
      expect(screen.getByTestId('triage-rate-5')).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByTestId('triage-tag-btn')).toBeEnabled()
    })

    // 2. Key 'T' opens inline tag picker -> add #swiss (Escape closes picker without closing modal)
    fireEvent.keyDown(window, { key: 't' })
    const tagInput = screen.getByTestId('triage-tag-input')
    fireEvent.change(tagInput, { target: { value: 'swiss' } })
    fireEvent.submit(screen.getByTestId('triage-tag-picker'))
    await waitFor(() => {
      expect(screen.getByTestId('triage-card-tags')).toHaveTextContent('#swiss')
    })

    // 3. Key 'Space' curates t1 and advances to t2
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => {
      expect(screen.getByTestId('triage-active-card-t2')).toBeInTheDocument()
    })
    expect(calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/t1') && (c.body as { stage?: string })?.stage === 'curated')).toBe(true)

    // 4. Key 'F' opens folder picker -> filter 'Typo' + Enter files t2 into Typography and advances to t3
    fireEvent.keyDown(window, { key: 'f' })
    const folderInput = screen.getByTestId('triage-folder-search')
    fireEvent.change(folderInput, { target: { value: 'Typo' } })
    fireEvent.keyDown(folderInput, { key: 'Enter' })
    await waitFor(() => {
      expect(screen.getByTestId('triage-active-card-t3')).toBeInTheDocument()
      expect(screen.getByTestId('triage-skip-btn')).toBeEnabled()
    })
    expect(calls.some((c) => c.method === 'POST' && c.url.includes('/collections/col_type/items'))).toBe(true)

    // 5. Key 'S' skips t3 and advances to t4
    fireEvent.keyDown(window, { key: 's' })
    await waitFor(() => {
      expect(screen.getByTestId('triage-active-card-t4')).toBeInTheDocument()
    })

    // 6. Key 'Backspace' soft-deletes t4 and reaches calm Inbox Zero state
    fireEvent.keyDown(window, { key: 'Backspace' })
    await waitFor(() => {
      expect(screen.getByTestId('triage-inbox-zero')).toBeInTheDocument()
    })
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('/t4'))).toBe(true)
    expect(screen.getByTestId('triage-progress-ring')).toHaveAttribute('data-done', '4')
    expect(screen.getByTestId('triage-zero-summary')).toHaveTextContent('1 curated · 1 filed · 1 skipped · 1 trashed')

    // 7. Cmd+Z restores trashed card t4 via /trash:restore and brings it right back to the deck
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(screen.getByTestId('triage-active-card-t4')).toBeInTheDocument()
    })
    expect(calls.some((c) => c.method === 'POST' && c.url.includes('/vault/trash:restore'))).toBe(true)
    expect(onClose).not.toHaveBeenCalled()

    // Reduced-motion CSS rules present
    expect(triageDeckCss).toContain('@media (prefers-reduced-motion: reduce)')
    expect(triageDeckCss).toContain("data-reduced-motion='true'")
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
        <InboxTriageModal open initialAssets={[u1, u2]} folders={FOLDERS} onMutated={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>,
    )

    // 1. Curate u1 (sends W/"1", server bumps to W/"2") -> Undo u1 (server bumps to W/"3") -> Re-curate u1 (must send W/"3", NOT W/"1")
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => expect(screen.getByTestId('triage-active-card-u2')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => expect(screen.getByTestId('triage-active-card-u1')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => expect(screen.getByTestId('triage-active-card-u2')).toBeInTheDocument())

    const u1Patches = patchHeaders.filter((h) => h.url.endsWith('/u1'))
    expect(u1Patches.map((h) => h.ifMatch)).toEqual(['W/"1"', null, 'W/"3"'])

    // 2. Trash u2 -> Undo u2 (clears stale W/"1") -> Re-curate u2 (must NOT send stale W/"1")
    fireEvent.keyDown(window, { key: 'Backspace' })
    await waitFor(() => expect(screen.getByTestId('triage-inbox-zero')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => expect(screen.getByTestId('triage-active-card-u2')).toBeInTheDocument())
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => expect(screen.getByTestId('triage-inbox-zero')).toBeInTheDocument())

    const u2Patches = patchHeaders.filter((h) => h.url.endsWith('/u2'))
    expect(u2Patches).toHaveLength(1)
    expect(u2Patches[0]?.ifMatch).toBeNull()
  })
})
