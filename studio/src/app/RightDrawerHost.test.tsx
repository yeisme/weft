import { createRef } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import {
  LEFT_DRAWER_WIDTH_DEFAULT,
  RIGHT_DRAWER_WIDTH_DEFAULT,
  useUIStore,
} from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { LeftDrawerHost } from './LeftDrawerHost'
import { LeftRail } from './LeftRail'
import { RightDrawerHost } from './RightDrawerHost'
import { TopQueryBar } from './TopQueryBar'

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    leftDrawerPeeking: false,
    leftDrawerWidth: LEFT_DRAWER_WIDTH_DEFAULT,
    cardScale: 'md',
    viewMode: 'justified',
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    rightDrawerWidth: RIGHT_DRAWER_WIDTH_DEFAULT,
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
  vi.restoreAllMocks()
})

function renderRightDrawer(route = '/library', isLibraryRoute = true) {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <RightDrawerHost isLibraryRoute={isLibraryRoute} urlParams={{}} />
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

describe('RightDrawerHost unified docked rail & free drag-resize (single top-bar toggle, zero floating edge handles)', () => {
  it('renders nothing inside the main canvas when collapsed and expands cleanly via shortcut or top bar', () => {
    renderRightDrawer()

    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()
    expect(screen.queryByTestId('right-edge-zone')).not.toBeInTheDocument()
    expect(screen.queryByTestId('right-edge-handle')).not.toBeInTheDocument()

    // Cmd/Ctrl+. expands the full docked rail
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    expect(useUIStore.getState().inspectorOpen).toBe(true)

    const rail = screen.getByTestId('right-inspector')
    expect(rail).toBeInTheDocument()
    expect(rail).toHaveStyle({ width: '340px' })

    // Wide Mode toggle is completely gone; only the single collapse control remains
    expect(screen.queryByTestId('right-drawer-wide-toggle')).toBeNull()
    expect(screen.queryByTestId('right-drawer-pin-btn')).toBeNull()
    const actionsWrap = screen.getByTestId('right-drawer-collapse-btn').parentElement!
    expect(within(actionsWrap).getAllByRole('button')).toHaveLength(1)

    fireEvent.click(screen.getByTestId('right-drawer-collapse-btn'))
    expect(useUIStore.getState().rightDrawerMode).toBe('collapsed')
    expect(useUIStore.getState().inspectorOpen).toBe(false)
    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(screen.queryByTestId('right-edge-handle')).not.toBeInTheDocument()
  })

  it('lets the input method finish before Escape returns from an overlay to its opener', () => {
    const width = window.innerWidth
    const opener = document.createElement('button')
    document.body.append(opener)
    try {
      Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true })
      renderRightDrawer()
      opener.focus()
      fireEvent.keyDown(window, { key: '.', metaKey: true })
      const panel = screen.getByTestId('right-inspector')
      expect(panel).toHaveFocus()
      fireEvent.keyDown(panel, { key: 'Escape', isComposing: true })
      fireEvent.keyDown(panel, { key: 'Escape', keyCode: 229 })
      expect(panel).toHaveFocus()
      fireEvent.keyDown(panel, { key: 'Escape' })
      expect(screen.queryByTestId('right-inspector')).toBeNull()
      expect(opener).toHaveFocus()
    } finally {
      opener.remove()
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
    }
  })

  it('supports free drag resize (280-680px), keyboard resize, double-click reset, and remembers width across collapse', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    renderRightDrawer()

    fireEvent.keyDown(window, { key: '.', metaKey: true })
    const rail = screen.getByTestId('right-inspector')
    const resizer = screen.getByTestId('right-drawer-resizer')
    expect(resizer).toHaveAttribute('role', 'separator')
    expect(resizer).toHaveAttribute('aria-valuemin', '280')
    expect(rail).toHaveStyle({ width: '340px' })

    // Drag wider
    fireEvent.pointerDown(resizer, { button: 0, clientX: 1000 })
    expect(rail).toHaveAttribute('data-resizing', 'true')
    fireEvent.pointerMove(window, { clientX: 830 })
    expect(useUIStore.getState().rightDrawerWidth).toBe(510)
    expect(localStorage.getItem('weft-right-drawer-width')).toBe('510')
    expect(rail).toHaveStyle({ width: '510px' })
    fireEvent.pointerUp(window)
    expect(rail).not.toHaveAttribute('data-resizing')

    // Drag narrower down to 280px min clamp
    fireEvent.pointerDown(resizer, { button: 0, clientX: 900 })
    fireEvent.pointerMove(window, { clientX: 1300 })
    expect(useUIStore.getState().rightDrawerWidth).toBe(280)
    expect(rail).toHaveStyle({ width: '280px' })
    fireEvent.pointerUp(window)

    // Keyboard resize
    fireEvent.keyDown(resizer, { key: 'ArrowLeft' })
    expect(useUIStore.getState().rightDrawerWidth).toBe(304)
    fireEvent.keyDown(resizer, { key: 'ArrowRight' })
    expect(useUIStore.getState().rightDrawerWidth).toBe(280)

    // Collapse & re-expand remembers 280px width
    fireEvent.click(screen.getByTestId('right-drawer-collapse-btn'))
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(screen.getByTestId('right-inspector')).toHaveStyle({ width: '280px' })

    // Double-click resets to 340px default
    fireEvent.doubleClick(screen.getByTestId('right-drawer-resizer'))
    expect(useUIStore.getState().rightDrawerWidth).toBe(340)
    expect(localStorage.getItem('weft-right-drawer-width')).toBe('340')
  })

  it('opens the docked rail from code: for the details, and for a conversation that is kept in it', () => {
    useUIStore.setState({ agentDocked: true })
    renderRightDrawer()
    act(() => {
      useUIStore.getState().setInspectorTab('details')
    })
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    expect(useUIStore.getState().inspectorOpen).toBe(true)

    act(() => {
      useUIStore.getState().setRightDrawerMode('collapsed')
    })
    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()

    act(() => {
      useUIStore.getState().revealAiDrawer('thread')
    })
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
    expect(useUIStore.getState().inspectorTab).toBe('ai')
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
  })

  it('leaves the rail closed when the conversation is not docked: it opens over the page instead', () => {
    useUIStore.setState({ agentDocked: false, agentPanel: null })
    renderRightDrawer()
    act(() => {
      useUIStore.getState().revealAiDrawer('thread')
    })
    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(useUIStore.getState().agentPanel).toBe('thread')
  })
})

