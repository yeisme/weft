import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, AssetSortMode } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore, type LibraryViewMode } from '../../state/ui'
import { LibraryWorkspaceBar } from './LibraryWorkspaceBar'

const original = useUIStore.getState()
const items = ['cover', 'poster', 'still'].map((id): AssetDTO => ({
  id, title: id.toUpperCase(), blob_sha256: id, rating: 3, stage: 'spark', source_type: 'local',
  rights: 'internal', sensitivity: 'normal', qa_status: 'pending', revision: 1,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
}))

function renderBar(
  query = '',
  opts: { sort?: AssetSortMode; viewMode?: LibraryViewMode } = {},
) {
  const client = createStudioQueryClient()
  client.setQueryData(queryKeys.vaultFacets, { total: items.length, top_colors: [] })
  const onChangeQuery = vi.fn()
  const onChangeSort = vi.fn()
  const onChangeViewMode = vi.fn()
  const onToggleFrameless = vi.fn()
  const onToggleKbdHint = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <LibraryWorkspaceBar
        items={items}
        query={query}
        sort={opts.sort ?? 'newest'}
        onChangeQuery={onChangeQuery}
        onChangeSort={onChangeSort}
        onReverse={vi.fn()}
        onDeep={vi.fn()}
        viewMode={opts.viewMode ?? 'justified'}
        onChangeViewMode={onChangeViewMode}
        names={false}
        onToggleNames={onToggleFrameless}
        kbdHintOpen={false}
        onToggleKbdHint={onToggleKbdHint}
      />
    </QueryClientProvider>,
  )
  return { onChangeQuery, onChangeSort, onChangeViewMode, onToggleFrameless, onToggleKbdHint }
}

describe('LibraryWorkspaceBar', () => {
  beforeEach(() => {
    setStudioLocale('en')
    useUIStore.setState({
      daemonReadonly: false,
      filterStripOpen: false,
      selectedAssetIds: [],
      selectedAssetId: 'cover',
      comparisonChoices: null,
      viewMode: 'justified',
    })
  })
  afterEach(() => {
    cleanup()
    useUIStore.setState(original)
  })

  it('replaces or removes just the positive type while preserving quoted search, exclusions and filters', () => {
    const rest = '"red sunset" tag:"late light" -type:audio #poster stage:spark color:#123456'
    const { onChangeQuery } = renderBar('type:IMAGE ' + rest)
    const active = screen.getByTestId('library-type-image')
    expect(active).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(active)
    expect(onChangeQuery).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('library-type-video'))
    expect(onChangeQuery).toHaveBeenLastCalledWith(rest + ' type:video')
    fireEvent.click(screen.getByTestId('library-type-all'))
    expect(onChangeQuery).toHaveBeenLastCalledWith(rest)
  })

  it('keeps All active when only exclusions apply and adds a positive filter', () => {
    const { onChangeQuery } = renderBar('-type:interactive rating:>=4')
    expect(screen.getByTestId('library-type-all')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('library-type-document'))
    expect(onChangeQuery).toHaveBeenCalledWith('-type:interactive rating:>=4 type:document')
  })

  it('counts only popover-owned filters (stage/source/rating/sort) and omits redundant media-type buttons inside filter popover', () => {
    const { onChangeQuery, onChangeSort } = renderBar('type:video rating:>=4 stage:curated', { sort: 'rating' })
    expect(screen.getByTestId('filter-active-count')).toHaveTextContent('2')

    fireEvent.click(screen.getByTestId('toggle-filter-strip'))
    expect(screen.getByTestId('library-filter-popover')).toBeInTheDocument()
    expect(screen.queryByTestId('filter-type-video')).toBeNull()
    expect(screen.getByTestId('filter-stage-curated')).toBeInTheDocument()
    expect(screen.getByTestId('filter-rating-4plus')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('filter-popover-reset'))
    expect(onChangeQuery).toHaveBeenLastCalledWith('type:video')
    expect(onChangeSort).not.toHaveBeenCalled()
  })

  it('switches unified 5-view modes and opens Display popover with zoom, frameless and shortcuts', () => {
    const { onChangeViewMode, onToggleFrameless, onToggleKbdHint } = renderBar('', { viewMode: 'justified' })
    fireEvent.click(screen.getByTestId('library-view-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-grid'))
    expect(onChangeViewMode).toHaveBeenCalledWith('grid')
    fireEvent.click(screen.getByTestId('library-view-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-deck'))
    expect(onChangeViewMode).toHaveBeenCalledWith('deck')
    fireEvent.click(screen.getByTestId('library-view-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-list'))
    expect(onChangeViewMode).toHaveBeenCalledWith('list')
    fireEvent.click(screen.getByTestId('library-view-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-ledger'))
    expect(onChangeViewMode).toHaveBeenCalledWith('ledger')

    fireEvent.click(screen.getByTestId('top-display-btn'))
    expect(screen.getByTestId('top-display-popover')).toBeInTheDocument()
    expect(screen.getByTestId('display-zoom-slider')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('library-names-toggle'))
    expect(onToggleFrameless).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('vault-kbd-hint-toggle'))
    expect(onToggleKbdHint).toHaveBeenCalledTimes(1)
  })

  it('seeds the comparison in checked order, omitting unavailable IDs and duplicates', () => {
    useUIStore.setState({ selectedAssetIds: ['still', 'missing', 'poster', 'still'] })
    renderBar()
    fireEvent.click(screen.getByTestId('library-view-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-compare'))
    expect(useUIStore.getState().comparisonChoices).toEqual([
      { id: 'still', title: 'STILL' }, { id: 'poster', title: 'POSTER' },
    ])
  })

  it('uses the single selected item when no boxes are checked', () => {
    renderBar()
    fireEvent.click(screen.getByTestId('library-view-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-compare'))
    expect(useUIStore.getState().comparisonChoices).toEqual([{ id: 'cover', title: 'COVER' }])
  })

  it('hides comparison in read-only mode but keeps media filters usable', () => {
    useUIStore.setState({ daemonReadonly: true })
    const { onChangeQuery } = renderBar()
    expect(screen.queryByTestId('library-compare')).toBeNull()
    fireEvent.click(screen.getByTestId('library-type-audio'))
    expect(onChangeQuery).toHaveBeenCalledWith('type:audio')
  })
})
