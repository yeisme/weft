import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { ThemeSwitcher } from '../../app/ThemeSwitcher'
import { HOVER_PREVIEW_DELAY_MS } from '../markdown/useHoverPreview'
import { TagCloud } from '../../features/tags/TagCloud'
import { AssetTimelineView } from '../../features/vault/AssetTimelineView'
import { LibraryColorRibbon } from '../../features/vault/LibraryColorRibbon'
import { LibraryStatsStrip } from '../../features/vault/LibraryStatsStrip'
import { DocumentStage } from '../../features/vault/media/DocumentStage'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { DEFAULT_DWELL_MS, HoverDwellPreview } from './HoverDwellPreview'

function makeAsset(overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id: 'ast_dwell_1',
    blob_sha256: 'a'.repeat(64),
    title: 'Warm Paper Poster',
    summary: 'Editorial poster study with warm vermilion accents.',
    stage: 'curated',
    rating: 4,
    source_type: 'local',
    rights: 'user-private',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'tag', value: 'editorial' }],
    blob: {
      sha256: 'a'.repeat(64),
      size: 1024 * 512,
      mime: 'image/png',
      media_kind: 'image',
      width: 1200,
      height: 800,
      created_at: '2026-12-10T10:00:00Z',
    },
    revision: 1,
    created_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-10T10:00:00Z',
    ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('HoverDwellPreview radial ring & loading states', () => {
  it('cancels the radial dwell ring immediately on early pointer leave without opening a dialog', () => {
    vi.useFakeTimers()
    const asset = makeAsset()
    render(
      <HoverDwellPreview asset={asset} ringTestId="test-dwell-ring">
        <div data-testid="dwell-trigger">Row item</div>
      </HoverDwellPreview>,
    )

    const trigger = screen.getByTestId('dwell-trigger').parentElement!
    const ring = screen.getByTestId('test-dwell-ring')
    expect(ring).toHaveAttribute('data-dwelling', 'false')

    fireEvent.mouseEnter(trigger)
    expect(ring).toHaveAttribute('data-dwelling', 'true')
    act(() => {
      vi.advanceTimersByTime(DEFAULT_DWELL_MS - 120)
    })
    expect(screen.queryByRole('dialog')).toBeNull()

    // Leave before dwell finishes — cancels immediately
    fireEvent.mouseLeave(trigger)
    expect(ring).toHaveAttribute('data-dwelling', 'false')
    act(() => {
      vi.advanceTimersByTime(DEFAULT_DWELL_MS + 300)
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens after dwell completion, transitions orbital loader -> loaded image, stays open on dialog hover, and closes on Escape', () => {
    vi.useFakeTimers()
    const onOpenAsset = vi.fn()
    const asset = makeAsset()
    render(
      <HoverDwellPreview asset={asset} ringTestId="test-dwell-ring" onOpenAsset={onOpenAsset}>
        <div data-testid="dwell-trigger">Row item</div>
      </HoverDwellPreview>,
    )

    const trigger = screen.getByTestId('dwell-trigger').parentElement!
    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(DEFAULT_DWELL_MS)
    })

    const dialog = screen.getByTestId(`hover-dwell-preview-${asset.id}`)
    expect(dialog).toHaveAttribute('role', 'dialog')
    expect(screen.getByTestId('test-dwell-ring')).toHaveAttribute('data-open', 'true')

    // Orbital loading indicator is shown before image loads, then hides after onLoad
    expect(screen.getByTestId('preview-loading-orbit')).toBeInTheDocument()
    const img = dialog.querySelector('img') as HTMLImageElement
    expect(img).toBeTruthy()
    fireEvent.load(img)
    expect(screen.queryByTestId('preview-loading-orbit')).toBeNull()

    // Moving pointer into the floating dialog keeps it open past close grace timer
    fireEvent.mouseLeave(trigger)
    fireEvent.mouseEnter(dialog)
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.getByTestId(`hover-dwell-preview-${asset.id}`)).toBeInTheDocument()

    // Escape closes immediately
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId(`hover-dwell-preview-${asset.id}`)).toBeNull()
  })

  it('renders a sandboxed web preview iframe with orbital loader and falls back to an editorial card after 4s timeout', () => {
    vi.useFakeTimers()
    const webAsset = makeAsset({
      id: 'ast_web_1',
      title: 'Linear Method',
      source_type: 'web',
      source_url: 'https://linear.app/method',
      summary: 'Crafted product engineering principles.',
      blob: undefined,
    })

    render(
      <HoverDwellPreview asset={webAsset} onOpenAsset={vi.fn()}>
        <div data-testid="web-trigger">Linear Method</div>
      </HoverDwellPreview>,
    )

    fireEvent.mouseEnter(screen.getByTestId('web-trigger').parentElement!)
    act(() => {
      vi.advanceTimersByTime(DEFAULT_DWELL_MS)
    })

    expect(screen.getByTestId('preview-loading-orbit')).toBeInTheDocument()
    expect(screen.getByTestId('hover-preview-web-iframe')).toHaveAttribute('src', 'https://linear.app/method')

    // Timeout after 4s reveals rich editorial preview card instead of a blank frame
    act(() => {
      vi.advanceTimersByTime(4100)
    })
    const fallback = screen.getByTestId('hover-preview-editorial-fallback')
    expect(fallback).toHaveTextContent('linear.app')
    expect(fallback).toHaveTextContent('Crafted product engineering principles.')
    expect(screen.getByTestId('hover-preview-open-url-ast_web_1')).toBeInTheDocument()
    expect(screen.getByTestId('hover-preview-open-asset-ast_web_1')).toBeInTheDocument()
  })

  it('enforces strict sandbox="allow-scripts" for interactive HTML hover previews and uses 420ms default markdown delay', () => {
    vi.useFakeTimers()
    expect(HOVER_PREVIEW_DELAY_MS).toBe(420)
    const htmlAsset = makeAsset({
      id: 'ast_html_dwell',
      title: 'Interactive Prototype',
      blob: {
        sha256: 'b'.repeat(64),
        size: 2048,
        mime: 'text/html',
        media_kind: 'interactive',
        created_at: '2026-12-10T10:00:00Z',
      },
    })
    render(
      <HoverDwellPreview asset={htmlAsset}>
        <div data-testid="html-trigger">Prototype</div>
      </HoverDwellPreview>,
    )
    fireEvent.mouseEnter(screen.getByTestId('html-trigger').parentElement!)
    act(() => {
      vi.advanceTimersByTime(DEFAULT_DWELL_MS)
    })
    const iframe = screen.getByTestId('hover-preview-sandbox-iframe')
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts')
    fireEvent.load(iframe)
    expect(screen.queryByTestId('preview-loading-orbit')).toBeNull()
  })
})

