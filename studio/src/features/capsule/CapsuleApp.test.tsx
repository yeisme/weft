import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PREVIEW_VERSION } from '../../formats/registry'
import type { HostAdapter, HostEvent } from '../../host'
import { CapsuleApp } from './CapsuleApp'

function makeMockAdapter(overrides: Partial<HostAdapter> = {}) {
  const listeners = new Set<(evt: HostEvent) => void>()
  const adapter: HostAdapter = {
    kind: 'mygo',
    caps: {
      nativeDialogs: true,
      clipboardImage: true,
      dragOut: false,
      reveal: true,
      capsule: true,
      nativeCapture: true,
      screenEyedropper: true,
    },
    importFiles: vi.fn().mockResolvedValue(null),
    pasteToVault: vi.fn().mockResolvedValue({
      deduplicated: false,
      asset: {
        id: 'ast_pasted_99',
        blob_sha256: 'f'.repeat(64),
        title: 'Pasted Spark',
        stage: 'spark',
        rating: 0,
        source_type: 'local',
        rights: 'user-private',
        sensitivity: 'normal',
        qa_status: 'pending',
        revision: 1,
        created_at: '2026-12-07T00:00:00Z',
        updated_at: '2026-12-07T00:00:00Z',
      },
    }),
    captureRegion: vi.fn().mockResolvedValue({
      cancelled: false,
      asset: {
        deduplicated: false,
        asset: { id: 'ast_shot_42', title: 'Region Shot' },
      },
    }),
    startScreenEyedropper: vi.fn().mockResolvedValue({
      cancelled: false,
      overlayOpened: false,
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      width: 1,
      height: 1,
    }),
    inspectClipboard: vi.fn().mockResolvedValue({ kind: 'empty' }),
    setCapsuleMode: vi.fn(async (mode) => ({ mode, pinned: false, visible: true })),
    setCapsulePinned: vi.fn(async (pinned) => pinned),
    copyText: vi.fn().mockResolvedValue(undefined),
    copyAsset: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn().mockResolvedValue(undefined),
    toggleCapsule: vi.fn().mockResolvedValue(false),
    openMain: vi.fn().mockResolvedValue(undefined),
    onHostEvent: vi.fn((cb: (evt: HostEvent) => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }),
    ...overrides,
  }
  return {
    adapter,
    emit: (evt: HostEvent) => {
      for (const fn of listeners) fn(evt)
    },
  }
}

