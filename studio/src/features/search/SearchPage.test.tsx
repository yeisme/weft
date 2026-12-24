import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale, useI18n } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SearchPage } from './SearchPage'
import { SearchPreviewPane } from './SearchPreviewPane'

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUIStore.setState({
    daemonReadonly: false,
    smartFolderModal: { open: false, kind: 'smart' },
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Cross-Entity SearchPage (/search)', () => {
  it('fetches /api/v1/search with scope & downward filter popover, highlights hits, persists recents, and saves smart folder', async () => {
    const requestedUrls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      if (url.startsWith('/api/v1/search')) {
        return new Response(
          JSON.stringify({
            query: '瑞士',
            scope: 'all',
            total: 3,
            counts: { assets: 1, tasks: 1, topics: 0, projects: 0, digests: 1, tags: 0 },
            hits: [
              {
                entity_kind: 'asset',
                id: 'ast_swiss_1',
                title: '瑞士网格排版海报',
                snippet: '探索瑞士排版比例与留白节奏。',
                matched_terms: ['瑞士'],
                meta: { stage: 'curated' },
                route: '/library?asset=ast_swiss_1',
              },
              {
                entity_kind: 'task',
                id: 'tsk_swiss_2',
                title: '整理瑞士暖纸卡片规范',
                snippet: '更新主色与边框对比度，参考 @[瑞士网格海报](weft://asset/ast_01M9B4XYZ)',
                matched_terms: ['瑞士'],
                meta: { status: 'todo', priority: 'p1', assignee_kind: 'user', topic_id: 'top_01M9B4SECRET' },
                route: '/tasks?task=tsk_swiss_2',
              },
              {
                entity_kind: 'digest',
                id: 'dig_swiss_3',
                title: '瑞士排版趋势监测简报',
                snippet: '本周新增 2 篇国际排版参考。',
                matched_terms: ['瑞士'],
                meta: { provider_mode: 'offline_digest', target_kind: 'topic', target_id: 'top_01M9B4SECRET', unread: true },
                route: '/topics?topic=top_01M9B4SECRET&digest=dig_swiss_3',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/facets')) {
        return new Response(
          JSON.stringify({ top_colors: ['#2563eb', '#059669'] }),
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
        <MemoryRouter initialEntries={['/search?q=%E7%91%9E%E5%A3%AB']}>
          <Routes>
            <Route path="/search" element={<SearchPage />} />
            <Route path="*" element={<div data-testid="navigated-route">Target</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('search-result-card-ast_swiss_1')).toBeInTheDocument()
      expect(screen.getByTestId('search-result-card-tsk_swiss_2')).toBeInTheDocument()
      expect(screen.getByTestId('search-result-card-dig_swiss_3')).toBeInTheDocument()
    })

    // Human-readable localized meta chips + stripped weft:// URIs (zero raw ULIDs / enums)
    const taskCard = screen.getByTestId('search-result-card-tsk_swiss_2')
    expect(taskCard).toHaveTextContent('@瑞士网格海报')
    expect(taskCard.textContent).not.toContain('weft://')
    expect(taskCard.textContent).not.toContain('top_01M9B4SECRET')
    const digestCard = screen.getByTestId('search-result-card-dig_swiss_3')
    expect(digestCard).toHaveTextContent('离线整理')
    expect(digestCard.textContent).not.toContain('offline_digest')
    expect(digestCard.textContent).not.toContain('top_01M9B4SECRET')

    // Live scope counts rendered on SegmentedPill
    expect(screen.getByTestId('search-scope-all')).toHaveTextContent('3')
    expect(screen.getByTestId('search-scope-assets')).toHaveTextContent('1')
    expect(screen.getByTestId('search-scope-digests')).toHaveTextContent('1')

    // Recent search persisted & displayed
    expect(screen.getByTestId('search-recent-pill-瑞士')).toBeInTheDocument()
    expect(localStorage.getItem('weft-recent-searches')).toContain('瑞士')

    // Zero-shift downward filter popover applies stage + min_rating filters
    fireEvent.click(screen.getByTestId('search-filter-trigger'))
    const popover = screen.getByTestId('search-filter-popover')
    expect(popover).toBeInTheDocument()
    expect(popover.className).toContain('weft-popover')

    fireEvent.click(screen.getByTestId('search-filter-stage-curated'))
    fireEvent.click(screen.getByTestId('search-filter-rating-4'))

    await waitFor(() => {
      expect(screen.getByTestId('search-filter-badge')).toHaveTextContent('2')
      expect(
        requestedUrls.some((u) => u.includes('stage=curated') && u.includes('min_rating=4')),
      ).toBe(true)
    })

    // 1-click Save as Smart Folder opens SmartFolderModal with compiled query
    fireEvent.click(screen.getByTestId('search-save-smart-folder'))
    const modal = useUIStore.getState().smartFolderModal
    expect(modal.open).toBe(true)
    expect(modal.kind).toBe('smart')
    expect(modal.initialQuery).toContain('stage:curated')
    expect(modal.initialQuery).toContain('rating:>=4')

    // Clicking a hit navigates to its route
    fireEvent.click(screen.getByTestId('search-result-card-ast_swiss_1'))
    expect(screen.getByTestId('navigated-route')).toBeInTheDocument()
  })

  it('records a recent search only on explicit submit, never per keystroke', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/search')) {
        return new Response(
          JSON.stringify({
            query: '',
            scope: 'all',
            total: 0,
            counts: { assets: 0, tasks: 0, topics: 0, projects: 0, digests: 0, tags: 0 },
            hits: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ top_colors: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/search']}>
          <Routes>
            <Route path="/search" element={<SearchPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const input = screen.getByTestId('search-page-input')
    fireEvent.change(input, { target: { value: 'ab' } })
    fireEvent.change(input, { target: { value: 'abc' } })

    // Live typing must not touch recents storage
    expect(localStorage.getItem('weft-recent-searches')).toBeNull()

    const form = input.closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(localStorage.getItem('weft-recent-searches')).toContain('abc')
    })
  })

  it('polishes SearchPreviewPane with tight self-start positioning, media-kind icons, and highlighted title/snippet', () => {
    function PreviewHarness({
      mediaKind,
      thumbUrl,
      title,
      snippet,
      query,
    }: {
      mediaKind: string
      thumbUrl?: string
      title: string
      snippet: string
      query: string
    }) {
      const { t } = useI18n()
      return (
        <SearchPreviewPane
          hit={{
            entity_kind: 'asset',
            id: `ast_${mediaKind}`,
            title,
            snippet,
            matched_terms: [query],
            meta: { media_kind: mediaKind, thumb_url: thumbUrl },
            route: `/library?asset=ast_${mediaKind}`,
          }}
          query={query}
          onOpen={vi.fn()}
          t={t}
        />
      )
    }

    const { rerender } = render(
      <PreviewHarness
        mediaKind="audio"
        title="Midnight Ambient Demo"
        snippet="Warm analog tape loop for Ambient study."
        query="Ambient"
      />,
    )

    const pane = screen.getByTestId('search-preview-pane')
    // The pane docks beside the results only when the page column is >= 800px wide.
    // One card, top-aligned with the first result and held in view while the results scroll.
    expect(pane.className).toContain('@min-[800px]:self-start')
    expect(pane.className).toContain('sticky top-0')
    expect(pane.className.split(/\s+/)).toContain('at-card')
    expect(pane.querySelector('.at-card')).toBeNull()
    expect(pane.querySelector('svg.lucide-music')).toBeInTheDocument()

    const marks = pane.querySelectorAll('mark')
    expect(marks).toHaveLength(2)
    expect(marks[0]).toHaveTextContent('Ambient')
    expect(marks[1]).toHaveTextContent('Ambient')

    rerender(
      <PreviewHarness
        mediaKind="url"
        title="Design System Reference"
        snippet="Curated tokens."
        query="Design"
      />,
    )
    expect(screen.getByTestId('search-preview-pane').querySelector('svg.lucide-globe')).toBeInTheDocument()

    rerender(
      <PreviewHarness
        mediaKind="bookmark"
        title="Typography Notes"
        snippet="Editorial grid."
        query="Typography"
      />,
    )
    expect(screen.getByTestId('search-preview-pane').querySelector('svg.lucide-globe')).toBeInTheDocument()

    rerender(
      <PreviewHarness
        mediaKind="document"
        title="README.md"
        snippet="Project documentation."
        query="Project"
      />,
    )
    expect(screen.getByTestId('search-preview-pane').querySelector('svg[class*="lucide-file-code"]')).toBeInTheDocument()
    rerender(<PreviewHarness mediaKind="document" thumbUrl="/book-cover" title="Book" snippet="Paper" query="Paper" />)
    expect(screen.getByTestId('search-preview-pane').querySelector('img')).toHaveAttribute('src', '/book-cover')
    rerender(<PreviewHarness mediaKind="video" title="Film" snippet="Scene" query="Scene" />)
    expect(screen.getByTestId('search-preview-pane').querySelector('img')).toBeNull()
  })
})

describe('Search typed states & keyboard (M21 §3B)', () => {
  it('shows a typed error state with Retry when the search request fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/search')) {
        return new Response(JSON.stringify({ message: 'boom' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ top_colors: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/search?q=grid']}>
          <Routes>
            <Route path="/search" element={<SearchPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      const errorState = screen.getByTestId('search-error')
      expect(errorState).toHaveTextContent('搜索失败')
      expect(within(errorState).getByRole('button', { name: '重试' })).toBeInTheDocument()
    })
  })

  it('Escape clears the committed query so the input returns to the no-query empty state', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/search')) {
        return new Response(
          JSON.stringify({
            query: 'grid',
            scope: 'all',
            total: 0,
            counts: { assets: 0, tasks: 0, topics: 0, projects: 0, digests: 0, tags: 0 },
            hits: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ top_colors: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/search?q=grid']}>
          <Routes>
            <Route path="/search" element={<SearchPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const input = screen.getByTestId('search-page-input') as HTMLInputElement
    await waitFor(() => expect(input.value).toBe('grid'))
    fireEvent.keyDown(input, { key: 'Escape' })
    await waitFor(() => expect(input.value).toBe(''))
    expect(screen.queryByTestId('search-empty-results')).not.toBeInTheDocument()
  })
})
