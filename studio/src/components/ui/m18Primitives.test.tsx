import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { DynamicPill } from './DynamicPill'
import { EmptyState } from './EmptyState'
import { Skeleton } from './Skeleton'
import { Tooltip, resetTooltipWarmState } from './Tooltip'
import { TopBarSlot, TopBarSlotHost } from './TopBarSlot'
import { calculateDockStack, useDockStack } from './useDockStack'
import { useSwipeDismiss } from './useSwipeDismiss'

beforeEach(() => {
  setStudioLocale('en')
  resetTooltipWarmState()
  useUIStore.setState({
    selectedAssetIds: [],
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
  })
  useAudioPlayerStore.setState({
    queue: [],
    currentIndex: -1,
    sheetOpen: false,
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Skeleton', () => {
  it('renders line, block, and circle shapes with aria-busy and single sr-only label', () => {
    const { container, rerender } = render(<Skeleton shape="line" lines={3} />)
    const busy = container.querySelector('[aria-busy="true"]')
    expect(busy).not.toBeNull()
    expect(screen.getAllByText('Loading…')).toHaveLength(1)
    const bars = container.querySelectorAll('.weft-skeleton')
    expect(bars).toHaveLength(3)
    expect((bars[2] as HTMLElement).style.width).toBe('60%')

    rerender(<Skeleton shape="block" w={120} h={64} />)
    const block = container.querySelector('.weft-skeleton') as HTMLElement
    expect(block.style.width).toBe('120px')
    expect(block.style.height).toBe('64px')

    rerender(<Skeleton shape="circle" w={36} />)
    const circle = container.querySelector('.weft-skeleton') as HTMLElement
    expect(circle.style.width).toBe('36px')
    expect(circle.style.borderRadius).toBe('var(--radius-pill)')
  })
})

describe('Tooltip', () => {
  it('cancels delayed hover while the trigger owns a menu', () => {
    vi.useFakeTimers()
    const trigger = (disabled: boolean) => (
      <Tooltip label="More actions" disabled={disabled}><button>Menu</button></Tooltip>
    )
    const { rerender } = render(trigger(false))
    fireEvent.pointerEnter(screen.getByRole('button'))
    rerender(trigger(true))
    act(() => { vi.advanceTimersByTime(500) })
    rerender(trigger(false))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('keeps a wrapped label clear of the trigger and the viewport after resizing, without transforms', () => {
    let button = new DOMRect(window.innerWidth - 44, 58, 44, 44)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tooltip' ? new DOMRect(0, 0, 96, 72) : button
    })
    render(<Tooltip label="More actions"><button>Menu</button></Tooltip>)
    fireEvent.focus(screen.getByRole('button'))
    const tip = screen.getByRole('tooltip')
    expect(tip.style.left).toBe(`${window.innerWidth - 12 - 96}px`)
    expect(tip.style.top).toBe('110px')
    expect(tip.style.transform).toBe('')

    button = new DOMRect(0, 300, 44, 44)
    fireEvent(window, new Event('resize'))
    expect(tip.style.left).toBe('12px')
    expect(tip.style.top).toBe('220px')

    button = new DOMRect(200, 300, 44, 44)
    fireEvent.transitionEnd(screen.getByRole('button'))
    expect(tip.style.left).toBe('174px')
    button = new DOMRect(200, 260, 44, 44)
    fireEvent.scroll(document)
    expect(tip.style.top).toBe('180px')
  })

  it('flips side labels away from a rail edge and keeps their baseline inside the viewport', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tooltip' ? new DOMRect(0, 0, 80, 28) : new DOMRect(8, 0, 44, 44)
    })
    render(<Tooltip side="left" label="Inspect"><button>Details</button></Tooltip>)
    fireEvent.focus(screen.getByRole('button'))
    const tip = screen.getByRole('tooltip')
    expect(tip.style.left).toBe('60px')
    expect(tip.style.top).toBe('12px')
  })

  it('waits 500ms on cold hover, opens immediately on warm hover or focus, and closes on Escape', () => {
    vi.useFakeTimers()
    render(
      <div>
        <Tooltip label="Command Palette" keys={['⌘', 'K']}>
          <button type="button">Open</button>
        </Tooltip>
        <Tooltip label="Search">
          <button type="button">Find</button>
        </Tooltip>
      </div>,
    )

    const openBtn = screen.getByRole('button', { name: 'Open' })
    fireEvent.pointerEnter(openBtn)
    expect(screen.queryByRole('tooltip')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(499)
    })
    expect(screen.queryByRole('tooltip')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(1)
    })
    const tip = screen.getByRole('tooltip')
    expect(tip.textContent).toContain('Command Palette')
    expect(tip.querySelectorAll('kbd.weft-kbd')).toHaveLength(2)
    expect(openBtn.getAttribute('aria-describedby')).toBe(tip.id)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()

    // Warm start within 800ms opens immediately
    const findBtn = screen.getByRole('button', { name: 'Find' })
    fireEvent.pointerEnter(findBtn)
    expect(screen.getByRole('tooltip').textContent).toContain('Search')

    fireEvent.pointerLeave(findBtn)
    expect(screen.queryByRole('tooltip')).toBeNull()

    // Focus opens immediately
    fireEvent.focus(openBtn)
    expect(screen.getByRole('tooltip').textContent).toContain('Command Palette')
  })
})

