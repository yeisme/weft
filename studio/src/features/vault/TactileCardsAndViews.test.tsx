import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { loadInitialViewMode, normalizeLibraryViewMode, useUIStore } from '../../state/ui'
import { AssetDeckView } from './AssetDeckView'
import { AssetLedgerView } from './AssetLedgerView'
import { AssetListView } from './AssetListView'
import { AssetTimelineView } from './AssetTimelineView'
import { LibraryActiveFilterBar } from './LibraryActiveFilterBar'
import { LibraryEmptyState } from './LibraryOverlays'
import { PaperNoteCard } from './PaperNoteCard'

function makeNoteAsset(overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id: 'ast_note_1',
    title: 'Editorial Typography Note',
    note:
      'Paragraph one explains Swiss warm paper grids and disciplined vertical rhythm across creator studios.\n\n' +
      'Paragraph two dives into high-contrast vermilion accents, hairline borders, and tactile 3D index cards that flip cleanly without layout shift.\n\n' +
      'Paragraph three covers pagination inside note cards so long excerpts stay scannable in place.',
    stage: 'curated',
    rating: 4,
    source_type: 'local',
    tags: [{ ns: 'tag', value: 'editorial' }, { ns: 'tag', value: 'typography' }],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  } as AssetDTO
}

afterEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
})

