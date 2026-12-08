import { createRef } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { LeftRail } from './LeftRail'
import { LeftRailCollapsed } from './LeftRailCollapsed'
import { RightDrawerHost } from './RightDrawerHost'
import { ThemeSwitcher } from './ThemeSwitcher'
import { TopQueryBar } from './TopQueryBar'

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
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

function renderDrawer() {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/library']}>
        <RightDrawerHost isLibraryRoute={true} urlParams={{}} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('RightDrawerHost macOS floating glass hover-peek & pinned card state machine', () => {
  it('opens true floating glass peek drawer after 120ms hover and retracts after 260ms leave', () => {
    renderDrawer()

    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(screen.getByTestId('right-edge-zone')).toBeInTheDocument()
    expect(screen.getByTestId('right-edge-handle')).toBeInTheDocument()

    // Hover edge zone: should not open before 120ms
    fireEvent.mouseEnter(screen.getByTestId('right-edge-zone'))
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()

    // Passes 120ms -> opens floating glass peek card
    act(() => {
      vi.advanceTimersByTime(30)
    })
    const peek = screen.getByTestId('right-inspector-peek')
    expect(peek).toBeInTheDocument()
    expect(peek.className).toContain('weft-glass-float')
    expect(peek.className).toContain('rounded-[18px]')
    expect(peek.className).toContain('inset-y-3')
    expect(peek.className).toContain('right-3')
    expect(peek.className).toContain('w-[360px]')

    // Mouse leaves peek drawer -> retracts after 260ms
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
    renderDrawer()

    fireEvent.click(screen.getByTestId('right-edge-handle'))
    const peek = screen.getByTestId('right-inspector-peek')
    expect(peek).toBeInTheDocument()

    // Focus inside peek drawer prevents retract on mouse leave
    const tabBtn = screen.getByTestId('inspector-tab-ai')
    fireEvent.focus(tabBtn)
    fireEvent.mouseLeave(peek)
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    // While streaming, blurring still keeps peek locked open
    act(() => {
      useUIStore.getState().setAgentStreaming(true)
    })
    fireEvent.blur(tabBtn)
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    // Ending streaming retracts after 260ms
    act(() => {
      useUIStore.getState().setAgentStreaming(false)
    })
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()
  })

  it('snaps cleanly between peek glass card, pinned 320px macOS stage card, and collapsed modes', () => {
    renderDrawer()

    fireEvent.click(screen.getByTestId('right-edge-handle'))
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    // Pin from peek header -> 320px macOS rounded stage card
    fireEvent.click(screen.getByTestId('right-drawer-pin-btn'))
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    const pinned = screen.getByTestId('right-inspector')
    expect(pinned).toBeInTheDocument()
    expect(pinned.className).toContain('weft-stage')
    expect(pinned.className).toContain('rounded-[16px]')
    expect(pinned.className).toContain('w-[320px]')
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()

    // Collapse back to edge hover-peek
    fireEvent.click(screen.getByTestId('right-drawer-collapse-btn'))
    expect(useUIStore.getState().rightDrawerMode).toBe('collapsed')
    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(screen.getByTestId('right-edge-handle')).toBeInTheDocument()
  })
})

describe('LeftRailCollapsed 60px icon rail, LeftRail dedup & TopQueryBar cardScale', () => {
  it('renders 60px floating icon rail with all 7 primary icons and expands sidebar on click', () => {
    useUIStore.setState({ sidebarCollapsed: true })
    render(
      <MemoryRouter initialEntries={['/build']}>
        <LeftRailCollapsed />
      </MemoryRouter>,
    )

    const rail = screen.getByTestId('left-rail-collapsed')
    expect(rail.className).toContain('w-[60px]')
    expect(rail.className).toContain('rounded-[16px]')
    expect(rail.className).toContain('weft-glass')

    for (const id of ['all', 'sparks', 'tags', 'build', 'monetize', 'insights', 'ai']) {
      expect(screen.getByTestId(`collapsed-nav-${id}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('collapsed-nav-build')).toHaveAttribute('aria-current', 'page')

    fireEvent.click(screen.getByTestId('left-rail-expand-btn'))
    expect(useUIStore.getState().sidebarCollapsed).toBe(false)
  })

  it('removes duplicate untagged row under Media Types in LeftRail', async () => {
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

    await waitFor(() => {
      expect(screen.getAllByText('待打标')).toHaveLength(1)
    })
  })

  it('switches cardScale (sm/md/lg) via TopQueryBar SegmentedPill on Library route', () => {
    const inputRef = createRef<HTMLInputElement>()
    render(
      <MemoryRouter initialEntries={['/library']}>
        <TopQueryBar searchInputRef={inputRef} />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('card-scale-sm')).toBeInTheDocument()
    expect(screen.getByTestId('card-scale-md')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('card-scale-lg')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('card-scale-lg'))
    expect(useUIStore.getState().cardScale).toBe('lg')

    fireEvent.click(screen.getByTestId('card-scale-sm'))
    expect(useUIStore.getState().cardScale).toBe('sm')
  })
})

describe('ThemeSwitcher 4-palette selector', () => {
  it('switches across light, dark, sage, and sand themes and sets data-theme', () => {
    render(<ThemeSwitcher />)

    fireEvent.click(screen.getByTestId('theme-switcher-btn'))
    expect(screen.getByTestId('theme-switcher-popover')).toBeInTheDocument()
    expect(screen.getByTestId('theme-option-light')).toBeInTheDocument()
    expect(screen.getByTestId('theme-option-dark')).toBeInTheDocument()
    expect(screen.getByTestId('theme-option-sage')).toBeInTheDocument()
    expect(screen.getByTestId('theme-option-sand')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('theme-option-sage'))
    expect(useUIStore.getState().theme).toBe('sage')
    expect(document.documentElement.dataset.theme).toBe('sage')

    fireEvent.click(screen.getByTestId('theme-switcher-btn'))
    fireEvent.click(screen.getByTestId('theme-option-sand'))
    expect(useUIStore.getState().theme).toBe('sand')
    expect(document.documentElement.dataset.theme).toBe('sand')
  })
})
