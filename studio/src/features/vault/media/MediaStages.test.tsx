import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../../api/types.gen'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'

vi.mock('../../ai/layer/useStartResearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../features/ai/layer/useStartResearch')>()),
  useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } } }),
}))
import { AssetLightbox } from '../AssetLightbox'
import { AudioStage } from './AudioStage'
import { DocumentStage } from './DocumentStage'
import { ImageStage } from './ImageStage'
import { formatDurationMs, formatTimeSeconds } from './mediaKind'
import { VideoStage } from './VideoStage'

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ agentDocked: true, inspectorOpen: true, rightDrawerMode: 'pinned' })
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

const HTML_ASSET: AssetDTO = {
  id: 'ast_html_01',
  blob_sha256: 'a'.repeat(64),
  blob: {
    sha256: 'a'.repeat(64),
    size: 4096,
    mime: 'text/html',
    media_kind: 'interactive',
    analysis_version: 1,
    created_at: '2026-12-07T00:00:00Z',
  },
  title: 'Interactive Prototype Demo',
  stage: 'curated',
  rating: 4,
  source_type: 'local',
  rights: 'internal',
  sensitivity: 'normal',
  qa_status: 'approved',
  revision: 1,
  etag: 'W/"1"',
  created_at: '2026-12-07T00:00:00Z',
  updated_at: '2026-12-07T00:00:00Z',
}

describe('Universal Web-Media Stages & Security Sandboxing', () => {
  it('enforces strict sandbox="allow-scripts" (NEVER allow-same-origin) for HTML & SVG and switches Desktop/390px viewport', () => {
    const { rerender } = render(
      <DocumentStage
        src="/api/v1/vault/assets/ast_html_01/content"
        mime="text/html"
        mediaKind="interactive"
        title="Prototype HTML"
      />,
    )

    const iframe = screen.getByTestId('sandboxed-media-iframe')
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe).toHaveStyle({ width: '100%' })

    fireEvent.click(screen.getByTestId('interactive-viewport-vertical'))
    expect(iframe).toHaveStyle({ width: '390px' })

    rerender(
      <DocumentStage
        src="/api/v1/vault/assets/ast_svg_01/content"
        mime="image/svg+xml"
        mediaKind="image"
        title="Vector SVG"
      />,
    )
    const svgIframe = screen.getByTestId('sandboxed-media-iframe')
    expect(svgIframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(svgIframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
  })

  it('renders Markdown and JSON document stages cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('doc.md')) {
        return new Response('## 创作说明\n使用 {{palette_name}} 主色板。', { status: 200 })
      }
      return new Response(JSON.stringify({ theme: 'paper', fps: 60 }), { status: 200 })
    })

    const { rerender } = render(
      <DocumentStage src="/doc.md" mime="text/markdown" mediaKind="document" title="Spec.md" />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('weft-var-pill-palette_name')).toHaveTextContent('{{palette_name}}')
    })

    rerender(
      <DocumentStage src="/meta.json" mime="application/json" mediaKind="document" title="Meta.json" />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('json-tree-viewer')).toHaveTextContent('paper')
    })
  })

  it('supports ImageStage zoom + compare slider, VideoStage speed/loop, and AudioStage A-B loop', () => {
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <ImageStage
          src="/img.png"
          alt="Frame"
          compareUrl="/before.png"
          backdrop="checker"
          onChangeBackdrop={vi.fn()}
        />
        <VideoStage src="/clip.mp4" title="Clip" readOnly={false} />
        <AudioStage src="/voice.wav" title="Voice" mime="audio/wav" durationMs={12000} />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('image-compare-slider')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('image-compare-toggle'))
    expect(screen.queryByTestId('image-compare-slider')).toBeNull()
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('100%')

    fireEvent.click(screen.getByTestId('video-speed-1.5'))
    expect(screen.getByTestId('video-capture-frame-btn')).toBeInTheDocument()

    expect(screen.getByTestId('audio-waveform-canvas')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('audio-ab-set-a'))
    fireEvent.click(screen.getByTestId('audio-ab-set-b'))
    expect(screen.getByTestId('audio-ab-clear')).toBeInTheDocument()
  })

  it('renders AssetLightbox with collapsible hairline inspector toggled via shortcut I', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <AssetLightbox
          asset={HTML_ASSET}
          hasPrev={false}
          hasNext={false}
          readOnly={false}
          onClose={vi.fn()}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onQuickQA={vi.fn()}
          onUpdated={vi.fn()}
          onDeleted={vi.fn()}
          onFindSimilarColor={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('sandboxed-media-iframe')).toHaveAttribute('sandbox', 'allow-scripts')
    expect(screen.getByTestId('lightbox-inspector-rail')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'i' })
    expect(screen.queryByTestId('lightbox-inspector-rail')).toBeNull()
    fireEvent.keyDown(window, { key: 'i' })
    expect(screen.getByTestId('lightbox-inspector-rail')).toBeInTheDocument()
    expect(formatDurationMs(1600)).toBe('0:02')
    expect(formatTimeSeconds(1.6)).toBe('0:02')
  })
})
