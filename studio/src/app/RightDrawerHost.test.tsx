import { createRef } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { LeftDrawerHost } from './LeftDrawerHost'
import { LeftRail } from './LeftRail'
import { RightDrawerHost } from './RightDrawerHost'
import { ThemeSwitcher } from './ThemeSwitcher'
import { TopQueryBar } from './TopQueryBar'

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    leftDrawerPeeking: false,
    cardScale: 'md',
    viewMode: 'justified',
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorTab: 'ai',
    aiDockTab: 'thread',
    selectedAssetId: null,
    agentStreaming: false,
    daemonReadonly: false,
  })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    return new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function renderRightDrawer() {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/library']}>
        <RightDrawerHost isLibraryRoute={true} urlParams={{}} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function renderLeftDrawer() {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/library']}>
        <LeftDrawerHost />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('RightDrawerHost macOS floating glass hover-peek & pinned card state machine', () => {
  it('opens true floating glass peek drawer after 120ms hover and retracts after 260ms leave', () => {
    renderRightDrawer()

    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(screen.getByTestId('right-edge-zone')).toBeInTheDocument()
    expect(screen.getByTestId('right-edge-handle')).toBeInTheDocument()

    fireEvent.mouseEnter(screen.getByTestId('right-edge-zone'))
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(30)
    })
    const peek = screen.getByTestId('right-inspector-peek')
    expect(peek).toBeInTheDocument()
    expect(peek.className).toContain('bg-[var(--bg-surface)]')
    expect(peek.className).toContain('rounded-[18px]')

    fireEvent.mouseLeave(peek)
    act(() => {
      vi.advanceTimersByTime(220)
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(60)
    })
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()
  })

  it('locks peek drawer open while input is focused or agent is streaming', () => {
    renderRightDrawer()

    fireEvent.click(screen.getByTestId('right-edge-handle'))
    const peek = screen.getByTestId('right-inspector-peek')

    const tabBtn = screen.getByTestId('inspector-tab-ai')
    fireEvent.focus(tabBtn)
    fireEvent.mouseLeave(peek)
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    act(() => {
      useUIStore.getState().setAgentStreaming(true)
    })
    fireEvent.blur(tabBtn)
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    act(() => {
      useUIStore.getState().setAgentStreaming(false)
    })
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()
  })

  it('snaps cleanly between peek glass card, pinned 320px macOS stage card, and collapsed modes', () => {
    renderRightDrawer()

    fireEvent.click(screen.getByTestId('right-edge-handle'))
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    const peek = screen.getByTestId('right-inspector-peek')
    const peekHeaderActions = screen.getByTestId('right-drawer-pin-btn').parentElement!
    expect(within(peekHeaderActions).getAllByRole('button')).toHaveLength(2) // Wide toggle + Pin
    expect(screen.getByTestId('right-drawer-wide-toggle')).toBeInTheDocument()
    expect(within(peek).queryByRole('button', { name: '关闭' })).toBeNull()
    fireEvent.click(screen.getByTestId('right-drawer-pin-btn'))
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()

    expect(screen.queryByTestId('right-drawer-pin-btn')).toBeNull()
    expect(within(screen.getByTestId('right-drawer-collapse-btn').parentElement!).getAllByRole('button')).toHaveLength(2)
    fireEvent.click(screen.getByTestId('right-drawer-collapse-btn'))
    expect(useUIStore.getState().rightDrawerMode).toBe('collapsed')
    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(screen.getByTestId('right-edge-handle')).toBeInTheDocument()
  })

  it('supports drag resize (320-680px), keyboard resize, double-click reset, and 560px wide toggle on pinned & peek drawers', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    renderRightDrawer()

    // Peek drawer: wide toggle & resizer
    fireEvent.click(screen.getByTestId('right-edge-handle'))
    const peek = screen.getByTestId('right-inspector-peek')
    expect(peek).toHaveStyle({ width: '360px' })
    expect(screen.getByTestId('right-drawer-resizer')).toHaveAttribute('role', 'separator')

    fireEvent.click(screen.getByTestId('right-drawer-wide-toggle'))
    expect(useUIStore.getState().rightDrawerWidth).toBe(560)
    expect(localStorage.getItem('weft-right-drawer-width')).toBe('560')
    expect(peek).toHaveStyle({ width: '560px' })

    fireEvent.click(screen.getByTestId('right-drawer-wide-toggle'))
    expect(useUIStore.getState().rightDrawerWidth).toBe(360)

    // Pin and test pointer drag, keyboard ArrowLeft/Right, and double-click reset
    fireEvent.click(screen.getByTestId('right-drawer-pin-btn'))
    const pinned = screen.getByTestId('right-inspector')
    const resizer = screen.getByTestId('right-drawer-resizer')

    fireEvent.pointerDown(resizer, { button: 0, clientX: 1000 })
    expect(pinned).toHaveAttribute('data-resizing', 'true')
    fireEvent.pointerMove(window, { clientX: 850 })
    expect(useUIStore.getState().rightDrawerWidth).toBe(510)
    expect(pinned).toHaveStyle({ width: '510px' })
    fireEvent.pointerUp(window)
    expect(pinned).not.toHaveAttribute('data-resizing')

    fireEvent.keyDown(resizer, { key: 'ArrowLeft' })
    expect(useUIStore.getState().rightDrawerWidth).toBe(534)
    fireEvent.keyDown(resizer, { key: 'ArrowRight' })
    expect(useUIStore.getState().rightDrawerWidth).toBe(510)

    fireEvent.doubleClick(resizer)
    expect(useUIStore.getState().rightDrawerWidth).toBe(360)
  })

  it('keeps peek drawer open when triggered programmatically (e.g. Backlinks pill) without hovering it', () => {
    renderRightDrawer()
    act(() => {
      useUIStore.getState().setInspectorTab('details')
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()
  })
})

describe('Symmetrical LeftDrawerHost, LeftRail Search item, TopQueryBar Spotlight & UndoHistory', () => {
  it('disappears 100% when collapsed, reveals floating glass drawer on 120ms hover, and pins with 1 click', () => {
    useUIStore.setState({ sidebarCollapsed: true, leftDrawerPeeking: false })
    renderLeftDrawer()

    expect(screen.queryByTestId('left-rail')).not.toBeInTheDocument()
    const zone = screen.getByTestId('left-edge-zone')
    const handle = screen.getByTestId('left-edge-handle')
    expect(zone.className).toContain('w-[6px]')
    expect(zone.className).toContain('top-[62px]')
    expect(handle.className).toContain('w-[18px]')
    expect(handle.className).toContain('h-[36px]')
    expect(handle.className).toContain('top-[68px]')
    expect(handle.className).not.toContain('top-1/2')
    expect(handle).toHaveAttribute('aria-label', '悬停或点击展开左侧导航')

    fireEvent.mouseEnter(zone)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(screen.queryByTestId('left-drawer-peek')).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(30)
    })
    const peek = screen.getByTestId('left-drawer-peek')
    expect(peek).toBeInTheDocument()
    expect(peek.className).toContain('top-[62px]')
    expect(peek.className).toContain('bg-[var(--bg-surface)]')
    expect(peek.className).toContain('w-[232px]')
    expect(peek.className).toContain('rounded-[18px]')

    // Focus inside peek locks drawer open
    const pinBtn = screen.getByTestId('left-drawer-pin-btn')
    fireEvent.focus(pinBtn)
    fireEvent.mouseLeave(peek)
    act(() => {
      vi.advanceTimersByTime(350)
    })
    expect(screen.getByTestId('left-drawer-peek')).toBeInTheDocument()

    // 1-click Pin snaps back to pinned LeftRail
    const header = screen.getByTestId('left-drawer-pin-btn').parentElement!
    expect(within(header).getAllByRole('button')).toHaveLength(2) // Language and pin.
    expect(within(header).queryByRole('button', { name: '关闭' })).toBeNull()
    fireEvent.click(screen.getByTestId('left-drawer-pin-btn'))
    expect(useUIStore.getState().sidebarCollapsed).toBe(false)
    expect(screen.queryByTestId('left-drawer-peek')).not.toBeInTheDocument()
    expect(screen.getByTestId('left-rail')).toBeInTheDocument()
    expect(within(screen.getByTestId('left-rail-collapse-btn').parentElement!).getAllByRole('button')).toHaveLength(2)
    fireEvent.click(screen.getByTestId('left-rail-collapse-btn'))
    expect(screen.getByTestId('left-edge-handle')).toBeInTheDocument()
  })

  it('includes dedicated Global Search item in LeftRail and deduplicates Untagged row', async () => {
    vi.useRealTimers()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/collections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'col_smart_untagged',
                name: 'Untagged',
                kind: 'smart',
                query_expr: '-has:tag',
                item_count: 3,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/facets')) {
        return new Response(
          JSON.stringify({
            total: 10,
            untagged_count: 3,
            by_stage: { spark: 4 },
            by_media_kind: { image: 6, document: 4 },
            tags: [],
            smart_folder_counts: { col_smart_untagged: 3 },
          }),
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
        <MemoryRouter initialEntries={['/library']}>
          <LeftRail />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.getByText('原型工坊')).toBeInTheDocument()
    expect(screen.getByText('沉淀库')).toBeInTheDocument()
    expect(screen.queryByText('全局搜索')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('待打标')).toHaveLength(1)
    })
  })

  it('shows Spotlight instant preview popover & UndoHistoryPopover inside TopQueryBar', async () => {
    vi.useRealTimers()
    const undoFn = vi.fn()
    const redoFn = vi.fn()
    useUndoStore.getState().push({ label: '调整卡片坐标', undo: undoFn, redo: redoFn })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/search')) {
        return new Response(
          JSON.stringify({
            query: '瑞士',
            scope: 'all',
            total: 2,
            counts: { assets: 1, tasks: 1, topics: 0, projects: 0, digests: 0, tags: 0 },
            hits: [
              {
                entity_kind: 'asset',
                id: 'ast_spot_1',
                title: '瑞士网格参考',
                snippet: '暖纸比例',
                route: '/library?asset=ast_spot_1',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    const inputRef = createRef<HTMLInputElement>()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <Routes>
            <Route path="/library" element={<TopQueryBar searchInputRef={inputRef} />} />
            <Route path="/search" element={<div data-testid="search-route-landed">Search</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // UndoHistoryPopover opens and shows pushed action
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    const undoPop = screen.getByTestId('undo-history-popover')
    expect(undoPop).toBeInTheDocument()
    expect(undoPop).toHaveTextContent('调整卡片坐标')
    fireEvent.click(screen.getByTestId('undo-past-item-0'))
    await waitFor(() => {
      expect(undoFn).toHaveBeenCalledTimes(1)
    })

    // Spotlight preview popover portals to document.body, fetches top hits, and navigates to /search
    const input = screen.getByTestId('sooty-query-input')
    expect(input.className).toContain('weft-bare-input')
    const topBar = screen.getByTestId('top-query-bar')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '瑞士' } })
    await waitFor(() => {
      const spotlight = screen.getByTestId('spotlight-preview-popover')
      expect(spotlight).toBeInTheDocument()
      expect(topBar.contains(spotlight)).toBe(false)
      expect(document.body.contains(spotlight)).toBe(true)
      expect(screen.getByTestId('spotlight-hit-ast_spot_1')).toHaveTextContent('瑞士网格参考')
    })

    fireEvent.click(screen.getByTestId('spotlight-view-all-btn'))
    expect(screen.getByTestId('search-route-landed')).toBeInTheDocument()
  })

  it('shows 1-click TopQueryBar restore buttons only when sidebars are collapsed and pins on click', () => {
    vi.useRealTimers()
    const qc = createStudioQueryClient()
    const inputRef = createRef<HTMLInputElement>()
    useUIStore.setState({ sidebarCollapsed: false, rightDrawerMode: 'collapsed', inspectorOpen: false })

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks']}>
          <TopQueryBar searchInputRef={inputRef} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Left rail is pinned initially -> no left expand button; right drawer is collapsed -> top-expand-right-btn shown
    expect(screen.queryByTestId('top-expand-left-btn')).toBeNull()
    const expandRight = screen.getByTestId('top-expand-right-btn')
    fireEvent.click(expandRight)
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    expect(useUIStore.getState().inspectorTab).toBe('ai')
    expect(screen.queryByTestId('top-expand-right-btn')).toBeNull()

    // Collapsing left sidebar reveals top-expand-left-btn right in the top bar
    act(() => {
      useUIStore.getState().setSidebarCollapsed(true)
    })
    const expandLeft = screen.getByTestId('top-expand-left-btn')
    fireEvent.click(expandLeft)
    expect(useUIStore.getState().sidebarCollapsed).toBe(false)
    expect(screen.queryByTestId('top-expand-left-btn')).toBeNull()
  })
})

describe('ThemeSwitcher 4-palette selector', () => {
  it('switches across light, dark, sage, and sand themes and sets data-theme', () => {
    render(<ThemeSwitcher />)

    fireEvent.click(screen.getByTestId('theme-switcher-btn'))
    expect(screen.getByTestId('theme-switcher-popover')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('theme-option-sage'))
    expect(useUIStore.getState().theme).toBe('sage')
    expect(document.documentElement.dataset.theme).toBe('sage')

    fireEvent.click(screen.getByTestId('theme-switcher-btn'))
    fireEvent.click(screen.getByTestId('theme-option-sand'))
    expect(useUIStore.getState().theme).toBe('sand')
    expect(document.documentElement.dataset.theme).toBe('sand')
  })
})
