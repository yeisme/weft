import { readFileSync } from 'node:fs'
import { createRef } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '../../app/AppShell'
import { TopQueryBar } from '../../app/TopQueryBar'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { PROGRESSIVE_BLUR_LAYERS, ProgressiveBlurScrim } from './ProgressiveBlurScrim'

const cssSource = readFileSync('src/components/ui/progressiveBlur.css', 'utf8') as string

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    leftDrawerWidth: 216,
    rightDrawerMode: 'collapsed',
    inspectorOpen: false,
    inspectorTab: 'details',
    zenMode: false,
    reducedMotion: false,
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete document.documentElement.dataset.host
  delete document.documentElement.dataset.platform
})

describe('ProgressiveBlurScrim & Melting Chrome', () => {
  it('renders 4 backdrop-filter mask layers plus tint sheen for each edge and dimension', () => {
    const { rerender } = render(
      <ProgressiveBlurScrim edge="top" size={32} tone="canvas" intensity="subtle" testId="scrim-top" />,
    )
    const top = screen.getByTestId('scrim-top')
    expect(top).toHaveAttribute('aria-hidden', 'true')
    expect(top).toHaveAttribute('data-progressive-blur-edge', 'top')
    expect(top).toHaveAttribute('data-progressive-blur-tone', 'canvas')
    expect(top).toHaveAttribute('data-progressive-blur-intensity', 'subtle')
    expect(top).toHaveStyle({ height: '32px' })
    expect(top.querySelectorAll('[data-pblur-layer]')).toHaveLength(PROGRESSIVE_BLUR_LAYERS)
    expect(top.querySelector('[data-pblur-tint="true"]')).toBeInTheDocument()

    rerender(<ProgressiveBlurScrim edge="right" size="4rem" tone="glass" intensity="strong" testId="scrim-right" />)
    const right = screen.getByTestId('scrim-right')
    expect(right).toHaveAttribute('data-progressive-blur-edge', 'right')
    expect(right.style.width).toBe('4rem')
  })

  it('defines 4-layer CSS backdrop-filter + mask-image and reduced-transparency / reduced-motion fallbacks', () => {
    expect(cssSource).toContain('backdrop-filter: blur(var(--pblur-r1))')
    expect(cssSource).toContain('backdrop-filter: blur(var(--pblur-r4))')
    expect(cssSource).toContain('mask-image: linear-gradient(var(--pblur-dir)')
    expect(cssSource).toContain('@media (prefers-reduced-transparency: reduce)')
    expect(cssSource).toContain('@supports not ((backdrop-filter: blur(1px))')
    expect(cssSource).toContain('prefers-reduced-motion: no-preference')
    expect(cssSource).toContain("data-reduced-motion='true'")
    expect(cssSource).toContain('.weft-melting-toggle')
  })

  it('melts the sidebar toggle into TopQueryBar left slot when collapsed and restores on click', () => {
    const qc = createStudioQueryClient()
    const inputRef = createRef<HTMLInputElement>()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <TopQueryBar searchInputRef={inputRef} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.queryByTestId('top-expand-left-btn')).toBeNull()

    act(() => {
      useUIStore.getState().setSidebarCollapsed(true)
    })

    const bar = screen.getByTestId('top-query-bar')
    expect(bar).toHaveAttribute('data-sidebar-collapsed', 'true')
    const toggle = screen.getByTestId('top-expand-left-btn')
    expect(toggle).toHaveClass('weft-melting-toggle')
    expect(toggle).toHaveAttribute('data-melting', 'true')
    expect(toggle.style.getPropertyValue('--melt-from-x')).toMatch(/-?\d+px/)

    fireEvent.click(toggle)
    expect(useUIStore.getState().sidebarCollapsed).toBe(false)
    expect(screen.queryByTestId('top-expand-left-btn')).toBeNull()
  })

  it('mounts ProgressiveBlurScrim under TopQueryBar and FloatingAgentBar zone in AppShell', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/auth/status')) {
        return Response.json({ auth_required: false, authenticated: true, readonly_mode: false })
      }
      return Response.json({ items: [] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/library" element={<div data-testid="dummy-library">Gallery</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const topScrim = screen.getByTestId('top-bar-blur-scrim')
    expect(topScrim).toHaveAttribute('data-progressive-blur-edge', 'top')
    expect(topScrim).toHaveStyle({ height: '8px' })
    expect(topScrim.className).toContain('z-[5]')
    expect(screen.getByTestId('bottom-agent-blur-scrim')).toHaveAttribute('data-progressive-blur-edge', 'bottom')

    // Zen mode hides chrome scrims cleanly.
    act(() => {
      useUIStore.getState().setZenMode(true)
    })
    expect(screen.queryByTestId('top-bar-blur-scrim')).toBeNull()
    expect(screen.queryByTestId('bottom-agent-blur-scrim')).toBeNull()
  })
})