const SAMPLE_ASSETS = [
  {
    id: 'ast_public_1',
    blob_sha256: '1'.repeat(64),
    title: 'Warm Paper Reference',
    stage: 'curated',
    rating: 5,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
  {
    id: 'ast_secret_2',
    blob_sha256: '2'.repeat(64),
    title: 'Restricted Asset',
    stage: 'spark',
    rating: 0,
    source_type: 'local',
    rights: 'user-private',
    sensitivity: 'restricted',
    qa_status: 'approved',
    revision: 1,
    created_at: '2026-12-07T00:00:00Z',
    updated_at: '2026-12-07T00:00:00Z',
  },
]

// The desktop window opens at its closed height; jsdom would say it is already tall.
beforeEach(() => {
  Object.defineProperty(window, 'innerHeight', { value: 64, configurable: true, writable: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Weft Capsule 2.0 polymorphic workflow, privacy redaction, Drop Shelf & Loupe', () => {
  it('redacts sensitivity=restricted thumbnails, copies weft://asset/ ref on Enter, and invokes paste/openMain', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ total: 2, items: SAMPLE_ASSETS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const { adapter } = makeMockAdapter()
    render(<CapsuleApp adapter={adapter} />)

    const shell = screen.getByTestId('capsule-shell')
    expect(shell).toHaveAttribute('data-expanded', 'false')

    const searchInput = screen.getByLabelText('搜索素材，或记一句话')
    fireEvent.focus(searchInput)
    fireEvent.change(searchInput, { target: { value: 'paper' } })
    expect(shell).toHaveAttribute('data-expanded', 'true')

    await waitFor(() => {
      expect(screen.getByText('Warm Paper Reference')).toBeInTheDocument()
      expect(screen.getByText('Restricted Asset')).toBeInTheDocument()
    })

    // STRICT PRIVACY: sensitivity=restricted asset NEVER renders an <img> tag!
    const restrictedRow = screen.getByTestId('capsule-item-ast_secret_2')
    expect(screen.getByTestId('capsule-redacted-ast_secret_2')).toBeInTheDocument()
    expect(restrictedRow.querySelectorAll('img').length).toBe(0)

    const publicRow = screen.getByTestId('capsule-item-ast_public_1')
    expect(publicRow.querySelector('img')?.getAttribute('src')).toBe(`/media/ast_public_1/thumb256?v=${PREVIEW_VERSION}`)

    fireEvent.error(publicRow.querySelector('img')!)
    expect(publicRow.querySelector('img')).toBeNull()
    expect(publicRow.querySelector('.weft-capsule-sign')).toBeInTheDocument()
    fireEvent.keyDown(searchInput, { key: 'Enter' })
    await waitFor(() => {
      expect(adapter.copyText).toHaveBeenCalledWith('weft://asset/ast_public_1')
    })

    fireEvent.click(screen.getByLabelText('拷贝「Warm Paper Reference」的图片'))
    await waitFor(() => {
      expect(adapter.copyAsset).toHaveBeenCalledWith('ast_public_1')
    })

    fireEvent.click(screen.getByLabelText('在 Weft 里打开「Warm Paper Reference」'))
    await waitFor(() => {
      expect(adapter.openMain).toHaveBeenCalledWith('/library?asset=ast_public_1')
    })

    fireEvent.keyDown(searchInput, { key: 'v', metaKey: true })
    await waitFor(() => {
      expect(adapter.pasteToVault).toHaveBeenCalled()
    })
  })

  it('supports Corner Pin, Smart Clipboard color/URL detection, and quick Screenshot action', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ total: 0, items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ asset: { id: 'ast_color_1' } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const { adapter } = makeMockAdapter({
      inspectClipboard: vi.fn().mockResolvedValue({
        kind: 'color',
        colorHex: '#a8482a',
        colorRaw: '#A8482A',
        preview: '#A8482A',
      }),
    })

    render(<CapsuleApp adapter={adapter} />)
    fireEvent.focus(screen.getByLabelText('搜索素材，或记一句话'))

    // Smart clipboard pill renders color suggestion + Find Similar + Save Swatch
    await waitFor(() => {
      expect(screen.getByTestId('capsule-clipboard-pill')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('capsule-clip-find-color'))
    await waitFor(() => {
      expect(adapter.openMain).toHaveBeenCalledWith('/library?q=color%3A%23a8482a')
    })

    fireEvent.click(screen.getByTestId('capsule-clip-save-btn'))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/capture/thought',
        expect.objectContaining({ method: 'POST' }),
      )
    })

    // Corner Pin toggle invokes setCapsulePinned
    const pinBtn = screen.getByTestId('capsule-pin-toggle')
    expect(pinBtn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(pinBtn)
    await waitFor(() => {
      expect(adapter.setCapsulePinned).toHaveBeenCalledWith(true)
      expect(pinBtn).toHaveAttribute('aria-pressed', 'true')
    })

    // Screenshot button invokes captureRegion
    fireEvent.click(screen.getByTestId('capsule-btn-screenshot'))
    await waitFor(() => {
      expect(adapter.captureRegion).toHaveBeenCalledWith({ stage: 'spark' })
    })
  })

  it('switches to Drop Shelf, stages multiple dropped files with folder/tags, and batch ingests', async () => {
    const ingestCalls: FormData[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/vault/collections') {
        return new Response(
          JSON.stringify({
            items: [
              { id: 'col_inspo', kind: 'manual', name: 'Editorial Inspo', item_count: 3, revision: 1, created_at: '', updated_at: '' },
              { id: 'col_smart', kind: 'smart', name: 'Smart Only', item_count: 1, revision: 1, created_at: '', updated_at: '' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/vault/assets:ingest' && init?.body instanceof FormData) {
        ingestCalls.push(init.body)
        return new Response(JSON.stringify({ deduplicated: false, asset: { id: `ast_${ingestCalls.length}` } }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 })
    })

    const { adapter } = makeMockAdapter()
    render(<CapsuleApp adapter={adapter} />)

    fireEvent.click(screen.getByTestId('capsule-tab-drop'))
    await waitFor(() => {
      expect(adapter.setCapsuleMode).toHaveBeenCalledWith('drop')
      expect(screen.getByTestId('capsule-drop-shelf')).toBeInTheDocument()
    })
    // Empty, the pane is a sentence and the way to choose files: nothing to file, so nothing to file it with.
    expect(screen.getByRole('button', { name: '选择文件' })).toBeInTheDocument()
    expect(screen.queryByTestId('capsule-folder-select')).not.toBeInTheDocument()
    expect(screen.queryByTestId('capsule-batch-ingest-btn')).not.toBeInTheDocument()

    const f1 = new File(['abc'], 'hero.png', { type: 'image/png' })
    const f2 = new File(['def'], 'notes.md', { type: 'text/markdown' })
    fireEvent.drop(screen.getByTestId('capsule-drop-zone'), {
      dataTransfer: { files: [f1, f2] },
    })

    expect(screen.getAllByTestId('capsule-staged-item')).toHaveLength(2)

    fireEvent.click(screen.getByTestId('capsule-folder-select'))
    fireEvent.click(await screen.findByRole('option', { name: 'Editorial Inspo' }))
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: 'editorial, warm' } })
    fireEvent.click(screen.getByTestId('capsule-batch-ingest-btn'))

    await waitFor(() => {
      expect(ingestCalls).toHaveLength(2)
    })
    expect(ingestCalls[0].get('collection_id')).toBe('col_inspo')
    expect(ingestCalls[0].get('tags')).toBe('editorial,warm')
    expect(ingestCalls[0].get('source_label')).toBe('drop_shelf')
  })

  it('switches to Recent thumbnail wall, redacts restricted items, and handles deep link + loupe overlay', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ total: 2, items: SAMPLE_ASSETS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ asset: { id: 'ast_dl_1' } }), { status: 201 })
    })

    const { adapter, emit } = makeMockAdapter()
    render(<CapsuleApp adapter={adapter} />)

    // Recent tab shows thumbnails while strictly redacting restricted item
    fireEvent.click(screen.getByTestId('capsule-tab-recent'))
    await waitFor(() => {
      expect(screen.getByTestId('capsule-recent-item-ast_public_1')).toBeInTheDocument()
      expect(screen.getByTestId('capsule-recent-redacted-ast_secret_2')).toBeInTheDocument()
    })
    expect(screen.getByTestId('capsule-recent-item-ast_secret_2').querySelectorAll('img')).toHaveLength(0)

    fireEvent.click(screen.getByLabelText('拷贝引用 · Warm Paper Reference'))
    await waitFor(() => {
      expect(adapter.copyText).toHaveBeenCalledWith('weft://asset/ast_public_1')
    })

    // Deep link capture event surfaces confirmation bar without silent ingest
    act(() => {
      emit({
        type: 'capsule.deeplink_capture',
        capture: { kind: 'thought', text: 'Swiss paper typography', tags: ['type'] },
      })
    })
    await waitFor(() => {
      expect(screen.getByTestId('capsule-deeplink-confirm')).toBeInTheDocument()
    })

    // Screen eyedropper opens inline loupe overlay and Esc dismisses cleanly
    fireEvent.click(screen.getByTestId('capsule-btn-eyedropper'))
    await waitFor(() => {
      expect(screen.getByTestId('capsule-loupe-overlay')).toBeInTheDocument()
    })
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(adapter.setCapsuleMode).toHaveBeenCalledWith('close-loupe')
      expect(screen.queryByTestId('capsule-loupe-overlay')).not.toBeInTheDocument()
    })
  })

  it('samples frozen-frame pixel via Canvas2D loupe, copies HEX & opens Find Similar Color', async () => {
    // Mock 2D canvas context returning terracotta RGB(168, 72, 42) = #A8482A
    const fakeCtx = {
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4)
        for (let i = 0; i < w * h; i += 1) {
          data[i * 4] = 168
          data[i * 4 + 1] = 72
          data[i * 4 + 2] = 42
          data[i * 4 + 3] = 255
        }
        return { data }
      }),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      strokeRect: vi.fn(),
      imageSmoothingEnabled: false,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      fakeCtx as unknown as CanvasRenderingContext2D,
    )

    const { adapter, emit } = makeMockAdapter()
    render(<CapsuleApp adapter={adapter} initialWindowMode="loupe" />)
    expect(screen.getByTestId('capsule-loupe-waiting')).toBeInTheDocument()

    act(() => {
      emit({
        type: 'capsule.loupe_ready',
        frame: {
          cancelled: false,
          dataUrl: 'data:image/png;base64,AA==',
          width: 100,
          height: 100,
        },
      })
    })

    const overlay = await screen.findByTestId('capsule-loupe-overlay')
    const img = overlay.querySelector('img')!
    Object.defineProperty(img, 'complete', { value: true, configurable: true })
    Object.defineProperty(img, 'naturalWidth', { value: 100, configurable: true })
    Object.defineProperty(img, 'naturalHeight', { value: 100, configurable: true })
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      right: 100,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      right: 100,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    fireEvent.load(img)
    fireEvent.mouseMove(overlay, { clientX: 50, clientY: 50 })

    await waitFor(() => {
      expect(screen.getByTestId('pixel-loupe-hex')).toHaveTextContent('#A8482A')
      expect(screen.getByTestId('pixel-loupe-oklch').textContent).toMatch(/^oklch\(/)
    })

    fireEvent.click(overlay, { clientX: 50, clientY: 50 })
    await waitFor(() => {
      expect(adapter.copyText).toHaveBeenCalledWith('#A8482A')
      expect(screen.getByTestId('capsule-loupe-picked-bar')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('capsule-loupe-find-similar'))
    await waitFor(() => {
      expect(adapter.openMain).toHaveBeenCalledWith('/library?q=color%3A%23A8482A')
      expect(adapter.setCapsuleMode).toHaveBeenCalledWith('close-loupe')
    })

    // The window is only hidden: over the next picture there is no lens and no bar left from this one.
    act(() => {
      emit({ type: 'capsule.loupe_ready', frame: { cancelled: false, dataUrl: 'data:image/png;base64,BB==', width: 100, height: 100 } })
    })
    await screen.findByTestId('capsule-loupe-overlay')
    expect(screen.queryByTestId('pixel-loupe-hex')).not.toBeInTheDocument()
    expect(screen.queryByTestId('capsule-loupe-picked-bar')).not.toBeInTheDocument()
  })

  it('saves full multi-line code snippet content from Smart Clipboard without truncating to line 1 preview', async () => {
    let postedBody: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/capture/snippet' && typeof init?.body === 'string') {
        postedBody = JSON.parse(init.body) as Record<string, unknown>
        return new Response(JSON.stringify({ asset: { id: 'ast_snip_1' } }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ total: 0, items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const fullSnippet = 'package main\n\nfunc main() {\n  println("line 4 preserved")\n}'
    const { adapter } = makeMockAdapter({
      inspectClipboard: vi.fn().mockResolvedValue({
        kind: 'code',
        language: 'go',
        preview: 'package main',
        content: fullSnippet,
      }),
    })

    render(<CapsuleApp adapter={adapter} />)
    fireEvent.focus(screen.getByLabelText('搜索素材，或记一句话'))

    await waitFor(() => {
      expect(screen.getByTestId('capsule-clipboard-pill')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('capsule-clip-save-btn'))

    await waitFor(() => {
      expect(postedBody).not.toBeNull()
    })
    expect(postedBody).toMatchObject({
      language: 'go',
      content: fullSnippet,
    })
  })
})