describe('Tactile PaperNoteCard 3D flip & page-turn + Unified 5-View System', () => {
  it('flips PaperNoteCard between front/back and turns pages on multi-paragraph notes', () => {
    const asset = makeNoteAsset()
    render(
      <PaperNoteCard
        asset={asset}
        isHero={false}
        topTags={['editorial']}
        extraTagCount={1}
        charCount={asset.note?.length ?? 0}
      />,
    )

    const flipCard = screen.getByTestId(`paper-note-flip-${asset.id}`)
    expect(flipCard).toHaveAttribute('data-flipped', 'false')

    const pager = screen.getByTestId(`paper-note-pager-${asset.id}`)
    expect(pager.textContent).toMatch(/^1\/\d+$/)
    fireEvent.click(screen.getByTestId(`paper-note-next-${asset.id}`))
    expect(pager.textContent).toMatch(/^2\/\d+$/)

    fireEvent.click(screen.getByTestId(`paper-note-flip-btn-${asset.id}`))
    expect(flipCard).toHaveAttribute('data-flipped', 'true')
    expect(flipCard.querySelector('.weft-flip-front')).toHaveAttribute('inert')
    const back = flipCard.querySelector('.weft-flip-back')
    expect(back).not.toHaveAttribute('inert')
    const copy = screen.getByTestId(`paper-note-copy-btn-${asset.id}`)
    expect(copy).toHaveAccessibleName()
    expect(copy.closest('.weft-reverse-body')).toBeNull()
    expect(back?.querySelector('.weft-reverse-body')).toHaveTextContent('#typography')
    fireEvent.click(screen.getByTestId(`paper-note-unflip-btn-${asset.id}`))
    expect(flipCard).toHaveAttribute('data-flipped', 'false')
    expect(back).toHaveAttribute('inert')
    expect(pager.textContent).toMatch(/^2\//)
  })

  it('renders AssetDeckView without Spotlight glow or rigid h-[260px] clipping', () => {
    setStudioLocale('zh-CN')
    const img = makeNoteAsset({
      id: 'ast_img_deck',
      title: 'Swiss Poster Study',
      blob: { sha256: 'abc', media_kind: 'image', mime: 'image/png', width: 1440, height: 900, size: 512000, palette: ['#ab5a4a'], created_at: new Date().toISOString() },
    })
    const doc = makeNoteAsset({
      id: 'ast_doc_deck',
      blob: { sha256: 'doc', media_kind: 'document', mime: 'text/markdown', size: 256, created_at: new Date().toISOString() },
    })
    const { container } = render(
      <AssetDeckView
        items={[img, doc]}
        selectedAssetId={null}
        selectedAssetIds={[]}
        readOnly={false}
        onSelectAsset={vi.fn()}
        onOpenAsset={vi.fn()}
        onToggleCheck={vi.fn()}
        onQuickRate={vi.fn()}
        onAdvanceStage={vi.fn()}
        onContextMenuAsset={vi.fn()}
      />,
    )
    const card = screen.getByTestId('deck-card-ast_img_deck')
    expect(card.className).toContain('min-h-[240px]')
    expect(card.className).not.toContain('h-[260px]')
    expect(container.querySelector('.weft-spotlight')).toBeNull()
    expect(card).toHaveTextContent('已整理')

    // Non-visual cards rely solely on AssetCardPreview (no duplicate rating/stage footer strip)
    const noteCard = screen.getByTestId('deck-card-ast_doc_deck')
    expect(noteCard.querySelectorAll('[data-testid^="tile-rating-"]')).toHaveLength(1)
    expect(noteCard.querySelectorAll('.lucide-star')).toHaveLength(1)
  })

  it('renders AssetListView as a zero-chrome hairline list with inline metadata and hover quick-actions', () => {
    setStudioLocale('zh-CN')
    const note = makeNoteAsset()
    const onQuickRate = vi.fn()
    const onOpenAsset = vi.fn()
    render(
      <AssetListView
        items={[note]}
        totalHeight={52}
        offsetTop={0}
        selectedAssetId={null}
        selectedAssetIds={[]}
        readOnly={false}
        onSelectAsset={vi.fn()}
        onOpenAsset={onOpenAsset}
        onToggleCheck={vi.fn()}
        onQuickRate={onQuickRate}
      />,
    )
    const row = screen.getByTestId('asset-row-ast_note_1')
    expect(row).toHaveTextContent('#editorial · #typography')
    expect(row).toHaveTextContent('已整理')
    fireEvent.click(screen.getByTestId('list-rate-ast_note_1'))
    expect(onQuickRate).toHaveBeenCalledWith(note, 0)
    fireEvent.click(screen.getByTestId('list-preview-ast_note_1'))
    expect(onOpenAsset).toHaveBeenCalledWith(note)
  })

  it('renders AssetLedgerView & AssetTimelineView with localized stages and ledger/timeline switcher', () => {
    setStudioLocale('zh-CN')
    const note = makeNoteAsset()
    const img = makeNoteAsset({
      id: 'ast_img_1',
      title: 'Hero Mockup',
      blob: { sha256: 'abc', media_kind: 'image', mime: 'image/png', width: 1440, height: 900, size: 512000, created_at: new Date().toISOString() },
    })
    const onSwitchView = vi.fn()
    const baseProps = {
      items: [note, img],
      selectedAssetId: null,
      selectedAssetIds: [],
      readOnly: false,
      onSelectAsset: vi.fn(),
      onOpenAsset: vi.fn(),
      onToggleCheck: vi.fn(),
      onQuickRate: vi.fn(),
      onAdvanceStage: vi.fn(),
      onContextMenuAsset: vi.fn(),
      onSwitchView,
    }

    const { unmount } = render(<AssetLedgerView {...baseProps} />)
    expect(screen.getByTestId('library-ledger-view')).toBeInTheDocument()
    expect(screen.getByTestId('ledger-row-ast_img_1')).toHaveTextContent('1440×900 · PNG')
    expect(screen.getByTestId('ledger-row-ast_img_1')).toHaveTextContent('已整理')
    fireEvent.click(screen.getByTestId('ledger-subview-timeline'))
    expect(onSwitchView).toHaveBeenCalledWith('timeline')
    unmount()

    render(<AssetTimelineView {...baseProps} />)
    expect(screen.getByTestId('library-timeline-view')).toBeInTheDocument()
    expect(screen.getByTestId('timeline-row-ast_note_1')).toHaveTextContent('已整理')
    fireEvent.click(screen.getByTestId('ledger-subview-ledger'))
    expect(onSwitchView).toHaveBeenCalledWith('ledger')
  })

  it('renders LibraryActiveFilterBar full unclipped chips and LibraryEmptyState recovery suggestions', () => {
    setStudioLocale('zh-CN')
    const onChangeQuery = vi.fn()
    const onChangeSort = vi.fn()
    const onClearAll = vi.fn()
    render(
      <>
        <LibraryActiveFilterBar
          query="type:video rating:>=4 color:#ab5a4a poster"
          sort="rating"
          total={0}
          vaultTotal={42}
          readOnly={false}
          onChangeQuery={onChangeQuery}
          onChangeSort={onChangeSort}
          onClearAll={onClearAll}
          onSaveSmartFolder={vi.fn()}
        />
        <LibraryEmptyState
          filtered
          query="type:video rating:>=4"
          sort="rating"
          onChangeQuery={onChangeQuery}
          onChangeSort={onChangeSort}
          onClear={onClearAll}
        />
      </>,
    )

    expect(screen.getByTestId('query-token-type')).toHaveTextContent('类型：视频')
    expect(screen.getByTestId('query-token-rating')).toHaveTextContent('评分 ≥ 4')
    expect(screen.getByTestId('query-token-color')).toHaveTextContent('色系：陶土')
    expect(screen.getByTestId('query-token-text')).toHaveTextContent('关键词：“poster”')
    expect(screen.getByTestId('query-token-sort')).toHaveTextContent('排序：')
    expect(screen.getByTestId('active-filter-count')).toHaveTextContent('0 / 42 项')

    fireEvent.click(screen.getByTestId('empty-recover-remove-type'))
    expect(onChangeQuery).toHaveBeenCalledWith('rating:>=4')

    fireEvent.click(screen.getByTestId('active-filter-clear-all'))
    expect(onClearAll).toHaveBeenCalledTimes(1)
  })

  it('gracefully migrates legacy library layout & view localStorage keys', () => {
    expect(normalizeLibraryViewMode('wall')).toBe('justified')
    expect(normalizeLibraryViewMode('gallery')).toBe('justified')
    expect(normalizeLibraryViewMode('ledger')).toBe('ledger')

    localStorage.setItem('weft-library-view', 'justified')
    localStorage.setItem('weft-library-layout', 'deck')
    expect(loadInitialViewMode()).toBe('deck')

    useUIStore.getState().setViewMode('list')
    expect(localStorage.getItem('weft-library-view')).toBe('list')
    expect(localStorage.getItem('weft-library-layout')).toBeNull()
    expect(loadInitialViewMode()).toBe('list')
  })
})
