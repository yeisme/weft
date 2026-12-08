import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { RightDrawerHost } from './RightDrawerHost'
import { ThemeSwitcher } from './ThemeSwitcher'

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUIStore.setState({
    theme: 'light',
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

describe('RightDrawerHost Cursor/Arc hover-peek & pin state machine', () => {
  it('opens translucent peek drawer after 120ms hover and retracts after 260ms leave', () => {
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

    // Passes 120ms -> opens peek drawer
    act(() => {
      vi.advanceTimersByTime(30)
    })
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    // Mouse leaves peek drawer -> retracts after 260ms
    fireEvent.mouseLeave(screen.getByTestId('right-inspector-peek'))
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

  it('snaps cleanly between peek, pinned, and collapsed modes', () => {
    renderDrawer()

    fireEvent.click(screen.getByTestId('right-edge-handle'))
    expect(screen.getByTestId('right-inspector-peek')).toBeInTheDocument()

    // Pin from peek header -> flush 312px right-inspector
    fireEvent.click(screen.getByTestId('right-drawer-pin-btn'))
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
    expect(screen.queryByTestId('right-inspector-peek')).not.toBeInTheDocument()

    // Collapse back to edge hover-peek
    fireEvent.click(screen.getByTestId('right-drawer-collapse-btn'))
    expect(useUIStore.getState().rightDrawerMode).toBe('collapsed')
    expect(screen.queryByTestId('right-inspector')).not.toBeInTheDocument()
    expect(screen.getByTestId('right-edge-handle')).toBeInTheDocument()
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
