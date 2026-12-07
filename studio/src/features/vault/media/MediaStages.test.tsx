import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../../api/types.gen'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { AssetLightbox } from '../AssetLightbox'
import { AudioStage } from './AudioStage'
import { DocumentStage } from './DocumentStage'
import { ImageStage } from './ImageStage'
import { VideoStage } from './VideoStage'

beforeEach(() => {
  setStudioLocale('zh-CN')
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
  kind: 'render',
  title: 'Storyboard Interactive Demo',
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
        title="Storyboard HTML"
      />,
    )

    const iframe = screen.getByTestId('sandboxed-media-iframe')
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe).toHaveStyle({ width: '100%' })

    // Switch to vertical drama 390px viewport
    fireEvent.click(screen.getByTestId('interactive-viewport-vertical'))
    expect(iframe).toHaveStyle({ width: '390px' })

    // SVG must also use strict sandbox="allow-scripts"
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
        return new Response('## 制片说明\n使用 {{hero_name}} 作为主角。', { status: 200 })
      }
      return new Response(JSON.stringify({ scene: 'harbor', fps: 24 }), { status: 200 })
    })

    const { rerender } = render(
      <DocumentStage src="/doc.md" mime="text/markdown" mediaKind="document" title="Script.md" />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('weft-var-pill-hero_name')).toHaveTextContent('{{hero_name}}')
    })

    rerender(
      <DocumentStage src="/meta.json" mime="application/json" mediaKind="document" title="Meta.json" />,
    )
    await waitFor(() => {
      expect(screen.getByTestId('json-tree-viewer')).toHaveTextContent('harbor')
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
        <AudioStage src="/voice.wav" title="Dialogue" mime="audio/wav" durationMs={12000} />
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

  it('renders AssetLightbox with collapsible 3-tab floating inspector toggled via shortcut I', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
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
    expect(screen.getByTestId('lightbox-inspector-rail-tab-overview')).toBeInTheDocument()
    expect(screen.getByTestId('lightbox-inspector-rail-tab-metadata')).toBeInTheDocument()
    expect(screen.getByTestId('lightbox-inspector-rail-tab-evidence')).toBeInTheDocument()

    // Toggle inspector via keyboard shortcut 'I'
    fireEvent.keyDown(window, { key: 'i' })
    expect(screen.queryByTestId('lightbox-inspector-rail')).toBeNull()
    fireEvent.keyDown(window, { key: 'i' })
    expect(screen.getByTestId('lightbox-inspector-rail')).toBeInTheDocument()
  })
})