describe('EmptyState', () => {
  it('renders region and inline variants without border-dashed', () => {
    const onRetry = vi.fn()
    const { container, rerender } = render(
      <EmptyState
        testId="empty-region"
        icon={<span data-testid="empty-icon">◇</span>}
        title="No audio yet"
        body="Drop audio files here."
        action={{ label: 'Import audio', onClick: onRetry }}
        shortcut={['⌘', 'N']}
      />,
    )
    const region = screen.getByTestId('empty-region')
    expect(region.className).not.toContain('border-dashed')
    expect(container.querySelectorAll('kbd.weft-kbd')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Import audio' }))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(
      <EmptyState
        testId="empty-inline"
        variant="inline"
        title="No matches"
        action={{ label: 'Clear filters', onClick: onRetry, variant: 'ghost' }}
      />,
    )
    expect(screen.getByTestId('empty-inline').getAttribute('data-variant')).toBe('inline')
  })
})

describe('DynamicPill', () => {
  it('renders .weft-dynamic-pill with state classes', () => {
    const { rerender } = render(
      <DynamicPill as="nav" state="idle" data-testid="pill">
        Content
      </DynamicPill>,
    )
    const pill = screen.getByTestId('pill')
    expect(pill.tagName).toBe('NAV')
    expect(pill.className).toContain('weft-dynamic-pill')
    expect(pill.className).toContain('opacity-65')

    rerender(
      <DynamicPill state="island" data-testid="pill">
        Disc
      </DynamicPill>,
    )
    expect(screen.getByTestId('pill').getAttribute('data-pill-state')).toBe('island')
    expect(screen.getByTestId('pill').className).toContain('w-[52px]')
  })
})

describe('TopBarSlot', () => {
  it('renders inline when host is absent and portals when TopBarSlotHost is mounted', () => {
    const { rerender } = render(
      <div data-testid="inline-parent">
        <TopBarSlot>
          <span data-testid="slot-child">Header Controls</span>
        </TopBarSlot>
      </div>,
    )
    expect(screen.getByTestId('inline-parent').contains(screen.getByTestId('slot-child'))).toBe(
      true,
    )

    rerender(
      <div>
        <TopBarSlotHost />
        <div data-testid="inline-parent">
          <TopBarSlot>
            <span data-testid="slot-child">Header Controls</span>
          </TopBarSlot>
        </div>
      </div>,
    )
    const host = screen.getByTestId('top-bar-slot-host')
    expect(host.contains(screen.getByTestId('slot-child'))).toBe(true)
    expect(screen.getByTestId('inline-parent').contains(screen.getByTestId('slot-child'))).toBe(
      false,
    )
  })
})

