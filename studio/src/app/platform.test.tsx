import { readFileSync } from 'node:fs'
import { useRef } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetTooltipWarmState } from '../components/ui/Tooltip'
import { AssetLightbox } from '../features/vault/AssetLightbox'
import { host } from '../host'
import { useUIStore } from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { asset, daemon } from '../test/library'
import { AppShell } from './AppShell'
import { LeftRail } from './LeftRail'
import { MobileBottomNav } from './MobileBottomNav'
import {
  detectPlatform,
  formatShortcutCombo,
  formatShortcutKeys,
  getPlatformInfo,
  modKeyLabel,
  syncDocumentPlatformAttributes,
} from './platform'
import { RightDrawerHost } from './RightDrawerHost'
import { ShellGlobalActions } from './ShellGlobalActions'
import { TopQueryBar } from './TopQueryBar'
import { useGlobalUndoRedo } from './useGlobalUndoRedo'
import { MOBILE_MEDIA_QUERY } from './useIsMobile'

const originalHostKindDescriptor = Object.getOwnPropertyDescriptor(host, 'kind')
const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(navigator, 'platform')
const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
const originalUADataDescriptor = Object.getOwnPropertyDescriptor(navigator, 'userAgentData')

function mockRuntime(opts: { hostKind: 'mygo' | 'browser'; platform: string; userAgent?: string }) {
  Object.defineProperty(host, 'kind', {
    value: opts.hostKind,
    configurable: true,
    writable: true,
  })
  Object.defineProperty(navigator, 'userAgentData', {
    value: { platform: opts.platform },
    configurable: true,
  })
  Object.defineProperty(navigator, 'platform', {
    value: opts.platform,
    configurable: true,
  })
  if (opts.userAgent !== undefined) {
    Object.defineProperty(navigator, 'userAgent', {
      value: opts.userAgent,
      configurable: true,
    })
  }
}

function restoreRuntime() {
  if (originalHostKindDescriptor) {
    Object.defineProperty(host, 'kind', originalHostKindDescriptor)
  }
  if (originalPlatformDescriptor) {
    Object.defineProperty(navigator, 'platform', originalPlatformDescriptor)
  } else {
    delete (navigator as unknown as Record<string, unknown>).platform
  }
  if (originalUserAgentDescriptor) {
    Object.defineProperty(navigator, 'userAgent', originalUserAgentDescriptor)
  }
  if (originalUADataDescriptor) {
    Object.defineProperty(navigator, 'userAgentData', originalUADataDescriptor)
  } else {
    delete (navigator as unknown as Record<string, unknown>).userAgentData
  }
}

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  restoreRuntime()
  resetTooltipWarmState()
  delete document.documentElement.dataset.platform
  delete document.documentElement.dataset.host
  useUndoStore.getState().clear()
  useUIStore.setState({
    daemonReadonly: false,
    sidebarCollapsed: false,
    rightDrawerMode: 'collapsed',
    inspectorOpen: false,
    inspectorTab: 'ai',
    captureModalOpen: false,
    captureModalTab: 'local',
    quickCreateOpen: false,
  })
  useUIStore.getState().clearToasts()
  vi.restoreAllMocks()
})

describe('platform detection & shortcut formatting', () => {
  it('detects mac, windows, and linux from userAgentData, platform, or userAgent', () => {
    expect(detectPlatform({ userAgentData: { platform: 'macOS' } })).toBe('mac')
    expect(detectPlatform({ userAgentData: { platform: 'Windows' } })).toBe('windows')
    expect(detectPlatform({ userAgentData: { platform: 'Linux' } })).toBe('linux')
    expect(detectPlatform({ platform: 'MacIntel' })).toBe('mac')
    expect(detectPlatform({ platform: 'Win32' })).toBe('windows')
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64)' })).toBe('linux')
  })

  it('computes desktop vs web platform flags and syncs document attributes', () => {
    const macDesk = getPlatformInfo({ platform: 'MacIntel' }, 'mygo')
    expect(macDesk.hostKind).toBe('desktop')
    expect(macDesk.isDesktopMac).toBe(true)
    expect(macDesk.isDesktopWinOrLinux).toBe(false)
    expect(macDesk.modKey).toBe('⌘')

    syncDocumentPlatformAttributes(macDesk)
    expect(document.documentElement.dataset.platform).toBe('mac')
    expect(document.documentElement.dataset.host).toBe('desktop')

    const winWeb = getPlatformInfo({ platform: 'Win32' }, 'browser')
    expect(winWeb.hostKind).toBe('web')
    expect(winWeb.isDesktop).toBe(false)
    expect(winWeb.isWindows).toBe(true)
    expect(winWeb.modKey).toBe('Ctrl')

    syncDocumentPlatformAttributes(winWeb)
    expect(document.documentElement.dataset.platform).toBe('windows')
    expect(document.documentElement.dataset.host).toBe('web')
  })

  it('formats modifier labels and shortcut combinations per platform', () => {
    expect(modKeyLabel('mac')).toBe('⌘')
    expect(modKeyLabel('windows')).toBe('Ctrl')
    expect(modKeyLabel('linux')).toBe('Ctrl')

    expect(formatShortcutKeys(['mod', 'N'], 'mac')).toEqual(['⌘', 'N'])
    expect(formatShortcutKeys(['mod', 'N'], 'windows')).toEqual(['Ctrl', 'N'])
    expect(formatShortcutKeys(['mod', 'shift', 'Z'], 'mac')).toEqual(['⌘', '⇧', 'Z'])
    expect(formatShortcutKeys(['mod', 'shift', 'Z'], 'linux')).toEqual(['Ctrl', 'Shift', 'Z'])
    expect(formatShortcutCombo(['mod', 'Z'], 'mac')).toBe('⌘Z')
    expect(formatShortcutCombo(['mod', 'Z'], 'windows')).toBe('Ctrl+Z')
  })
})