describe('Symmetrical LeftDrawerHost drag-resize, collapse/expand, LeftRail Search & TopQueryBar', () => {
  it('supports free drag resize (200-340px), keyboard resize, double-click reset, and click-to-expand collapse', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    renderLeftDrawer()

    const rail = screen.getByTestId('left-rail')
    expect(rail).toHaveStyle({ width: '240px' })

    const resizer = screen.getByTestId('left-drawer-resizer')
    expect(resizer).toHaveAttribute('role', 'separator')
    expect(resizer).toHaveAttribute('aria-valuemin', '200')
    expect(resizer).toHaveAttribute('aria-valuemax', '340')

    // Drag wider
    fireEvent.pointerDown(resizer, { button: 0, clientX: 240 })
    expect(rail).toHaveAttribute('data-resizing', 'true')
    fireEvent.pointerMove(window, { clientX: 296 })
    expect(useUIStore.getState().leftDrawerWidth).toBe(296)
    expect(localStorage.getItem('weft-left-drawer-width')).toBe('296')
    expect(rail).toHaveStyle({ width: '296px' })
    fireEvent.pointerUp(window)
    expect(rail).not.toHaveAttribute('data-resizing')

    // Never narrower than 200
    fireEvent.pointerDown(resizer, { button: 0, clientX: 296 })
    fireEvent.pointerMove(window, { clientX: 20 })
    expect(rail).toHaveStyle({ width: '200px' })
    fireEvent.pointerMove(window, { clientX: 296 })
    fireEvent.pointerUp(window)

    // Keyboard resize & clamp
    fireEvent.keyDown(resizer, { key: 'ArrowRight' })
    expect(useUIStore.getState().leftDrawerWidth).toBe(320)
    fireEvent.keyDown(resizer, { key: 'ArrowLeft' })
    expect(useUIStore.getState().leftDrawerWidth).toBe(296)

    // Collapse removes LeftRail cleanly without spawning any floating edge handle in the canvas
    fireEvent.click(screen.getByTestId('left-rail-collapse-btn'))
    expect(useUIStore.getState().sidebarCollapsed).toBe(true)
    expect(screen.queryByTestId('left-rail')).not.toBeInTheDocument()
    expect(screen.queryByTestId('left-drawer-peek')).not.toBeInTheDocument()
    expect(screen.queryByTestId('left-edge-handle')).not.toBeInTheDocument()

    // Re-expand remembers 296px width
    act(() => {
      useUIStore.getState().setSidebarCollapsed(false)
    })
    expect(useUIStore.getState().sidebarCollapsed).toBe(false)
    expect(screen.getByTestId('left-rail')).toHaveStyle({ width: '296px' })

    // Double-click resets to 240px default
    fireEvent.doubleClick(screen.getByTestId('left-drawer-resizer'))
    expect(useUIStore.getState().leftDrawerWidth).toBe(240)
    expect(localStorage.getItem('weft-left-drawer-width')).toBe('240')
  })

  it('reaches Playbook and Prototypes from the side bar, and lists the untagged saved search once', async () => {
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

    expect(screen.getByRole('button', { name: '沉淀库' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '更多页面' }))
    expect(screen.getByRole('menuitem', { name: '原型' })).toBeInTheDocument()
    expect(screen.queryByText('全局搜索')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('待打标')).toHaveLength(1)
    })
  })

  it('shows Spotlight instant preview popover & UndoHistoryPopover inside TopQueryBar', async () => {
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

    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    const undoPop = screen.getByTestId('undo-history-popover')
    expect(undoPop).toBeInTheDocument()
    expect(undoPop).toHaveTextContent('调整卡片坐标')
    fireEvent.click(screen.getByTestId('undo-past-item-0'))
    await waitFor(() => {
      expect(undoFn).toHaveBeenCalledTimes(1)
    })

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

  it('shows 1-click TopQueryBar restore buttons only when sidebars are collapsed and expands on click', () => {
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

    expect(screen.queryByTestId('top-expand-left-btn')).toBeNull()
    const expandRight = screen.getByTestId('top-expand-right-btn')
    fireEvent.click(expandRight)
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    expect(useUIStore.getState().inspectorTab).toBe('ai')
    expect(screen.queryByTestId('top-expand-right-btn')).toBeNull()

    act(() => {
      useUIStore.getState().setSidebarCollapsed(true)
    })
    const expandLeft = screen.getByTestId('top-expand-left-btn')
    fireEvent.click(expandLeft)
    expect(useUIStore.getState().sidebarCollapsed).toBe(false)
    expect(screen.queryByTestId('top-expand-left-btn')).toBeNull()
  })
})
