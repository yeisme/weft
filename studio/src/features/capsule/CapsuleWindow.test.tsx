import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClipboardInspection, HostAdapter, HostEvent } from '../../host'
import { useI18nStore } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { CapsuleApp } from './CapsuleApp'
import { capsuleWords } from './capsuleWords'
import { followStudio } from './followStudio'

function desktop(overrides: Partial<HostAdapter> = {}) {
  const listeners = new Set<(evt: HostEvent) => void>()
  const adapter = {
    kind: 'mygo',
    caps: {},
    pasteToVault: vi.fn().mockResolvedValue(null),
    captureRegion: vi.fn().mockResolvedValue({ cancelled: false, asset: { asset: { id: 'ast_01SHOT' } } }),
    inspectClipboard: vi.fn().mockResolvedValue({ kind: 'empty' } satisfies ClipboardInspection),
    setCapsuleMode: vi.fn(async (mode) => ({ mode, pinned: false, visible: true })),
    setCapsulePinned: vi.fn(async (pinned) => pinned),
    copyText: vi.fn().mockResolvedValue(undefined),
    copyAsset: vi.fn().mockResolvedValue(undefined),
    toggleCapsule: vi.fn().mockResolvedValue(false),
    openMain: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn().mockResolvedValue(undefined),
    importFiles: vi.fn().mockResolvedValue(null),
    onHostEvent: vi.fn((cb: (evt: HostEvent) => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }),
    ...overrides,
  } as unknown as HostAdapter
  return { adapter, emit: (evt: HostEvent) => act(() => { for (const fn of listeners) fn(evt) }) }
}

const ASSET = {
  id: 'ast_01ABCDEFG', blob_sha256: '3'.repeat(64), title: '', original_name: 'paper grain.png', stage: 'spark', rating: 0,
  source_type: 'web', source_url: 'https://www.example.com/a/b', rights: 'internal', sensitivity: 'normal', qa_status: 'approved',
  revision: 1, created_at: '2026-12-07T00:00:00Z', updated_at: '2026-12-07T00:00:00Z',
}

function serve(items: unknown[] = [ASSET], status = 200) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.startsWith('/api/v1/vault/assets?')) return new Response(JSON.stringify({ total: items.length, items }), { status: 200 })
    if (url === '/api/v1/vault/collections') return new Response(JSON.stringify({ items: [] }), { status: 200 })
    return new Response(JSON.stringify({ asset: { id: 'ast_new' } }), { status: init?.method === 'POST' ? status : 200 })
  })
}

const field = () => screen.getByRole('textbox', { name: /搜索素材|Search the library/ }) as HTMLInputElement
const said = () => screen.getByTestId('capsule-status')

