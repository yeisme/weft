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

    const client = createStudioQueryClient()
    const stage = (src: string, mime: string, title: string) => (
      <QueryClientProvider client={client}>
        <DocumentStage src={src} mime={mime} mediaKind="document" title={title} />
      </QueryClientProvider>
    )
    const { rerender } = render(stage('/doc.md', 'text/markdown', 'Spec.md'))
    await waitFor(() => {
      expect(screen.getByTestId('weft-var-pill-palette_name')).toHaveTextContent('{{palette_name}}')
    })

    rerender(stage('/meta.json', 'application/json', 'Meta.json'))
    await waitFor(() => {
      expect(screen.getByTestId('json-tree-viewer')).toHaveTextContent('paper')
    })
  })

  it('lays the other ticked picture over this one, and takes it away again from the line above', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ items: [] })))
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AssetLightbox
          asset={{ ...HTML_ASSET, id: 'ast_img_01', title: 'Frame', blob: { ...HTML_ASSET.blob!, mime: 'image/png', media_kind: 'image' } }}
          compareUrl="/before.png"
          compareTitle="Before"
          hasPrev={false}
          hasNext={false}
          readOnly={false}
          onClose={vi.fn()}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onUpdated={vi.fn()}
          onDeleted={vi.fn()}
          onFindSimilarColor={vi.fn()}
        />
      </QueryClientProvider>,
    )
    const toggle = screen.getByTestId('image-compare-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByAltText('Before')).toHaveAttribute('src', '/before.png')
    // Two pictures on top of each other have no zoom of their own.
    expect(screen.queryByTestId('image-zoom-readout')).toBeNull()

    fireEvent.click(toggle)
    expect(screen.queryByTestId('image-compare-slider')).toBeNull()
    expect(screen.queryByAltText('Before')).toBeNull()
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('适合')

    fireEvent.click(toggle)
    expect(screen.getByTestId('image-compare-slider')).toBeInTheDocument()
  })

  it('plays a film slower or faster, and marks a part of a sound to hear again', () => {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <VideoStage src="/clip.mp4" title="Clip" readOnly={false} />
        <AudioStage src="/voice.wav" title="Voice" durationMs={12000} />
      </QueryClientProvider>,
    )

    const film = screen.getByTestId('media-stage-video').querySelector('video')!
    fireEvent.click(screen.getByTestId('video-speed-1.5'))
    expect(screen.getByTestId('video-speed-1.5')).toHaveAttribute('aria-pressed', 'true')
    expect(film.playbackRate).toBe(1.5)
    expect(screen.getByTestId('video-capture-frame-btn')).toBeInTheDocument()

    expect(screen.getByTestId('audio-waveform')).toBeInTheDocument()
    expect(screen.queryByTestId('audio-ab-clear')).toBeNull()
    fireEvent.click(screen.getByTestId('audio-ab-set-a'))
    fireEvent.click(screen.getByTestId('audio-ab-set-b'))
    expect(screen.getByTestId('audio-ab-set-a')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('audio-ab-set-b')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('audio-ab-clear'))
    expect(screen.getByTestId('audio-ab-set-a')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('audio-ab-clear')).toBeNull()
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
