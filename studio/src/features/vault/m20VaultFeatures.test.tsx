import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import JSZip from 'jszip'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useLibraryZoomStore } from '../../state/libraryZoom'
import { useUIStore } from '../../state/ui'
import { AssetInspectorSpecCard } from './AssetInspectorSpecCard'
import { AssetShareQrModal } from './AssetShareQrModal'
import { AssetSimilarSection } from './AssetSimilarSection'
import { buildVaultExportZip } from './batchExportZip'
import { LibraryStatsStrip } from './LibraryStatsStrip'
import { LibraryToolbarControls, VaultKeyboardHintBar } from './LibraryToolbarControls'
import { QuickCaptureModal } from './QuickCaptureModal'
import { SmartFolderRuleBuilder } from './SmartFolderRuleBuilder'
import { useLibraryKeyboard } from './useLibraryKeyboard'
import { WelcomePinnedSpaces } from './WelcomePinnedSpaces'

function makeAsset(overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id: 'ast_m20_1',
    blob_sha256: 'abcdef1234567890abcdef1234567890',
    title: 'Swiss Editorial Cover',
    stage: 'curated',
    rating: 4,
    source_type: 'local',
    rights: 'user-private',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'user', value: 'editorial' }],
    blob: {
      sha256: 'abcdef1234567890abcdef1234567890',
      size: 2 * 1024 * 1024,
      mime: 'image/png',
      media_kind: 'image',
      width: 1920,
      height: 1080,
      palette: ['#faf8f4', '#26231e'],
      created_at: '2026-12-10T10:00:00Z',
    },
    revision: 1,
    created_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-10T10:00:00Z',
    ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useLibraryZoomStore.setState({ tileSizePx: 236 })
  useUIStore.setState({
    daemonReadonly: false,
    captureModalOpen: false,
    captureModalTab: 'local',
    smartFolderModal: { open: false, kind: 'smart' },
    commandPaletteOpen: false,
    shortcutsOpen: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('M20 Lane 2 Vault Features', () => {
  it('#17 buildVaultExportZip packs manifest.json, index.md, and asset blobs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }),
    )
    const assets = [
      makeAsset({ id: 'ast_zip_1', title: 'Poster A' }),
      makeAsset({ id: 'ast_zip_2', title: 'Track B', blob: { sha256: 'bbb', size: 1024, mime: 'audio/mpeg', media_kind: 'audio', created_at: '2026-12-10T10:00:00Z' } }),
    ]
    const progress: number[] = []
    const res = await buildVaultExportZip(assets, {
      note: 'Test bundle',
      onProgress: (done) => progress.push(done),
    })

    expect(progress).toEqual([1, 2])
    expect(res.exportedFiles).toBe(2)
    expect(res.filename).toMatch(/^weft-vault-export-\d{8}\.zip$/)

    const loaded = await JSZip.loadAsync(await res.blob.arrayBuffer())
    expect(loaded.file('manifest.json')).toBeTruthy()
    expect(loaded.file('index.md')).toBeTruthy()
    const manifestText = await loaded.file('manifest.json')!.async('string')
    expect(manifestText).toContain('Poster A')
    expect(manifestText).toContain('Track B')
  })

  it('#18 AssetShareQrModal renders SVG QR code', async () => {
    render(
      <AssetShareQrModal open onClose={() => {}} assetId="ast_qr_1" title="QR Asset" />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('asset-share-qr-svg')).toBeInTheDocument()
    })
    expect(screen.getByTestId('asset-share-qr-svg').innerHTML).toContain('<svg')
  })

  it('#19 LibraryToolbarControls switches unified 5-view modes and opens Display popover for timeline/frameless/shortcuts', () => {
    const onToggleFrameless = vi.fn()
    const onToggleKbdHint = vi.fn()
    const onChangeViewMode = vi.fn()
    render(
      <>
        <LibraryToolbarControls
          viewMode="justified"
          onChangeViewMode={onChangeViewMode}
          frameless={false}
          onToggleFrameless={onToggleFrameless}
          kbdHintOpen
          onToggleKbdHint={onToggleKbdHint}
        />
        <VaultKeyboardHintBar />
      </>,
    )

    fireEvent.click(screen.getByTestId('layout-btn-grid'))
    expect(onChangeViewMode).toHaveBeenCalledWith('grid')

    fireEvent.click(screen.getByTestId('layout-btn-deck'))
    expect(onChangeViewMode).toHaveBeenCalledWith('deck')

    fireEvent.click(screen.getByTestId('layout-btn-list'))
    expect(onChangeViewMode).toHaveBeenCalledWith('list')

    fireEvent.click(screen.getByTestId('layout-btn-ledger'))
    expect(onChangeViewMode).toHaveBeenCalledWith('ledger')

    fireEvent.click(screen.getByTestId('top-display-btn'))
    fireEvent.click(screen.getByTestId('library-frameless-toggle'))
    expect(onToggleFrameless).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('vault-kbd-hint-pill')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('view-mode-timeline'))
    expect(useUIStore.getState().viewMode).toBe('timeline')
    expect(screen.queryByTestId('library-frameless-toggle')).toBeNull()
  })

  it('#21 AssetInspectorSpecCard displays dimensions, size, and truncated SHA-256', () => {
    const asset = makeAsset()
    render(<AssetInspectorSpecCard asset={asset} />)
    expect(screen.getByTestId('spec-dimensions')).toHaveTextContent('1920 × 1080')
    expect(screen.getByTestId('spec-size')).toHaveTextContent('2.0 MB')
    expect(screen.getByTestId('spec-sha256')).toHaveTextContent('abcdef12…567890')
  })

  it('#23 AssetSimilarSection renders side-by-side comparison and syncs missing tags', async () => {
    const current = makeAsset({ id: 'ast_cur', title: 'Current Shot', tags: [{ ns: 'user', value: 'editorial' }] })
    const similar = makeAsset({
      id: 'ast_sim',
      title: 'Similar Shot',
      tags: [
        { ns: 'user', value: 'editorial' },
        { ns: 'user', value: 'swiss' },
      ],
      blob: { ...current.blob!, size: 3 * 1024 * 1024 },
    })

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/similar')) {
        return new Response(
          JSON.stringify({ items: [{ asset: similar, similarity_score: 0.91, reason: 'visual_phash' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({ ...current, tags: [...(current.tags ?? []), { ns: 'user', value: 'swiss' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({}), { status: 200 })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <AssetSimilarSection
          assetId={current.id}
          currentAsset={current}
          onSelectAsset={() => {}}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('similar-compare-toggle')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('similar-compare-toggle'))
    expect(screen.getByTestId('similar-compare-card')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('similar-sync-tags-btn'))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/api/v1/vault/assets/${current.id}`),
        expect.objectContaining({ method: 'PATCH' }),
      )
    })
  })

  it('#24 SmartFolderRuleBuilder visually composes query predicates', () => {
    let query = ''
    const onChange = (next: string) => {
      query = next
    }
    const { rerender } = render(<SmartFolderRuleBuilder queryExpr={query} onChangeQuery={onChange} />)

    fireEvent.click(screen.getByTestId('rule-type-image'))
    expect(query).toContain('type:image')
    rerender(<SmartFolderRuleBuilder queryExpr={query} onChangeQuery={onChange} />)

    fireEvent.click(screen.getByTestId('rule-stage-curated'))
    expect(query).toContain('stage:curated')
    rerender(<SmartFolderRuleBuilder queryExpr={query} onChangeQuery={onChange} />)

    fireEvent.click(screen.getByTestId('rule-rating-4'))
    expect(query).toContain('rating:>=4')
  })

  it('#26 useLibraryKeyboard supports j/k focus, x selection, and ? hint toggle', () => {
    const onSelect = vi.fn()
    const onToggleCheck = vi.fn()
    const onToggleHint = vi.fn()
    const items = [makeAsset({ id: 'a1' }), makeAsset({ id: 'a2' })]

    function Harness() {
      useLibraryKeyboard({
        items,
        columns: 2,
        selectedAssetId: 'a1',
        lightboxOpen: false,
        readOnly: false,
        onSelectAsset: onSelect,
        onOpenQuickLook: () => {},
        onRateAsset: () => {},
        onToggleCheck,
        onToggleHint,
      })
      return null
    }

    render(<Harness />)
    fireEvent.keyDown(window, { key: 'j' })
    expect(onSelect).toHaveBeenCalledWith('a2')

    fireEvent.keyDown(window, { key: 'x' })
    expect(onToggleCheck).toHaveBeenCalledWith('a1')

    fireEvent.keyDown(window, { key: '?' })
    expect(onToggleHint).toHaveBeenCalledTimes(1)
  })

  it('#27 QuickCaptureModal supports preset tag chips', () => {
    useUIStore.setState({ captureModalOpen: true, captureModalTab: 'local' })
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <QuickCaptureModal />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('capture-tab-url'))
    expect(screen.getByPlaceholderText('https://linear.app/method')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('capture-preset-tag-inspiration'))
    expect(screen.getByPlaceholderText(/tags/i)).toHaveValue('inspiration')
  })

  it('#28 WelcomePinnedSpaces reorders, unpins, and restores defaults', () => {
    render(
      <MemoryRouter>
        <WelcomePinnedSpaces />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByTestId('pinned-unpin-search'))
    expect(screen.queryByTestId('pinned-item-search')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('pinned-restore-btn'))
    expect(screen.getByTestId('pinned-item-search')).toBeInTheDocument()
  })

  it('#29 LibraryStatsStrip summarizes loaded media counts and MB', () => {
    const items = [
      makeAsset({ id: 'i1' }),
      makeAsset({
        id: 'd1',
        blob: { sha256: 'ddd', size: 512 * 1024, mime: 'text/markdown', media_kind: 'document', created_at: '2026-12-10T10:00:00Z' },
      }),
    ]
    render(<LibraryStatsStrip items={items} />)
    fireEvent.click(screen.getByTestId('library-stats-toggle'))
    expect(screen.getByTestId('library-stats-breakdown')).toHaveTextContent('2 loaded')
    expect(screen.getByTestId('library-stats-breakdown')).toHaveTextContent('2.5 MB total')
  })
})
