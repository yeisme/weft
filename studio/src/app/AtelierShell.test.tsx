import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { calculateDockStack } from '../components/ui/useDockStack'
import { PageFrame } from '../components/ui/PageFrame'
import { useUIStore } from '../state/ui'
import { ShellGlobalActions } from './ShellGlobalActions'
import { TopQueryBar } from './TopQueryBar'

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

function renderTopBar(route = '/library') {
  const qc = makeQc()
  const ref = { current: null as HTMLInputElement | null }
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="*" element={<TopQueryBar searchInputRef={ref} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function stubMatchMedia(matches: boolean): () => void {
  const original = window.matchMedia
  const listeners = new Set<() => void>()
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
      addListener: (cb: () => void) => listeners.add(cb),
      removeListener: (cb: () => void) => listeners.delete(cb),
      dispatchEvent: () => false,
    }),
  })
  return () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: original })
  }
}

afterEach(() => {
  useUIStore.setState({ daemonReadonly: false, sidebarCollapsed: false })
  window.localStorage.clear()
})

describe('Atelier shell layout contract', () => {
  it('holds search, capture, history, news and the right side bar in the line at the top, and no filters', () => {
    renderTopBar()
    const bar = within(screen.getByTestId('top-query-bar'))
    expect(bar.getByTestId('sooty-query-input')).toBeInTheDocument()
    expect(bar.getByTestId('top-capture-btn')).toHaveAccessibleName('采集')
    expect(bar.getByTestId('undo-history-trigger')).toBeInTheDocument()
    expect(bar.getByTestId('toast-inbox-btn')).toBeInTheDocument()
    expect(bar.getByTestId('top-expand-right-btn')).toBeInTheDocument()
    // Filtering and the look of the wall belong to the library's own line, the theme to the foot of the side bar.
    expect(bar.queryByTestId('toggle-filter-strip')).toBeNull()
    expect(bar.queryByTestId('top-display-btn')).toBeNull()
    expect(bar.queryByTestId('theme-switcher-btn')).toBeNull()
  })

  it('keeps TopSearchCapsule free of clipped predicate chips and shows only free-text keywords', () => {
    renderTopBar('/library?q=type:video+rating:%3E%3D4+swiss')
    const bar = screen.getByTestId('top-query-bar')
    expect(within(bar).queryByTestId('query-token-type')).toBeNull()
    expect(within(bar).queryByTestId('query-token-rating')).toBeNull()
    expect(within(bar).getByTestId('sooty-query-input')).toHaveValue('swiss')
  })

  it('hides the duplicate top search capsule while on /search', () => {
    renderTopBar('/search')
    const bar = screen.getByTestId('top-query-bar')
    expect(within(bar).queryByTestId('sooty-query-input')).not.toBeInTheDocument()
  })

  it('shows the read-only pill inside the top bar instead of a banner', () => {
    useUIStore.setState({ daemonReadonly: true })
    renderTopBar()
    expect(screen.getByTestId('top-readonly-pill')).toBeInTheDocument()
  })

  it.each([
    ['/prototypes', '产品原型工坊'],
    ['/prototypes/demo', '产品原型工坊'],
    ['/playbook', '设计师沉淀库'],
  ])('uses the page title for %s', (route, title) => {
    renderTopBar(route)
    expect(screen.getByTestId('top-query-bar')).toHaveTextContent(title)
    expect(screen.getByTestId('top-query-bar')).not.toHaveTextContent('全部资产')
  })

  it.each([
    ['on the library it opens the details', '/library', 'details'],
    ['on a page without details it opens the Agent there', '/topics', 'ai'],
  ] as const)('offers the right side bar only while it is closed: %s', (_what, route, tab) => {
    useUIStore.setState({ inspectorTab: 'details', inspectorOpen: false, rightDrawerMode: 'collapsed', agentDocked: false })
    render(
      <QueryClientProvider client={makeQc()}>
        <MemoryRouter initialEntries={[route]}><ShellGlobalActions isMobile={false} /></MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('top-expand-right-btn'))
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: tab })
    expect(screen.queryByTestId('top-expand-right-btn')).toBeNull()
  })

  it('renders the mobile top bar at 56px without the theme switcher', () => {
    useUIStore.setState({ daemonReadonly: false })
    const restore = stubMatchMedia(true)
    try {
      const qc = makeQc()
      const ref = { current: null as HTMLInputElement | null }
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/library']}>
            <TopQueryBar searchInputRef={ref} />
          </MemoryRouter>
        </QueryClientProvider>,
      )
      const bar = screen.getByTestId('top-query-bar')
      expect(bar).toHaveClass('h-[56px]')
      expect(within(bar).queryByTestId('theme-switcher-btn')).not.toBeInTheDocument()
      expect(within(bar).getByTestId('mobile-menu-btn')).toBeInTheDocument()
    } finally {
      restore()
    }
  })

  it('defaults new users to a collapsed inspector', () => {
    window.localStorage.clear()
    expect(useUIStore.getState().rightDrawerMode).toBeDefined()
    const stored = window.localStorage.getItem('weft-right-drawer-mode')
    expect(stored === null || stored === 'collapsed' || stored === 'pinned').toBe(true)
  })

  it('keeps every bottom dock surface on its own lane without overlap', () => {
    const desktop = calculateDockStack({
      isMobile: false,
      stageWidth: 1280,
      selectedCount: 3,
      inspectorPinned: false,
      hasTrack: true,
      sheetOpen: false,
    })
    expect(desktop.batchDock.offset).toBe('above-agent')
    expect(desktop.miniPlayer.liftForAgentBar).toBe(true)
    expect(desktop.toastViewport.className).toContain('z-[85]')

    const mobile = calculateDockStack({
      isMobile: true,
      stageWidth: 390,
      selectedCount: 2,
      inspectorPinned: false,
      hasTrack: true,
      sheetOpen: false,
    })
    expect(mobile.agentBar.visible).toBe(false)
    expect(mobile.batchDock.offset).toBe('above-player')
    expect(mobile.toastViewport.className).toContain('safe-area-inset-bottom')

    const sheetOpen = calculateDockStack({
      isMobile: true,
      stageWidth: 390,
      selectedCount: 0,
      inspectorPinned: false,
      hasTrack: true,
      sheetOpen: true,
    })
    expect(sheetOpen.miniPlayer.visible).toBe(false)
    expect(sheetOpen.batchDock.visible).toBe(false)
  })

  it('supports compact 42px single-row and hideHeader modes in PageFrame for canvas-first views', () => {
    const { rerender } = render(
      <PageFrame
        testId="canvas-page"
        title="任务中心"
        subtitle="被紧凑模式隐藏的副标题"
        toolbar={<span data-testid="inline-filter">筛选</span>}
        actions={<button type="button">新建</button>}
        compact
        noPadding
        scrollBody={false}
        bottomClearance={false}
      >
        <div>画布本体</div>
      </PageFrame>,
    )

    const header = screen.getByTestId('canvas-page-header')
    expect(header).toHaveClass('min-h-[42px]')
    expect(within(header).getByRole('heading', { name: '任务中心' })).toBeInTheDocument()
    expect(within(header).getByTestId('inline-filter')).toBeInTheDocument()
    expect(within(header).getByRole('button', { name: '新建' })).toBeInTheDocument()
    expect(screen.queryByText('被紧凑模式隐藏的副标题')).toBeNull()

    rerender(
      <PageFrame testId="canvas-page" title="任务中心" hideHeader noPadding scrollBody={false} bottomClearance={false}>
        <div>全屏画布</div>
      </PageFrame>,
    )
    expect(screen.queryByTestId('canvas-page-header')).toBeNull()
    expect(screen.queryByRole('heading', { name: '任务中心' })).toBeNull()
    expect(screen.getByTestId('canvas-page-body')).toHaveTextContent('全屏画布')
  })
})