beforeEach(() => {
  Object.defineProperty(window, 'innerHeight', { value: 64, configurable: true, writable: true })
  useI18nStore.setState({ locale: 'zh-CN' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useI18nStore.setState({ locale: 'zh-CN' })
})

describe('the words of the little window', () => {
  it('says every control in Chinese and in English, with no English left in the Chinese', async () => {
    serve()
    const names = () => [...document.querySelectorAll('button, input')].map((el) => el.getAttribute('aria-label') || el.textContent || '')
    render(<CapsuleApp adapter={desktop().adapter} />)
    fireEvent.focus(field())
    await screen.findByText('paper grain.png')
    for (const name of names()) expect(name.replace(/paper grain\.png|example\.com|Weft/g, '')).not.toMatch(/[A-Za-z]{3}/)

    act(() => useI18nStore.setState({ locale: 'en' }))
    for (const name of names()) expect(name).not.toMatch(/[\u4e00-\u9fff]/)
    expect(screen.getByRole('button', { name: 'Capture part of the screen' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Collect' })).toBeInTheDocument()
  })

  it('has both languages for every sentence', () => {
    const zh = capsuleWords(true, '⌘')
    const en = capsuleWords(false, '⌘')
    expect(Object.keys(zh)).toEqual(Object.keys(en))
    for (const [key, value] of Object.entries(en)) {
      if (typeof value === 'string') expect(value, key).not.toMatch(/[\u4e00-\u9fff]/)
    }
    for (const [key, value] of Object.entries(zh)) {
      if (typeof value === 'string') expect(value, key).toMatch(/[\u4e00-\u9fff]/)
    }
    expect(capsuleWords(true, 'Ctrl').findKeys).toContain('Ctrl+V')
    expect(zh.copied({ kind: 'files', fileCount: 3, preview: 'a.png +2 more' })).toBe('a.png 等 3 个文件')
    expect(zh.copied({ kind: 'image', byteLength: 2048, preview: 'PNG image (2 KB)' })).toBe('一张图片 · 2 KB')
  })

  it('names a thing and never its id', async () => {
    serve()
    const { adapter, emit } = desktop()
    render(<CapsuleApp adapter={adapter} />)
    fireEvent.focus(field())
    await screen.findByText('paper grain.png')
    expect(screen.getByTestId('capsule-item-ast_01ABCDEFG').textContent).toContain('收集箱 · example.com')

    emit({ type: 'capsule.captured', assetId: 'ast_01CAPTURED' } as HostEvent)
    await waitFor(() => expect(said()).toHaveTextContent('收进来了'))
    fireEvent.click(screen.getByRole('button', { name: '拷贝「paper grain.png」的图片' }))
    await waitFor(() => expect(said()).toHaveTextContent('已拷贝图片'))
    expect(document.body.textContent).not.toMatch(/ast_01/)
  })
})

describe('what the little window says when something does not work', () => {
  it('does not say a picture came in when the clipboard had none', async () => {
    serve()
    const { adapter } = desktop({
      inspectClipboard: vi.fn().mockResolvedValue({ kind: 'image', byteLength: 4096 }),
      pasteToVault: vi.fn().mockRejectedValue(new Error('clipboard_empty')),
    })
    render(<CapsuleApp adapter={adapter} />)
    fireEvent.focus(field())
    await screen.findByTestId('capsule-clipboard-pill')
    fireEvent.click(screen.getByTestId('capsule-clip-save-btn'))
    await waitFor(() => expect(said()).toHaveTextContent('没有可以粘贴的图片'))
    // The line stays, so that it can be tried again.
    expect(screen.getByTestId('capsule-clipboard-pill')).toBeInTheDocument()
  })

  it('keeps a link that was sent when the daemon refuses it', async () => {
    serve([], 500)
    const { adapter, emit } = desktop()
    render(<CapsuleApp adapter={adapter} />)
    emit({ type: 'capsule.deeplink_capture', capture: { kind: 'url', url: 'https://example.com/x' } } as HostEvent)
    fireEvent.click((await screen.findByTestId('capsule-deeplink-confirm')).querySelector('.weft-capsule-say')!)
    await waitFor(() => expect(said()).toHaveTextContent('没收进来，再试一次'))
    expect(screen.getByTestId('capsule-deeplink-confirm')).toHaveTextContent('https://example.com/x')
  })
})

describe('what has just happened', () => {
  it('is shown for its full time also when the same words are said again', () => {
    vi.useFakeTimers()
    try {
      serve()
      const { adapter, emit } = desktop()
      render(<CapsuleApp adapter={adapter} />)
      const captured = () => emit({ type: 'capsule.captured', assetId: 'ast_01' } as HostEvent)
      captured()
      act(() => { vi.advanceTimersByTime(2000) })
      captured()
      act(() => { vi.advanceTimersByTime(2000) })
      expect(said()).toHaveTextContent('收进来了')
      act(() => { vi.advanceTimersByTime(500) })
      expect(screen.queryByTestId('capsule-status')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

/** A canvas that reads one color everywhere, and the call that hands over a picture of the screen. */
function fakeScreen() {
  const context = {
    drawImage: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), strokeRect: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < w * h; i += 1) data.set([168, 72, 42, 255], i * 4)
      return { data }
    }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  return vi.fn().mockResolvedValue({ cancelled: false, overlayOpened: false, dataUrl: 'data:image/png;base64,AA==' })
}

/** Opens the eyedropper and takes the color in the middle of the screen. */
async function takeColor() {
  fireEvent.click(screen.getByTestId('capsule-btn-eyedropper'))
  const overlay = await screen.findByTestId('capsule-loupe-overlay')
  const img = overlay.querySelector('img')!
  for (const [key, value] of [['complete', true], ['naturalWidth', 100], ['naturalHeight', 100]] as const) {
    Object.defineProperty(img, key, { value, configurable: true })
  }
  const box = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }
  vi.spyOn(img, 'getBoundingClientRect').mockReturnValue(box)
  vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue(box)
  fireEvent.load(img)
  await waitFor(() => {
    fireEvent.mouseMove(overlay, { clientX: 50, clientY: 50 })
    expect(screen.getByTestId('pixel-loupe-hex')).toBeInTheDocument()
  })
  await act(async () => { fireEvent.click(overlay, { clientX: 50, clientY: 50 }) })
}

describe('the eyedropper', () => {
  it('says a color was copied only when it was', async () => {
    serve()
    const { adapter } = desktop({
      copyText: vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined),
      startScreenEyedropper: fakeScreen(),
    })
    render(<CapsuleApp adapter={adapter} />)
    const pickAndClose = async () => {
      await takeColor()
      fireEvent.keyDown(window, { key: 'Escape' })
      await screen.findByTestId('capsule-shell')
    }
    await pickAndClose()
    expect(screen.queryByTestId('capsule-status')).not.toBeInTheDocument()
    await pickAndClose()
    await waitFor(() => expect(said()).toHaveTextContent('已拷贝 #A8482A'))
  })

  it('keeps the color on its bar when the daemon will not take it', async () => {
    serve([], 500)
    const { adapter } = desktop({ startScreenEyedropper: fakeScreen() })
    render(<CapsuleApp adapter={adapter} />)
    await takeColor()
    await act(async () => { fireEvent.click(screen.getByTestId('capsule-loupe-save-swatch')) })
    await waitFor(() => expect(screen.getByTestId('capsule-loupe-picked-bar')).toHaveTextContent('没收进来，再试一次'))
  })
})

describe('the pin and the fields', () => {
  it('lets go of the pin again when the desktop could not pin', async () => {
    serve()
    const { adapter } = desktop({ setCapsulePinned: vi.fn().mockRejectedValue(new Error('refused')) })
    render(<CapsuleApp adapter={adapter} />)
    const pin = screen.getByTestId('capsule-pin-toggle')
    fireEvent.click(pin)
    await waitFor(() => expect(said()).toHaveTextContent('没能固定'))
    expect(pin).toHaveAttribute('aria-pressed', 'false')
  })

  it('leaves words pasted into a field to the field, and takes a picture from there', async () => {
    serve()
    const { adapter } = desktop()
    render(<CapsuleApp adapter={adapter} />)
    fireEvent.click(screen.getByTestId('capsule-tab-drop'))
    fireEvent.drop(screen.getByTestId('capsule-drop-zone'), { dataTransfer: { files: [new File(['a'], 'a.txt')] } })
    const tags = screen.getByRole('textbox', { name: '标签' })
    // fireEvent gives false when the default was prevented: then the field does not get the words.
    expect(fireEvent.paste(tags, { clipboardData: { files: [], getData: () => 'warm, paper' } })).toBe(true)
    expect(adapter.pasteToVault).not.toHaveBeenCalled()
    expect(fireEvent.paste(tags, { clipboardData: { files: [new File(['a'], 'a.png', { type: 'image/png' })], getData: () => '' } })).toBe(false)
    await waitFor(() => expect(adapter.pasteToVault).toHaveBeenCalledTimes(1))
  })
})

describe('the field of the desktop app', () => {
  it('takes pasted words into itself and a picture into the library', async () => {
    serve()
    const inspect = vi.fn().mockResolvedValue({ kind: 'text', content: 'warm\npaper' })
    const { adapter } = desktop({ inspectClipboard: inspect })
    render(<CapsuleApp adapter={adapter} />)
    fireEvent.focus(field())
    fireEvent.keyDown(field(), { key: 'v', metaKey: true })
    await waitFor(() => expect(field().value).toBe('warm paper'))
    expect(adapter.pasteToVault).not.toHaveBeenCalled()

    inspect.mockResolvedValue({ kind: 'image', byteLength: 100 })
    fireEvent.keyDown(field(), { key: 'v', metaKey: true })
    await waitFor(() => expect(adapter.pasteToVault).toHaveBeenCalledTimes(1))
  })

  it('leaves Enter to the input method while it composes', async () => {
    serve()
    const { adapter } = desktop()
    render(<CapsuleApp adapter={adapter} />)
    fireEvent.focus(field())
    await screen.findByText('paper grain.png')
    fireEvent.keyDown(field(), { key: 'Enter', isComposing: true })
    fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229 })
    expect(adapter.copyText).not.toHaveBeenCalled()
    fireEvent.keyDown(field(), { key: 'Enter' })
    await waitFor(() => expect(adapter.copyText).toHaveBeenCalledWith('weft://asset/ast_01ABCDEFG'))
  })
})

describe('what stands in the window', () => {
  it('asks the desktop for its height when there is something to show, without changing the view', async () => {
    serve()
    const { adapter, emit } = desktop()
    render(<CapsuleApp adapter={adapter} />)
    expect(adapter.setCapsuleMode).not.toHaveBeenCalled()
    fireEvent.focus(field())
    await waitFor(() => expect(adapter.setCapsuleMode).toHaveBeenLastCalledWith('search'))
    expect((adapter.setCapsuleMode as ReturnType<typeof vi.fn>).mock.calls).toEqual([['recent'], ['search']])
    // The desktop says both back.
    emit({ type: 'capsule.state', state: { mode: 'recent', pinned: false, visible: true } } as HostEvent)
    expect(screen.getByTestId('capsule-shell')).toHaveAttribute('data-mode', 'search')
    emit({ type: 'capsule.state', state: { mode: 'search', pinned: false, visible: true } } as HostEvent)
    emit({ type: 'capsule.state', state: { mode: 'recent', pinned: false, visible: true } } as HostEvent)
    expect(screen.getByTestId('capsule-shell')).toHaveAttribute('data-mode', 'recent')
  })

  it('counts a window a pixel or so over its closed height as closed', async () => {
    serve()
    window.innerHeight = 65
    const { adapter } = desktop()
    render(<CapsuleApp adapter={adapter} />)
    expect(screen.getByTestId('capsule-shell')).toHaveAttribute('data-expanded', 'false')
    fireEvent.focus(field())
    await waitFor(() => expect(adapter.setCapsuleMode).toHaveBeenLastCalledWith('search'))
    expect(adapter.setCapsuleMode).toHaveBeenNthCalledWith(1, 'recent')
  })

  it('keeps the files that wait while another view is looked at', () => {
    serve()
    render(<CapsuleApp adapter={desktop().adapter} />)
    fireEvent.click(screen.getByTestId('capsule-tab-drop'))
    fireEvent.drop(screen.getByTestId('capsule-drop-zone'), { dataTransfer: { files: [new File(['a'], 'keep.txt')] } })
    fireEvent.click(screen.getByTestId('capsule-tab-search'))
    expect(screen.getByTestId('capsule-drop-shelf')).not.toBeVisible()
    fireEvent.click(screen.getByTestId('capsule-tab-drop'))
    expect(screen.getByTestId('capsule-drop-shelf')).toBeVisible()
    expect(screen.getByTestId('capsule-staged-item')).toHaveTextContent('keep.txt')
    // Nothing waiting, nothing kept behind the other views.
    fireEvent.click(screen.getByRole('button', { name: '清空' }))
    fireEvent.click(screen.getByTestId('capsule-tab-search'))
    expect(screen.queryByTestId('capsule-drop-shelf')).not.toBeInTheDocument()
  })

  it('offers to copy a picture only where the desktop can', async () => {
    const blob = (mime: string) => ({ sha256: 'a'.repeat(64), size: 1, mime, media_kind: mime.split('/')[0], created_at: '' })
    serve([
      { ...ASSET, id: 'ast_png', title: 'still', blob: blob('image/png') },
      { ...ASSET, id: 'ast_mp4', title: 'film', blob: blob('video/mp4') },
      { ...ASSET, id: 'ast_svg', title: 'drawing', blob: blob('image/svg+xml') },
    ])
    render(<CapsuleApp adapter={desktop().adapter} />)
    fireEvent.focus(field())
    await screen.findByText('film')
    expect(screen.getByRole('button', { name: '拷贝「still」的图片' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '拷贝「film」的图片' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '拷贝「drawing」的图片' })).not.toBeInTheDocument()
  })

  it('does not call the library empty when it could not be read', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }))
    render(<CapsuleApp adapter={desktop().adapter} />)
    fireEvent.click(screen.getByTestId('capsule-tab-recent'))
    await waitFor(() => expect(screen.getByTestId('capsule-recent-strip')).toHaveTextContent('没取到最近的素材，再试一次'))
  })

  it('takes up the theme and the language chosen in the other window', () => {
    const stop = followStudio()
    const before = useUIStore.getState().theme
    localStorage.setItem('weft-studio-theme', 'midnight')
    localStorage.setItem('weft-studio-locale', 'en')
    act(() => { window.dispatchEvent(new Event('storage')) })
    expect(document.documentElement.dataset.theme).toBe('midnight')
    expect(useI18nStore.getState().locale).toBe('en')
    stop()
    localStorage.clear()
    useUIStore.getState().setTheme(before)
    localStorage.clear()
  })

  it('fills the window it finds already grown', () => {
    serve()
    window.innerHeight = 420
    render(<CapsuleApp adapter={desktop().adapter} />)
    expect(screen.getByTestId('capsule-shell')).toHaveAttribute('data-expanded', 'true')
  })

  it('gives the folder a line as high as the folder, so it never lies over the button', async () => {
    serve()
    render(<CapsuleApp adapter={desktop().adapter} />)
    fireEvent.click(screen.getByTestId('capsule-tab-drop'))
    fireEvent.drop(screen.getByTestId('capsule-drop-zone'), { dataTransfer: { files: [new File(['a'], 'a.txt', { type: 'text/plain' })] } })
    const select = screen.getByTestId('capsule-folder-select')
    // Neither the select nor what holds it may be given a height of its own.
    for (let el: HTMLElement | null = select; el && !el.classList.contains('weft-capsule-save'); el = el.parentElement) {
      expect(el.className).not.toMatch(/(?:^|\s)!?h-/)
    }
    const css = readFileSync('src/features/capsule/capsule.css', 'utf8') as string
    for (const holder of ['.weft-capsule-save', '.weft-capsule-where', '.weft-capsule-folder']) {
      const body = css.match(new RegExp(`\\n  \\${holder} \\{([^}]*)\\}`))?.[1]
      expect(body, holder).toBeDefined()
      expect(body, holder).not.toMatch(/(?:^|;|\s)(?:max-)?height:/)
    }
    expect(css).toMatch(/\.weft-capsule \.weft-select\[data-bare\] \{[^}]*min-height: 30px/)
  })

  it('keeps the list of files when saving fails, and what was dropped meanwhile when it works', async () => {
    let settle: (r: Response) => void = () => {}
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/v1/vault/collections') return new Response(JSON.stringify({ items: [] }), { status: 200 })
      return new Promise<Response>((resolve) => { settle = resolve })
    })
    render(<CapsuleApp adapter={desktop().adapter} />)
    fireEvent.click(screen.getByTestId('capsule-tab-drop'))
    const drop = (name: string) => fireEvent.drop(screen.getByTestId('capsule-drop-zone'), { dataTransfer: { files: [new File(['a'], name, { type: 'text/plain' })] } })
    drop('first.txt')
    fireEvent.click(screen.getByTestId('capsule-batch-ingest-btn'))
    drop('second.txt')
    await act(async () => { settle(new Response('{}', { status: 201 })) })
    await waitFor(() => expect(screen.getAllByTestId('capsule-staged-item')).toHaveLength(1))
    expect(screen.getByTestId('capsule-staged-item')).toHaveTextContent('second.txt')
    expect(said()).toHaveTextContent('收进来了 1 个')
  })
})
