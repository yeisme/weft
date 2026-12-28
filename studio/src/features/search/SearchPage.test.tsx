import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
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
  it('finds by words and conditions, marks what was looked for, and keeps the search as a smart folder', async () => {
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
    const taskCard = screen.getByTestId('search-result-card-tsk_swiss_2').closest<HTMLElement>('[role=option]')!
    expect(taskCard).toHaveTextContent('@瑞士网格海报')
    expect(taskCard.textContent).not.toContain('weft://')
    expect(taskCard.textContent).not.toContain('top_01M9B4SECRET')
    const digestCard = screen.getByTestId('search-result-card-dig_swiss_3').closest<HTMLElement>('[role=option]')!
    expect(digestCard).toHaveTextContent('离线整理')
    expect(digestCard.textContent).not.toContain('offline_digest')
    expect(digestCard.textContent).not.toContain('top_01M9B4SECRET')

    // The words are marked in the name, and the one that is chosen is shown beside with the same marks.
    expect(within(screen.getByTestId('search-result-card-ast_swiss_1')).getByText('瑞士').tagName).toBe('MARK')
    expect(screen.getByTestId('search-preview-pane')).toHaveTextContent('瑞士网格排版海报')

    // Only kinds of which something was found are offered.
    expect(screen.getByTestId('search-scope-all')).toHaveTextContent('3')
    expect(screen.getByTestId('search-scope-assets')).toHaveTextContent('1')
    expect(screen.getByTestId('search-scope-digests')).toHaveTextContent('1')
    expect(screen.queryByTestId('search-scope-topics')).toBeNull()
    expect(localStorage.getItem('weft-recent-searches')).toContain('瑞士')

    fireEvent.click(screen.getByTestId('search-filter-trigger'))
    const sheet = await screen.findByTestId('search-filter-popover')
    fireEvent.click(within(sheet).getByTestId('search-filter-stage'))
    fireEvent.click(await screen.findByRole('option', { name: '已整理' }))
    fireEvent.click(within(sheet).getByTestId('search-filter-rating-4'))

    await waitFor(() => {
      expect(screen.getByTestId('search-filter-trigger')).toHaveTextContent('2')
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

    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => {
      expect(localStorage.getItem('weft-recent-searches')).toContain('abc')
    })
  })

  it('offers what was looked for before, and nothing else, as long as nothing is typed', async () => {
    localStorage.setItem('weft-recent-searches', JSON.stringify(['网格', '海报']))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ top_colors: [], hits: [], total: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/search']}><SearchPage /></MemoryRouter>
      </QueryClientProvider>,
    )
    const recent = screen.getByTestId('search-recent-bar')
    fireEvent.click(within(recent).getByTestId('search-recent-pill-网格'))
    await waitFor(() => expect(screen.getByTestId('search-page-input')).toHaveValue('网格'))
  })

  it('shows the picture of a result, or the sign of what it is where there is none', () => {
    const hit = { entity_kind: 'asset' as const, id: 'a', title: 'Midnight Ambient Demo', snippet: 'Warm tape loop for an Ambient study.', matched_terms: ['Ambient'], meta: {} as Record<string, unknown>, route: '/library?asset=a' }
    const { rerender } = render(<SearchPreviewPane hit={hit} query="Ambient" onOpen={vi.fn()} />)
    const pane = screen.getByTestId('search-preview-pane')
    expect(pane.querySelectorAll('mark')).toHaveLength(2)
    expect(pane.querySelector('img')).toBeNull()
    expect(pane.querySelector('.weft-found-sign svg')).toBeInTheDocument()
    rerender(<SearchPreviewPane hit={{ ...hit, meta: { thumb_url: '/book-cover' } }} query="Ambient" onOpen={vi.fn()} />)
    expect(screen.getByTestId('search-preview-pane').querySelector('img')).toHaveAttribute('src', '/book-cover')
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
