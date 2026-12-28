import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { loadInitialViewMode, normalizeLibraryViewMode, useUIStore } from '../../state/ui'
import { LibraryActiveFilterBar } from './LibraryActiveFilterBar'
import { LibraryEmptyState } from './LibraryOverlays'

afterEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
})

describe('What narrows the library down, and the view it is shown in', () => {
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
