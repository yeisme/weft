import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import JSZip from 'jszip'
import { StudioRoutes } from '../../app/AppRoutes'
import { asset, daemon, renderAt } from '../../test/library'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useLibraryZoomStore } from '../../state/libraryZoom'
import { useUIStore } from '../../state/ui'
import { AssetShareQrModal } from './AssetShareQrModal'
import { AssetSimilarSection } from './AssetSimilarSection'
import { buildVaultExportZip } from './batchExportZip'
import { QuickCaptureModal } from './QuickCaptureModal'
import { SmartFolderRuleBuilder } from './SmartFolderRuleBuilder'
import { useLibraryKeyboard } from './useLibraryKeyboard'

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

  it('#18 draws a code for an address that others can reach, and says so when only this computer can', async () => {
    const show = (origin: string) => render(<MemoryRouter><AssetShareQrModal open onClose={() => {}} assetId="ast_qr_1" title="QR Asset" origin={origin} /></MemoryRouter>)
    show('http://192.168.1.20:17788')
    expect((await screen.findByTestId('asset-share-qr-svg')).innerHTML).toContain('<svg')
    expect(screen.queryByTestId('asset-share-qr-here')).toBeNull()
    cleanup()
    show('http://127.0.0.1:17788')
    expect(screen.getByTestId('asset-share-qr-here')).toHaveTextContent('Only this computer can open this address')
    expect(screen.queryByTestId('asset-share-qr-svg')).toBeNull()
    expect(screen.getByTestId('qr-copy-link-btn')).toBeInTheDocument()
  })

  it('never offers a previous asset code while the new one is pending or fails', async () => {
    const sheet = (id: string) => <MemoryRouter><AssetShareQrModal open onClose={() => {}} assetId={id} title="QR Asset" origin="https://weft.example" /></MemoryRouter>
    const { rerender } = render(sheet('ast_ok'))
    await screen.findByTestId('asset-share-qr-svg')
    expect(screen.getByTestId('qr-download-svg-btn')).toBeEnabled()
    rerender(sheet('ast_' + 'x'.repeat(4000)))
    expect(screen.queryByTestId('asset-share-qr-svg')).toBeNull()
    expect(screen.getByTestId('qr-download-svg-btn')).toBeDisabled()
    await screen.findByRole('alert')
    expect(screen.getByTestId('qr-download-svg-btn')).toBeDisabled()
    expect(screen.getByTestId('qr-copy-link-btn')).toBeEnabled()
  })

  it('#19 shows the library as a timeline from the view menu, and its keys in one line when asked', async () => {
    daemon({ assets: [asset('a1'), asset('a2')] })
    renderAt('/library', <StudioRoutes />, createStudioQueryClient())
    await screen.findByTestId('asset-tile-a1')
    expect(screen.queryByTestId('vault-kbd-hint-pill')).toBeNull()

    fireEvent.click(screen.getByTestId('top-display-btn'))
    expect(screen.getByTestId('library-names-toggle')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('vault-kbd-hint-toggle'))
    expect(screen.getByTestId('vault-kbd-hint-pill')).toHaveTextContent('j / k')

    fireEvent.click(screen.getByTestId('library-view-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-timeline'))
    expect(useUIStore.getState().viewMode).toBe('timeline')
    expect(screen.queryByTestId('library-virtual-canvas')).toBeNull()
    // Names under pictures belong to the wall.
    fireEvent.click(screen.getByTestId('top-display-btn'))
    expect(screen.queryByTestId('library-names-toggle')).toBeNull()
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

  it('#24 the lines of a smart folder write its conditions, and take them back', () => {
    function Rules() {
      const [query, setQuery] = useState('tag:poster')
      return <><SmartFolderRuleBuilder queryExpr={query} onChangeQuery={setQuery} /><output data-testid="rules">{query}</output></>
    }
    render(<QueryClientProvider client={createStudioQueryClient()}><Rules /></QueryClientProvider>)
    const rules = screen.getByTestId('rules')
    fireEvent.click(screen.getByTestId('rule-type-image'))
    fireEvent.click(screen.getByTestId('rule-stage-curated'))
    fireEvent.click(screen.getByRole('button', { name: 'Rate 4 stars' }))
    expect(rules).toHaveTextContent('tag:poster type:image stage:curated rating:>=4')
    fireEvent.click(screen.getByRole('button', { name: 'Rate 4 stars' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Kind' })).getByRole('button', { name: 'Any' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove poster' }))
    expect(rules).toHaveTextContent(/^stage:curated$/)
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
        onRate: () => {},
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

  it('#27 capture offers the tags of the library that are used most, and takes them back', async () => {
    const tags = [{ ns: 'tag', value: 'poster', count: 9 }, { ns: 'tag', value: 'grid', count: 12 }, { ns: 'lang', value: 'ts', count: 40 }]
    daemon({ answer: ({ url }) => (/\/tags(\?|$)/.test(url) ? Response.json({ items: tags }) : undefined) })
    useUIStore.setState({ captureModalOpen: true, captureModalTab: 'local' })
    render(<QueryClientProvider client={createStudioQueryClient()}><QuickCaptureModal /></QueryClientProvider>)

    fireEvent.click(screen.getByTestId('capture-tab-url'))
    expect(screen.getByTestId('capture-omnibox')).toHaveAttribute('placeholder', 'https://linear.app/method')
    fireEvent.click(await screen.findByTestId('capture-often-grid'))
    fireEvent.click(screen.getByTestId('capture-often-poster'))
    expect(screen.getByTestId('capture-tags')).toHaveValue('grid, poster')
    fireEvent.click(screen.getByTestId('capture-often-grid'))
    expect(screen.getByTestId('capture-tags')).toHaveValue('poster')
    expect(screen.queryByTestId('capture-often-lang:ts')).toBeNull()
  })
})
