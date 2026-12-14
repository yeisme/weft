import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { SpotlightPreviewPopover } from './SpotlightPreviewPopover'

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SpotlightPreviewPopover recovery, portal, @ & / modes', () => {
  it('shows retry instead of an empty result when search fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'search unavailable' }), { status: 503 }),
    )

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <SpotlightPreviewPopover
          query="missing"
          onSelectHit={() => undefined}
          onViewAll={() => undefined}
        />
      </QueryClientProvider>,
    )

    const popover = await screen.findByTestId('spotlight-preview-popover')
    expect(popover.parentElement).toBe(document.body)
    expect(popover.className).toContain('z-[var(--z-popover)]')
    expect(await screen.findByTestId('spotlight-query-error')).toHaveTextContent(
      '索引或网络暂时不可用，请稍后重试。',
    )
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()
  })

  it('supports @ mode on single @, strips @ when querying, and filters hits by entity pill', async () => {
    const requestedUrls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requestedUrls.push(String(input))
      return new Response(
        JSON.stringify({
          query: '',
          scope: 'all',
          total: 2,
          counts: { assets: 1, tasks: 0, topics: 0, projects: 1, digests: 0, tags: 0 },
          hits: [
            { entity_kind: 'asset', id: 'ast_1', title: 'SVG Wave', snippet: 'Vector', route: '/library?asset=ast_1' },
            { entity_kind: 'project', id: 'prj_1', title: 'Storyboard Kit', snippet: 'Doc', route: '/build?project=prj_1' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const onSelectHit = vi.fn()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <SpotlightPreviewPopover query="@" onSelectHit={onSelectHit} onViewAll={() => undefined} />
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('spotlight-at-filters')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('spotlight-hit-ast_1')).toBeInTheDocument()
      expect(screen.getByTestId('spotlight-hit-prj_1')).toBeInTheDocument()
    })
    expect(requestedUrls.some((u) => !u.includes('q=%40'))).toBe(true)

    fireEvent.click(screen.getByTestId('spotlight-at-filter-projects'))
    expect(screen.queryByTestId('spotlight-hit-ast_1')).not.toBeInTheDocument()
    expect(screen.getByTestId('spotlight-hit-prj_1')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('spotlight-hit-prj_1'))
    expect(onSelectHit).toHaveBeenCalledWith(expect.objectContaining({ route: '/build?project=prj_1' }))
  })

  it('supports / quick route jumps in Spotlight', () => {
    const onSelectHit = vi.fn()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <SpotlightPreviewPopover query="/music" onSelectHit={onSelectHit} onViewAll={() => undefined} />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('spotlight-slash-routes')).toBeInTheDocument()
    const musicRow = screen.getByTestId('spotlight-route-music')
    expect(musicRow).toHaveTextContent('/music')
    fireEvent.click(musicRow)
    expect(onSelectHit).toHaveBeenCalledWith(expect.objectContaining({ route: '/music' }))
  })
})