describe('desktop native chrome insets & shortcut badges', () => {
  it('adds macOS traffic-light clearance on LeftRail and collapsed TopQueryBar in MyGo desktop', () => {
    mockRuntime({ hostKind: 'mygo', platform: 'macOS' })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const qc = makeQc()
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <LeftRail mode="pinned" />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const strip = screen.getByTestId('left-rail-mac-drag-strip')
    expect(strip.className).toContain('weft-titlebar-drag')
    expect(strip.className).toContain('!block')
    expect(screen.getByTestId('left-rail-header')).toHaveClass('weft-titlebar-drag')
    unmount()

    useUIStore.setState({ sidebarCollapsed: true, rightDrawerMode: 'collapsed', inspectorOpen: false })
    const inputRef = { current: null as HTMLInputElement | null }
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <TopQueryBar searchInputRef={inputRef} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const bar = screen.getByTestId('top-query-bar')
    expect(bar).toHaveAttribute('data-sidebar-collapsed', 'true')
    expect(bar.className).toContain('weft-titlebar-drag')
    expect(bar.className).toContain('pl-[max(var(--mygo-titlebar-inset-left,var(--mygo-titlebar-left,76px)),76px)]')
  })

  it('reserves Windows top-right caption inset on the rightmost visible top header and renders Ctrl shortcut hints', () => {
    mockRuntime({ hostKind: 'mygo', platform: 'Windows' })
    const qc = makeQc()
    const inputRef = { current: null as HTMLInputElement | null }

    useUIStore.setState({ rightDrawerMode: 'collapsed', inspectorOpen: false })
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <TopQueryBar searchInputRef={inputRef} />
          <RightDrawerHost isLibraryRoute={true} urlParams={{}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const bar = screen.getByTestId('top-query-bar')
    expect(bar).toHaveAttribute('data-right-pinned', 'false')
    expect(bar.className).toContain('pr-[max(var(--mygo-titlebar-inset-right,var(--mygo-titlebar-right,138px)),138px)]')

    // Focus capture button to inspect Windows shortcut badge (Ctrl + N)
    fireEvent.focus(screen.getByTestId('top-capture-btn'))
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent('Ctrl')
    expect(tooltip).toHaveTextContent('N')

    // Pinning the right drawer shifts Windows caption padding to RightDrawerHost header
    act(() => {
      useUIStore.setState({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'ai' })
    })
    rerender(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <TopQueryBar searchInputRef={inputRef} />
          <RightDrawerHost isLibraryRoute={true} urlParams={{}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('top-query-bar')).toHaveAttribute('data-right-pinned', 'true')
    expect(screen.getByTestId('top-query-bar').className).not.toContain('138px')

    const rightHeader = screen.getByTestId('right-drawer-header')
    expect(rightHeader).toHaveAttribute('data-pinned', 'true')
    expect(rightHeader.className).toContain('weft-titlebar-drag')
    expect(rightHeader.className).toContain('pr-[max(var(--mygo-titlebar-inset-right,var(--mygo-titlebar-right,138px)),138px)]')
  })

  it('uses macOS ⌘ badge on ShellGlobalActions when platform is mac', () => {
    mockRuntime({ hostKind: 'browser', platform: 'macOS' })
    daemon()
    render(
      <QueryClientProvider client={makeQc()}>
        <MemoryRouter>
          <ShellGlobalActions isMobile={false} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.focus(screen.getByTestId('top-capture-btn'))
    expect(screen.getByRole('tooltip')).toHaveTextContent('⌘')
  })

  it('syncs data-platform and data-host attributes and mounts desktop top drag strip in AppShell', () => {
    mockRuntime({ hostKind: 'mygo', platform: 'macOS' })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({ items: [], authenticated: true, auth_required: false, readonly_mode: false }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    )
    const qc = makeQc()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/library" element={<div data-testid="stage-outlet">Stage</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(document.documentElement.dataset.platform).toBe('mac')
    expect(document.documentElement.dataset.host).toBe('desktop')
    expect(screen.getByTestId('desktop-top-drag-strip')).toHaveClass('weft-titlebar-drag')
    expect(screen.getByTestId('weft-shell')).toHaveClass('gap-0', 'p-0')
  })

  const quickLook = () => render(
    <QueryClientProvider client={makeQc()}>
      <AssetLightbox asset={asset('ast_lb', { title: 'Live Synergy Brief' })} hasPrev={false} hasNext={false} readOnly={false}
        onClose={vi.fn()} onPrev={vi.fn()} onNext={vi.fn()} onUpdated={vi.fn()} onDeleted={vi.fn()} onFindSimilarColor={vi.fn()} />
    </QueryClientProvider>,
  )

  it('keeps Quick Look clear of the window buttons, and the window movable, when a narrow window lets it cover the title bar', () => {
    daemon()
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === MOBILE_MEDIA_QUERY, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    quickLook()

    // What the desktop stylesheet hooks on. jsdom loads no stylesheet, so both halves are read.
    const bar = screen.getByTestId('lightbox-bar')
    expect(bar).toHaveClass('weft-lightbox-meta', 'weft-lightbox-actions', 'weft-titlebar-drag')
    const chromeCss = readFileSync('src/app/desktopChrome.css', 'utf8')
    expect(chromeCss).toContain('[data-host="desktop"][data-platform="mac"] .weft-lightbox-meta')
    expect(chromeCss).toContain('left: max(var(--mygo-titlebar-inset-left, 86px), 86px)')
    expect(chromeCss).toContain('[data-host="desktop"][data-platform="windows"] .weft-lightbox-actions')
    expect(chromeCss).toContain('right: max(var(--mygo-titlebar-inset-right, 146px), 146px)')
    expect(chromeCss).toMatch(/\.weft-titlebar-drag button,[^{]*\{[^}]*app-region: no-drag/)
  })

  it('leaves the title bar alone while Quick Look lies below it', () => {
    daemon()
    quickLook()
    const bar = screen.getByTestId('lightbox-bar')
    expect(bar).not.toHaveClass('weft-lightbox-meta')
    expect(bar).not.toHaveClass('weft-lightbox-actions')
    expect(bar).not.toHaveClass('weft-titlebar-drag')
  })
})

describe('unified Ctrl+N / ⌘N capture, MobileBottomNav +, and action error surfacing', () => {
  function ShortcutHarness({ readonly = false }: { readonly?: boolean }) {
    const ref = useRef<HTMLInputElement>(null)
    useGlobalUndoRedo({
      daemonReadonly: readonly,
      searchInputRef: ref,
      openQuickCreate: vi.fn(),
    })
    return <input ref={ref} data-testid="shortcut-input" />
  }

  it('always opens unified Quick Capture on Ctrl+N / ⌘N and surfaces real undo error details', async () => {
    const qc = makeQc()
    render(
      <QueryClientProvider client={qc}>
        <ShortcutHarness />
      </QueryClientProvider>,
    )

    // Ctrl+N works even from inside an input field
    fireEvent.keyDown(screen.getByTestId('shortcut-input'), { key: 'n', code: 'KeyN', ctrlKey: true })
    expect(useUIStore.getState().captureModalOpen).toBe(true)
    expect(useUIStore.getState().captureModalTab).toBe('local')

    act(() => {
      useUIStore.setState({ captureModalOpen: false })
    })
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', metaKey: true })
    expect(useUIStore.getState().captureModalOpen).toBe(true)

    // Action failure surfaces actual error message in toast description via formatActionError
    useUndoStore.getState().push({
      label: 'Test Undo',
      undo: async () => {
        throw new Error('Conflict: ETag stale')
      },
      redo: async () => {},
    })
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await waitFor(() => {
      const latest = useUIStore.getState().toasts[0]
      expect(latest?.tone).toBe('error')
      expect(latest?.description).toBe('Conflict: ETag stale')
    })
  })

  it('mobile center + opens unified Quick Capture directly and respects daemonReadonly', () => {
    daemon()
    const nav = (
      <QueryClientProvider client={makeQc()}>
        <MemoryRouter initialEntries={['/library']}>
          <MobileBottomNav />
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(nav)

    fireEvent.click(screen.getByTestId('mobile-create'))
    expect(useUIStore.getState().captureModalOpen).toBe(true)
    expect(useUIStore.getState().captureModalTab).toBe('local')

    act(() => {
      useUIStore.setState({ daemonReadonly: true })
    })
    rerender(nav)
    expect(screen.getByTestId('mobile-create')).toBeDisabled()
  })
})