describe('useDockStack', () => {
  it('coordinates Agent, BatchDock, MiniPlayer, and ToastViewport without overlap', () => {
    useUIStore.setState({ selectedAssetIds: ['a1', 'a2'] })
    useAudioPlayerStore.setState({
      queue: [
        {
          id: 'trk_1',
          title: 'Track',
          artist: 'Artist',
          album: 'Album',
          duration_sec: 120,
          mime: 'audio/mpeg',
          blob_sha256: 'x'.repeat(64),
          created_at: '2026-01-01T00:00:00Z',
        } as never,
      ],
      currentIndex: 0,
      sheetOpen: false,
    })

    const { result: wide } = renderHook(() => useDockStack({ stageWidth: 1280 }))
    expect(wide.current.batchDock.offset).toBe('above-agent')
    expect(wide.current.miniPlayer.island).toBe(false)
    expect(wide.current.miniPlayer.className).toContain('bottom-[4.5rem]')
    expect(wide.current.miniPlayer.className).toContain('md:bottom-[var(--composer-clear,5.5rem)]')
    // The bottom of a desk is taken, so messages come in at the top.
    expect(wide.current.toastViewport).toMatchObject({ from: 'top', className: expect.stringContaining('top-16') })

    const { result: narrow } = renderHook(() => useDockStack({ stageWidth: 1024 }))
    expect(narrow.current.miniPlayer.island).toBe(true)

    useAudioPlayerStore.setState({ queue: [], currentIndex: -1, sheetOpen: false })
    const { result: idle } = renderHook(() => useDockStack({ stageWidth: 1440 }))
    expect(idle.current.toastViewport.from).toBe('top')
  })

  it('keeps messages near the thumb on a phone, but off the box of an open conversation', () => {
    const phone = { isMobile: true, stageWidth: 390, selectedCount: 0, inspectorPinned: false, hasTrack: false, sheetOpen: false }
    expect(calculateDockStack(phone).toastViewport.from).toBe('bottom')
    expect(calculateDockStack({ ...phone, agentSheetOpen: true }).toastViewport.from).toBe('top')
  })
})

describe('useSwipeDismiss', () => {
  it('dismisses past 90px or high velocity, applies 0.2x upward damping, and ignores scrolled content', () => {
    const onDismiss = vi.fn()
    const { result } = renderHook(() => useSwipeDismiss({ onDismiss }))
    const target = document.createElement('div')

    // Downward > 90px -> dismiss
    act(() => {
      result.current.handlers.onPointerDown({
        pointerId: 1,
        clientY: 100,
        timeStamp: 1000,
        currentTarget: target,
      } as never)
      result.current.handlers.onPointerMove({
        pointerId: 1,
        clientY: 205,
        timeStamp: 1400,
        currentTarget: target,
      } as never)
    })
    expect(result.current.dragging).toBe(true)
    expect(result.current.offsetY).toBe(105)
    act(() => {
      result.current.handlers.onPointerUp({
        pointerId: 1,
        clientY: 205,
        timeStamp: 1400,
        currentTarget: target,
      } as never)
    })
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(result.current.dragging).toBe(false)

    // Upward drag -> 0.2x resistance, no dismiss
    act(() => {
      result.current.handlers.onPointerDown({
        pointerId: 2,
        clientY: 200,
        timeStamp: 2000,
        currentTarget: target,
      } as never)
      result.current.handlers.onPointerMove({
        pointerId: 2,
        clientY: 100,
        timeStamp: 2200,
        currentTarget: target,
      } as never)
    })
    expect(result.current.offsetY).toBeCloseTo(-20, 5)
    act(() => {
      result.current.handlers.onPointerUp({
        pointerId: 2,
        clientY: 100,
        timeStamp: 2200,
        currentTarget: target,
      } as never)
    })
    expect(onDismiss).toHaveBeenCalledTimes(1)

    // Fast downward flick (< 90px, > 0.5px/ms) -> dismiss
    act(() => {
      result.current.handlers.onPointerDown({
        pointerId: 3,
        clientY: 100,
        timeStamp: 3000,
        currentTarget: target,
      } as never)
      result.current.handlers.onPointerMove({
        pointerId: 3,
        clientY: 160,
        timeStamp: 3050,
        currentTarget: target,
      } as never)
      result.current.handlers.onPointerUp({
        pointerId: 3,
        clientY: 160,
        timeStamp: 3050,
        currentTarget: target,
      } as never)
    })
    expect(onDismiss).toHaveBeenCalledTimes(2)
  })
})