describe('TagCloud single-#, DocumentStage orbital loader, and mutually exclusive Library popovers', () => {
  it('renders single # on uncolored TagCloud items (no "# #sample:demo") and preserves colored dot + #key', () => {
    render(
      <TagCloud
        open
        onToggle={vi.fn()}
        onSelectTag={vi.fn()}
        items={[
          { key: 'sample:demo', ns: 'sample', value: 'demo', count: 3, pinned: false, preview_assets: [] },
          { key: 'design', ns: 'tag', value: 'design', count: 5, pinned: true, color: '#d95d39', preview_assets: [] },
        ]}
      />,
    )
    const uncolored = screen.getByTestId('tag-cloud-item-sample:demo')
    expect(uncolored.querySelector('svg.lucide-hash')).toBeInTheDocument()
    expect(uncolored).toHaveTextContent('sample:demo3')
    expect(uncolored.textContent).not.toContain('#')

    const colored = screen.getByTestId('tag-cloud-item-design')
    expect(colored.querySelector('svg.lucide-hash')).toBeNull()
    expect(colored).toHaveTextContent('#design5')
  })

  it('defaults LibraryStatsStrip and LibraryColorRibbon closed on mount and mutually closes popovers with ThemeSwitcher', () => {
    localStorage.setItem('weft-vault-stats-open', 'true')
    localStorage.setItem('weft-color-ribbon:v1', JSON.stringify({ v: 1, open: true }))
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ total: 4, top_colors: ['#ab5a4a'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <LibraryStatsStrip items={[makeAsset()]} />
        <LibraryColorRibbon query="" onChangeQuery={vi.fn()} />
        <ThemeSwitcher />
      </QueryClientProvider>,
    )

    // Both floating overlays default closed on mount
    expect(screen.queryByTestId('library-stats-breakdown')).toBeNull()
    expect(screen.queryByTestId('ribbon-tone-warm')).toBeNull()
    expect(screen.queryByTestId('theme-switcher-popover')).toBeNull()

    // Open stats -> open color -> stats closes
    fireEvent.click(screen.getByTestId('library-stats-toggle'))
    expect(screen.getByTestId('library-stats-breakdown')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('library-color-ribbon-toggle'))
    expect(screen.getByTestId('ribbon-tone-warm')).toBeInTheDocument()
    expect(screen.queryByTestId('library-stats-breakdown')).toBeNull()

    // Open theme -> color closes
    fireEvent.click(screen.getByTestId('theme-switcher-btn'))
    expect(screen.getByTestId('theme-switcher-popover')).toBeInTheDocument()
    expect(screen.queryByTestId('ribbon-tone-warm')).toBeNull()

    // Escape closes theme
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('theme-switcher-popover')).toBeNull()
  })

  it('says a page is loading until it has, offers a new tab when that takes long, and then gets out of the way', () => {
    vi.useFakeTimers()
    render(
      <DocumentStage
        src="/api/v1/vault/assets/ast_demo/content"
        mime="text/html"
        mediaKind="interactive"
        title="Demo Interactive"
      />,
    )

    expect(screen.getByRole('status')).toHaveTextContent('加载中')
    expect(within(screen.getByRole('status')).queryByRole('link')).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(5900)
    })
    expect(screen.getByRole('status')).toHaveTextContent('加载中')
    act(() => {
      vi.advanceTimersByTime(200)
    })
    const slow = screen.getByRole('status')
    expect(slow).toHaveTextContent('比平时慢')
    expect(within(slow).getByRole('link', { name: '新标签打开' })).toHaveAttribute('href', '/api/v1/vault/assets/ast_demo/content')

    fireEvent.load(screen.getByTitle('Demo Interactive'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('wires radial dwell ring preview onto AssetTimelineView rows', () => {
    vi.useFakeTimers()
    const asset = makeAsset({ id: 'ast_tl_hover', created_at: new Date().toISOString() })
    render(
      <AssetTimelineView
        items={[asset]}
        selectedAssetId={null}
        selectedAssetIds={[]}
        readOnly={false}
        onSelectAsset={vi.fn()}
        onOpenAsset={vi.fn()}
        onToggleCheck={vi.fn()}
        onQuickRate={vi.fn()}
        onAdvanceStage={vi.fn()}
        onContextMenuAsset={vi.fn()}
      />,
    )

    const row = screen.getByTestId('timeline-row-ast_tl_hover')
    const ring = screen.getByTestId('timeline-dwell-ring-ast_tl_hover')
    expect(ring).toHaveAttribute('data-dwelling', 'false')

    fireEvent.mouseEnter(row)
    expect(ring).toHaveAttribute('data-dwelling', 'true')
    act(() => {
      vi.advanceTimersByTime(DEFAULT_DWELL_MS)
    })
    expect(screen.getByTestId('hover-dwell-preview-ast_tl_hover')).toBeInTheDocument()
  })
})
