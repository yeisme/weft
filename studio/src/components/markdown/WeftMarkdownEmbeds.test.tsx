import { readFileSync, readdirSync } from 'node:fs'
import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ingestAsset } from '../../api/endpoints/vault'
import { PREVIEW_VERSION } from '../../formats/registry'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import type { AssetPreviewMeta } from './AssetRefChip'
import { buildHtmlPreviewDoc, HTML_PREVIEW_MAX_CHARS } from './htmlPreviewDoc'
import { LiveMarkdownEditor } from './LiveMarkdownEditor'
import { richAtom } from './LiveRichContent'
import { renderInlineMarkdown } from './WeftMarkdownInline'
import { WeftMarkdown } from './WeftMarkdown'
import { serializeRich } from './richDom'

vi.mock('../../api/endpoints/vault', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/endpoints/vault')>()
  return { ...actual, ingestAsset: vi.fn() }
})

const KATEX_WAIT = { timeout: 8000 }

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({ toasts: [], theme: 'light', daemonReadonly: false })
  useAudioPlayerStore.getState().stopAndClear()
  vi.mocked(ingestAsset).mockReset()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.documentElement.removeAttribute('style')
})

const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``

function renderMd(content: string, props: Partial<React.ComponentProps<typeof WeftMarkdown>> = {}, qc = createStudioQueryClient()) {
  const view = render(
    <QueryClientProvider client={qc}>
      <WeftMarkdown content={content} showToolbar={false} hideMeta {...props} />
    </QueryClientProvider>,
  )
  return { ...view, qc }
}

const lastToast = () => useUIStore.getState().toasts.at(-1)

/** Opens the small menu a button holds and presses one of its lines. */
const pick = (menu: string, item: string) => {
  fireEvent.click(screen.getByTestId(menu))
  fireEvent.click(screen.getByTestId(`context-menu-item-${item}`))
}

// ---------------------------------------------------------------------------------------------
// §4.1 LaTeX
// ---------------------------------------------------------------------------------------------
describe('LaTeX · offline KaTeX rendering', () => {
  it('typesets a display block and exposes its TeX to assistive tech', async () => {
    renderMd('$$\nx^2 + y^2 = z^2\n$$')
    const block = await screen.findByTestId('weft-math-block', undefined, KATEX_WAIT)
    expect(block.querySelector('.katex-display .katex')).not.toBeNull()
    expect(within(block).getByRole('math')).toHaveAttribute('aria-label', 'x^2 + y^2 = z^2')
  })

  it('typesets multi-line environments', async () => {
    renderMd('$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$')
    const block = await screen.findByTestId('weft-math-block', undefined, KATEX_WAIT)
    expect(block.querySelector('.katex-html')).not.toBeNull()
    expect(screen.queryByTestId('weft-math-error')).toBeNull()
  })

  it('typesets inline math inside prose, bold text and headings', async () => {
    renderMd('## Cost $O(n \\log n)$\n\nEuler: $e^{i\\pi}+1=0$ and **time $O(n)$**.')
    await waitFor(() => expect(document.querySelectorAll('[data-testid="weft-math-inline"] .katex')).toHaveLength(3), KATEX_WAIT)
    const strong = document.querySelector('strong') as HTMLElement
    expect(within(strong).getByTestId('weft-math-inline')).toBeInTheDocument()
    expect(document.querySelector('h2 [data-testid="weft-math-inline"]')).not.toBeNull()
  })

  it('does not read prices as formulas, honours \\$, and leaves code spans literal', () => {
    renderMd('It costs $19.99, or $5–$10 for kids. Pay \\$5 and \\$6. Code: `$x$`.')
    const root = screen.getByTestId('weft-markdown')
    expect(root).toHaveTextContent('It costs $19.99, or $5–$10 for kids. Pay $5 and $6. Code: $x$.')
    expect(screen.queryByTestId('weft-math-inline')).toBeNull()
    expect(screen.queryByTestId('weft-math-pending')).toBeNull()
    expect(root.querySelector('code')).toHaveTextContent('$x$')
  })

  it('keeps `*` inside a formula from turning into emphasis', async () => {
    renderMd('See $a*b + c*d$ then *really*.')
    await screen.findByTestId('weft-math-inline', undefined, KATEX_WAIT)
    expect(document.querySelectorAll('em')).toHaveLength(1)
    expect(document.querySelector('em')).toHaveTextContent('really')
  })

  it('keeps a `$$…$$` written inside a sentence in its paragraph: no block element in a <p>, no DOM-nesting warning', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderMd('Before $$a^2+b^2$$ after.\n\n- item $$x$$ here\n\n| col |\n| --- |\n| $$y$$ |')
    await waitFor(() => expect(document.querySelectorAll('.katex-display')).toHaveLength(3), KATEX_WAIT)
    for (const block of screen.getAllByTestId('weft-math-block')) {
      expect(block.tagName).toBe('SPAN') // phrasing content, laid out as a block
      expect(block).toHaveClass('weft-formula')
    }
    expect(document.querySelector('p div, li > p div, td div')).toBeNull()
    const warnings = errors.mock.calls.map((args) => args.map(String).join(' ')).filter((m) => /descendant|validateDOMNesting|hydration/i.test(m))
    expect(warnings).toEqual([])
    // …whereas a standalone display block still owns its own <div>.
    cleanup()
    renderMd('$$\nz\n$$')
    expect((await screen.findByTestId('weft-math-block', undefined, KATEX_WAIT)).tagName).toBe('DIV')
  })

  it('falls back to the source with a short reason when a formula cannot be parsed, without breaking the page', async () => {
    renderMd('Before.\n\n$$\\frac{1}{$$\n\nInline $\\frac{1}{$ too.\n\nStill rendered after it.')
    await waitFor(() => expect(screen.getAllByTestId('weft-math-error')).toHaveLength(2), KATEX_WAIT)
    const [block, inline] = screen.getAllByTestId('weft-math-error')
    expect(block).toHaveTextContent("This formula couldn’t be typeset")
    expect(block).toHaveTextContent('\\frac{1}{') // the source is kept
    expect(block).toHaveTextContent('Unexpected end of input') // KaTeX's reason, trimmed of its position noise
    expect(block).not.toHaveTextContent('ParseError')
    expect(inline).toHaveTextContent('\\frac{1}{')
    expect(inline.getAttribute('title')).toContain('Unexpected end of input')
    expect(screen.getByTestId('weft-markdown')).toHaveTextContent('Still rendered after it.')
  })

  it('shows an unknown command inline in the theme\'s danger colour while the rest of the formula is still typeset', async () => {
    renderMd('Mixed $a + \\foo{x} + b$ done.')
    const inline = await screen.findByTestId('weft-math-inline', undefined, KATEX_WAIT)
    expect(screen.queryByTestId('weft-math-error')).toBeNull()
    expect(inline.innerHTML).toContain('color:var(--danger)')
    expect(inline.innerHTML).not.toContain('#cc0000')
    expect(inline).toHaveTextContent('\\foo')
    expect(inline).toHaveTextContent('b')
  })

  it('never turns KaTeX\'s unsafe commands into links or remote loads (trust: false)', async () => {
    renderMd('$\\href{javascript:alert(1)}{click}$ and $\\includegraphics{https://evil.test/x.png}$')
    await waitFor(() => expect(screen.getAllByTestId('weft-math-inline')).toHaveLength(2), KATEX_WAIT)
    const root = screen.getByTestId('weft-markdown')
    expect(root.querySelector('a, img, [href], [src]')).toBeNull()
    // The TeX source is echoed as TEXT (an aria-label), never as a URL anywhere an engine would follow it.
    for (const el of Array.from(root.querySelectorAll('*'))) {
      for (const attr of ['href', 'src', 'action', 'formaction', 'data']) expect(el.hasAttribute(attr), `${el.tagName}[${attr}]`).toBe(false)
    }
  })

  it('copies the TeX of an inline formula on click and of a block through its button', async () => {
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    renderMd('Inline $a_1 + b$ then\n\n$$ \\sum_{i} i $$')
    const inline = await screen.findByTestId('weft-math-inline', undefined, KATEX_WAIT)
    fireEvent.click(inline)
    await waitFor(() => expect(copy).toHaveBeenCalledWith('a_1 + b'))
    expect(lastToast()).toMatchObject({ tone: 'success', title: 'TeX copied' })

    fireEvent.click(await screen.findByTestId('weft-math-copy'))
    await waitFor(() => expect(copy).toHaveBeenLastCalledWith('\\sum_{i} i'))
  })

  it('speaks zh-CN too', async () => {
    setStudioLocale('zh-CN')
    vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    renderMd('$x$')
    const inline = await screen.findByTestId('weft-math-inline', undefined, KATEX_WAIT)
    expect(inline).toHaveAttribute('title', '点击复制 TeX')
    fireEvent.click(inline)
    await waitFor(() => expect(lastToast()?.title).toBe('已复制 TeX 公式'))
  })
})

describe('LaTeX · the Live rich editor never corrupts a formula', () => {
  it('renders inline math as one non-editable atom whose Markdown source survives serialisation', () => {
    const { container } = render(<div>{renderInlineMarkdown('Say $a*b + c*d$ and \\$5 now, **$O(n)$**', 'rt', { atom: richAtom })}</div>)
    const root = container.firstElementChild as HTMLElement
    expect(Array.from(root.querySelectorAll('[data-md-atom]')).map((a) => a.getAttribute('data-md-src'))).toEqual([
      '$a*b + c*d$',
      '\\$',
      '$O(n)$',
    ])
    expect(serializeRich(root).md).toBe('Say $a*b + c*d$ and \\$5 now, **$O(n)$**')
  })

  it('edits a display formula on the Markdown source surface and writes the change back', async () => {
    const onChange = vi.fn()
    function Harness() {
      const [doc, setDoc] = useState('Intro\n\n$$\nx^2\n$$\n\nOutro')
      return (
        <LiveMarkdownEditor
          value={doc}
          onChange={(next) => {
            onChange(next)
            setDoc(next)
          }}
        />
      )
    }
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByTestId('weft-math-block', undefined, KATEX_WAIT)
    expect(screen.getByTestId('live-md-block-1')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('live-md-block-1'))
    const active = await screen.findByTestId('live-md-active-1')
    expect(active).toHaveAttribute('data-surface', 'source')
    const textarea = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('$$\nx^2\n$$')
    fireEvent.change(textarea, { target: { value: '$$\ny^2\n$$' } })
    expect(onChange).toHaveBeenLastCalledWith('Intro\n\n$$\ny^2\n$$\n\nOutro')
  })
})

// ---------------------------------------------------------------------------------------------
// §4.2 sanitized SVG
// ---------------------------------------------------------------------------------------------
const GOOD_SVG =
  '<svg viewBox="0 0 120 60"><title>Pipeline</title><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs>' +
  '<rect width="120" height="60" fill="url(#g)"/><text x="8" y="34">Spark → Curated</text></svg>'

const HOSTILE_SVG =
  '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><foreignObject><div onclick="alert(3)">x</div></foreignObject>' +
  '<a href="javascript:alert(4)"><rect width="5" height="5" onmouseover="alert(5)" style="fill:url(javascript:alert(6))"/></a><circle r="2" fill="red"/></svg>'

describe('pictures on websites', () => {
  const page = (content: string) => render(<MemoryRouter><WeftMarkdown content={content} showToolbar={false} hideMeta /></MemoryRouter>)

  it('are links and load nothing, whether they are described or not', () => {
    const { container } = page('![](https://thumb.test/mould_%281790%29.jpg)\n\nA mould from a mill near Basel\n\nSee ![the sheet](http://a.test/x.png) here.')
    const links = screen.getAllByTestId('md-picture-elsewhere')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Picture', 'https://thumb.test/mould_%281790%29.jpg'], ['the sheet', 'http://a.test/x.png']])
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).not.toMatch(/[![\]()]/)
  })

  it('are named in Chinese too', () => {
    setStudioLocale('zh-CN')
    page('![](https://a.test/x.png)')
    expect(screen.getByTestId('md-picture-elsewhere')).toHaveTextContent('图片')
  })

  it('that lead somewhere, such as a badge, go there', () => {
    const { container } = page('[![Build](https://ci.test/b.svg)](https://ci.test/run) and [a link](https://a.test/)')
    expect(screen.getByTestId('md-picture-elsewhere')).toHaveAttribute('href', 'https://ci.test/run')
    expect(container.textContent).toContain('Build and a link')
  })

  it('stay as they were written in the rich editor', () => {
    const source = 'See ![the sheet](https://a.test/x.png) and [![Build](https://ci.test/b.svg)](https://ci.test/run).'
    const { container } = render(<div>{renderInlineMarkdown(source, 'k', { atom: richAtom })}</div>)
    expect(container.querySelectorAll('[contenteditable="false"]')).toHaveLength(2)
    expect(serializeRich(container.firstElementChild as HTMLElement).md).toBe(source)
  })
})

describe('SVG fences · sanitized inline render', () => {
  it('draws ```svg and ```weft-svg inline instead of showing a code block', () => {
    renderMd(`${fence('svg', GOOD_SVG)}\n\n${fence('weft-svg', GOOD_SVG)}`)
    const blocks = screen.getAllByTestId('weft-svg-block')
    expect(blocks).toHaveLength(2)
    for (const block of blocks) {
      expect(block.querySelector('[data-testid="weft-svg-render"] svg')).not.toBeNull()
      expect(block).toHaveTextContent('Spark → Curated')
      expect(block).toHaveTextContent('Pipeline')
    }
    expect(screen.queryByTestId('weft-code-block')).toBeNull()
  })

  it('strips scripts, foreignObject, handlers and javascript: URIs from what reaches the DOM', () => {
    renderMd(fence('svg', HOSTILE_SVG))
    const block = screen.getByTestId('weft-svg-block')
    expect(block.querySelector('script, foreignObject, foreignobject, a, style')).toBeNull()
    for (const el of Array.from(block.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) {
        expect(attr.name.toLowerCase().startsWith('on'), `${el.tagName}.${attr.name}`).toBe(false)
      }
    }
    expect(block.innerHTML).not.toMatch(/javascript:|alert\(/i)
    expect(block.querySelector('circle')).not.toBeNull() // the harmless part is still drawn
    expect(screen.getByTestId('weft-svg-sanitized')).toHaveTextContent(/Unsafe parts left out: \d+/)
  })

  it('never lets the SVG take over the page: no class, no fixed positioning, ids namespaced per card', () => {
    const takeover = '<svg viewBox="0 0 9 9" class="fixed inset-0 z-50" style="position:fixed;top:0;width:100vw"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="9" height="9"/></svg>'
    renderMd(`${fence('svg', takeover)}\n\n${fence('svg', takeover)}`)
    const [a, b] = screen.getAllByTestId('weft-svg-render').map((el) => el.querySelector('svg') as SVGElement)
    for (const svg of [a, b]) {
      expect(svg.getAttribute('class')).toBeNull()
      expect(svg.getAttribute('style')).toBeNull()
    }
    const ids = Array.from(document.querySelectorAll('linearGradient')).map((g) => g.id)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    expect(a.querySelector('rect')?.getAttribute('fill')).toBe(`url(#${ids[0]})`)
  })

  it('stops a viewBox-only drawing from being stretched across the whole card, and honours an explicit size', () => {
    renderMd(
      [
        fence('svg', '<svg viewBox="0 0 200 100"><rect width="200" height="100"/></svg>'),
        fence('svg', '<svg viewBox="0 0 24 24"><circle r="9"/></svg>'),
        fence('svg', '<svg width="300" height="150" viewBox="0 0 200 100"><rect width="200" height="100"/></svg>'),
      ].join('\n\n'),
    )
    const caps = screen.getAllByTestId('weft-svg-render').map((el) => el.style.getPropertyValue('--svg-cap'))
    expect(caps).toEqual(['400px', '120px', ''])
    // The cap is a ceiling on top of "never wider than the text".
    expect(readFileSync('src/components/markdown/embeds.css', 'utf8')).toMatch(/\.weft-drawing > svg \{[^}]*max-width: min\(100%, var\(--svg-cap, 100%\)\)/)
    // Looking closer must not inherit the cap.
    fireEvent.click(screen.getAllByTestId('weft-svg-render')[1])
    expect(screen.getByTestId('weft-svg-lightbox-stage').style.getPropertyValue('--svg-cap')).toBe('')
  })

  it('toggles between the drawing and the original source (as text, never as markup)', () => {
    renderMd(fence('svg', HOSTILE_SVG))
    pick('weft-svg-more', 'svg-source')
    expect(screen.queryByTestId('weft-svg-render')).toBeNull()
    expect(screen.getByTestId('weft-svg-source')).toHaveTextContent('<script>alert(2)</script>')
    expect(document.querySelector('script')).toBeNull()
    fireEvent.click(screen.getByTestId('weft-svg-show-drawing'))
    expect(screen.getByTestId('weft-svg-render')).toBeInTheDocument()
  })

  it('puts paper under dark lines on a dark page only, and under any drawing on request', () => {
    const dark = '<svg viewBox="0 0 9 9"><path d="M0 0h9" stroke="#111111"/></svg>'
    renderMd(fence('svg', dark))
    const drawing = () => screen.getByTestId('weft-svg-render')
    expect(drawing()).not.toHaveAttribute('data-paper')
    act(() => useUIStore.setState({ theme: 'midnight' }))
    expect(drawing()).toHaveAttribute('data-paper')
    pick('weft-svg-more', 'svg-paper')
    expect(drawing()).not.toHaveAttribute('data-paper')
  })

  it('opens an inspect lightbox that closes on Escape and on the backdrop, not on a click inside', () => {
    renderMd(fence('svg', GOOD_SVG))
    fireEvent.click(screen.getByTestId('weft-svg-render'))
    let dialog = screen.getByRole('dialog')
    expect(within(dialog).getByTestId('weft-svg-lightbox-stage').querySelector('svg')).not.toBeNull()

    fireEvent.mouseDown(within(dialog).getByTestId('weft-svg-lightbox-stage'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    // A real key press is dispatched at the FOCUSED element and bubbles up; the focus trap has put focus inside.
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByTestId('weft-svg-render')) // the drawing itself also opens it
    dialog = screen.getByRole('dialog')
    fireEvent.mouseDown(dialog.parentElement as HTMLElement)
    expect(screen.queryByRole('dialog')).toBeNull()

    // …and when focus is outside the overlay (the page body), Escape still reaches the Modal's own listener.
    fireEvent.click(screen.getByTestId('weft-svg-render'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes only itself on Escape — a surface listening further up (a drawer, zen mode) must not also react', () => {
    const outer = vi.fn()
    window.addEventListener('keydown', outer)
    renderMd(fence('svg', GOOD_SVG))
    fireEvent.click(screen.getByTestId('weft-svg-render'))
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(outer).not.toHaveBeenCalled()
    window.removeEventListener('keydown', outer)
  })

  it('keeps Tab inside the open lightbox: the Modal focus trap still sees keys typed in it', () => {
    renderMd(fence('svg', GOOD_SVG))
    fireEvent.click(screen.getByTestId('weft-svg-render'))
    const dialog = screen.getByRole('dialog')
    const focusables = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled])'))
    const [first, last] = [focusables[0], focusables[focusables.length - 1]]
    expect(first).toHaveAttribute('aria-label', 'Close modal')
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' }) // would walk out to the page behind the overlay without the trap
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('zooms inside the lightbox within sane bounds', () => {
    renderMd(fence('svg', GOOD_SVG))
    fireEvent.click(screen.getByTestId('weft-svg-render'))
    const reset = screen.getByTestId('weft-svg-zoom-reset')
    expect(reset).toHaveTextContent('100%')
    fireEvent.click(screen.getByTestId('weft-svg-zoom-in'))
    expect(reset).toHaveTextContent('125%')
    for (let i = 0; i < 20; i += 1) fireEvent.click(screen.getByTestId('weft-svg-zoom-in'))
    expect(reset).toHaveTextContent('400%')
    expect(screen.getByTestId('weft-svg-zoom-in')).toBeDisabled()
    fireEvent.click(reset)
    expect(reset).toHaveTextContent('100%')
  })

  it('downloads a clean, standalone .svg', async () => {
    const created: Blob[] = []
    const names: string[] = []
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob)
      return 'blob:svg'
    }) as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      names.push(this.download)
    })
    try {
      renderMd(fence('svg', HOSTILE_SVG))
      pick('weft-svg-more', 'svg-download')
      expect(names[0]).toMatch(/^ai-svg-\d{8}-\d{6}\.svg$/)
      expect(created[0].type).toContain('image/svg+xml')
      const text = await created[0].text()
      expect(text).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
      expect(text).not.toMatch(/script|foreignObject|onload|javascript/i)
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:svg')
    } finally {
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
  })
})

describe('SVG fences · Save to Vault', () => {
  it('uploads the SANITIZED file with source_label "ai-svg", toasts, and refreshes the vault queries', async () => {
    vi.mocked(ingestAsset).mockResolvedValue({ asset: { id: 'ast_new' } } as never)
    const { qc } = renderMd(fence('svg', HOSTILE_SVG.replace('<circle', '<title>Hostile</title><circle')))
    const invalidate = vi.spyOn(qc, 'invalidateQueries')

    fireEvent.click(screen.getByTestId('weft-svg-save'))
    await waitFor(() => expect(ingestAsset).toHaveBeenCalledTimes(1))
    const input = vi.mocked(ingestAsset).mock.calls[0][0]
    expect(input).toMatchObject({ source_label: 'ai-svg', title: 'Hostile' })
    const file = input.file as File
    expect(file.name).toMatch(/^ai-svg-\d{8}-\d{6}\.svg$/)
    expect(file.type).toBe('image/svg+xml')
    const text = await file.text()
    expect(text).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    expect(text).not.toMatch(/script|foreignObject|onload|javascript|alert/i)

    await waitFor(() => expect(lastToast()).toMatchObject({ tone: 'success', title: 'Saved to the library' }))
    const keys = invalidate.mock.calls.map(([filters]) => (filters as { queryKey: unknown[] }).queryKey)
    expect(keys).toEqual(expect.arrayContaining([['vaultAssets'], ['vaultFacets']]))
    // One save per drawing: the button settles on "Saved" and cannot double-post.
    const save = screen.getByTestId('weft-svg-save')
    expect(save).toBeDisabled()
    expect(save).toHaveAttribute('aria-label', 'Saved to the library')
  })

  it('names an untitled drawing so repeated saves stay distinguishable (zh-CN copy)', async () => {
    setStudioLocale('zh-CN')
    vi.mocked(ingestAsset).mockResolvedValue({ asset: { id: 'a' } } as never)
    renderMd(fence('svg', '<svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg>'))
    fireEvent.click(screen.getByTestId('weft-svg-save'))
    await waitFor(() => expect(ingestAsset).toHaveBeenCalled())
    expect(vi.mocked(ingestAsset).mock.calls[0][0].title).toMatch(/^AI 生成的 SVG · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    await waitFor(() => expect(lastToast()?.title).toBe('已存入素材库'))
  })

  it('reports a failed upload and leaves the button usable', async () => {
    vi.mocked(ingestAsset).mockRejectedValue(new Error('vault is full'))
    renderMd(fence('svg', GOOD_SVG))
    fireEvent.click(screen.getByTestId('weft-svg-save'))
    await waitFor(() => expect(lastToast()).toMatchObject({ tone: 'error', title: 'Couldn’t save the drawing' }))
    expect(screen.getByTestId('weft-svg-save')).not.toBeDisabled()
  })

  it('cannot save while the daemon is read-only or when there is nothing safe to draw', () => {
    useUIStore.setState({ daemonReadonly: true })
    renderMd(fence('svg', GOOD_SVG))
    expect(screen.getByTestId('weft-svg-save')).toBeDisabled()
    cleanup()
    useUIStore.setState({ daemonReadonly: false })
    renderMd(fence('svg', '<svg viewBox="0 0 1 1"><rect></svg>'))
    for (const id of ['weft-svg-save', 'weft-svg-more', 'weft-svg-render']) expect(screen.queryByTestId(id)).toBeNull()
  })
})

describe('SVG fences · degrade gracefully', () => {
  it('shows a half-streamed SVG quietly, as source', () => {
    renderMd(fence('svg', '<svg viewBox="0 0 10 10"><rect width="5"'))
    expect(screen.getByTestId('weft-svg-streaming')).toHaveTextContent('Still being drawn')
    expect(screen.getByTestId('weft-svg-source')).toHaveTextContent('<rect width="5"')
    expect(screen.queryByTestId('weft-svg-invalid')).toBeNull()
  })

  it('warns when a complete SVG cannot be drawn safely, and shows what it was given', () => {
    renderMd(fence('svg', '<!DOCTYPE svg [<!ENTITY x "boom">]><svg viewBox="0 0 1 1"><text>&x;</text></svg>'))
    expect(screen.getByTestId('weft-svg-invalid')).toHaveTextContent('can’t be drawn safely')
    expect(screen.getByTestId('weft-svg-source')).toHaveTextContent('<!ENTITY x')
    expect(screen.queryByTestId('weft-svg-render')).toBeNull()
  })
})

// ---------------------------------------------------------------------------------------------
// §4.2 weft-ui generative cards
// ---------------------------------------------------------------------------------------------
describe('weft-ui · declarative cards', () => {
  it('draws a KPI row', () => {
    renderMd(
      fence('weft-ui', JSON.stringify({ type: 'metrics', title: 'Q3', items: [{ label: 'Revenue', value: '$1.2M', delta: '+12%' }, { label: 'Churn', value: '3.1%', delta: '−0.4%' }] })),
    )
    const card = screen.getByTestId('weft-ui-metrics')
    expect(card).toHaveTextContent('Q3')
    expect(card).toHaveTextContent('Revenue')
    expect(card).toHaveTextContent('$1.2M')
    expect(card).toHaveTextContent('+12%')
    // Whether more is better is the author's to say: without a tone the change is a plain word.
    expect(card.querySelector('[data-tone]')).toBeNull()
    expect(screen.queryByTestId('weft-code-block')).toBeNull()
  })

  it('colours a change only when the author says it is good or bad, and marks nothing at all with ±', () => {
    renderMd(fence('weft-ui', JSON.stringify({ type: 'metrics', items: [
      { label: 'Revenue', value: '12', delta: '+2', tone: 'ok' },
      { label: 'Churn', value: '3', delta: '+1', tone: 'danger' },
      { label: 'Shipped', value: '9', delta: '0' },
      { label: 'Speed', value: '40', delta: '5', trend: 'up' },
    ] })))
    const changes = Array.from(screen.getByTestId('weft-ui-metrics').querySelectorAll('.ui-number-change'))
    expect(changes.map((change) => change.textContent)).toEqual(['+2', '+1', '±0', '↑ 5'])
    expect(changes.map((change) => change.getAttribute('data-tone'))).toEqual(['ok', 'danger', null, null])
  })

  it('draws bars with labels, values and an accessible name, standing up or lying down', () => {
    renderMd(
      `${fence('weft-ui', '{"type":"bar-chart","title":"Downloads","unit":"k","data":[{"label":"Mon","value":12},{"label":"Tue","value":18},{"label":"Wed","value":7}]}')}\n\n` +
        fence('weft-ui', `{"type":"chart","title":"Long","data":[${Array.from({ length: 9 }, (_, i) => `{"label":"item ${i}","value":${i + 1}}`).join(',')}]}`),
    )
    const [vertical, horizontal] = screen.getAllByTestId('weft-ui-chart')
    expect(vertical).toHaveAttribute('role', 'img')
    expect(vertical.getAttribute('aria-label')).toContain('Bar chart: Downloads')
    expect(vertical.getAttribute('aria-label')).toContain('Mon 12')
    const bars = Array.from(vertical.querySelectorAll<HTMLElement>('.ui-bar'))
    expect(bars.map((bar) => bar.textContent)).toEqual(['Mon12', 'Tue18', 'Wed7'])
    expect(vertical.querySelector('.ui-bars')).toHaveAttribute('data-direction', 'up')
    // The unit is said once, beside the title.
    expect(vertical).toHaveTextContent('Unit: k')
    // taller bar for the larger value
    const sizes = bars.map((bar) => Number(bar.style.getPropertyValue('--size')))
    expect(sizes).toEqual([12 / 18, 1, 7 / 18])
    expect(horizontal.querySelector('.ui-bars')).toHaveAttribute('data-direction', 'across')
    expect(horizontal.querySelectorAll('.ui-bar')).toHaveLength(9)
  })

  it('lays bars down when their values are too long to stand above them, and keeps values below zero apart', () => {
    renderMd(fence('weft-ui', JSON.stringify({ type: 'bar-chart', bars: [{ label: 'a', value: 1200000, display: '1,200,000 元' }, { label: 'b', value: -300000 }] })))
    const chart = screen.getByTestId('weft-ui-chart')
    const [, below] = Array.from(chart.querySelectorAll<HTMLElement>('.ui-bar'))
    expect(chart.querySelector('.ui-bars')).toHaveAttribute('data-direction', 'across')
    expect(chart.querySelector('.ui-bars')).toHaveAttribute('data-negative', 'true')
    expect(below).toHaveAttribute('data-below', 'true')
    expect(below.style.getPropertyValue('--from')).toBe('0')
  })

  it('draws a comparison table with a highlighted column and ✓ marks', () => {
    renderMd(
      fence('weft-ui', JSON.stringify({ type: 'comparison', title: 'Plans', columns: ['Free', { label: 'Pro', highlight: true }], rows: [{ label: 'Price', values: ['$0', '$9'] }, ['Export', false, true]] })),
    )
    const card = screen.getByTestId('weft-ui-comparison')
    // The recommended column is told in words too, not only by its weight and line.
    expect(within(card).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['', 'Free', 'Pro (recommended)'])
    expect(within(card).getByRole('cell', { name: '$9' })).toHaveAttribute('data-best', 'true')
    expect(card.querySelectorAll('svg[aria-label="Yes"]')).toHaveLength(1)
    expect(within(card).getByRole('cell', { name: 'No' })).toBeInTheDocument()
    expect(card.querySelectorAll('tbody th[scope="row"]')).toHaveLength(2)
  })

  it('puts the head of the column of row names into the corner, so that values stand under their own names', () => {
    renderMd(fence('weft-ui', JSON.stringify({ type: 'comparison', columns: ['', 'Web', 'File'], rows: [['Offline', false, true]] })))
    const card = screen.getByTestId('weft-ui-comparison')
    expect(Array.from(card.querySelectorAll('thead th')).map((th) => th.textContent)).toEqual(['', 'Web', 'File'])
    expect(card.querySelectorAll('tbody td')).toHaveLength(2)
    expect(within(card).getAllByRole('cell')[1].querySelector('svg[aria-label="Yes"]')).not.toBeNull()
  })

  it('names the ✓ for screen readers in the reader\'s language', () => {
    setStudioLocale('zh-CN')
    renderMd(fence('weft-ui', JSON.stringify({ type: 'comparison', columns: ['A'], rows: [['x', true]] })))
    expect(screen.getByTestId('weft-ui-comparison').querySelector('svg[aria-label="是"]')).not.toBeNull()
  })

  it('draws a timeline and a card list (including the typeless `cards` fallback)', () => {
    renderMd(
      `${fence('weft-ui', '{"type":"timeline","title":"Roadmap","steps":[{"title":"Kickoff","date":"Jan","status":"done"},{"title":"Beta","status":"active"},{"title":"Launch"}]}')}\n\n` +
        fence('weft-ui', '{"items":[{"title":"Idea","body":"Sketch it","tag":"new","tone":"ok"}]}'),
    )
    const steps = within(screen.getByTestId('weft-ui-timeline')).getAllByRole('listitem')
    expect(steps.map((s) => s.getAttribute('data-status'))).toEqual(['done', 'active', 'todo'])
    expect(steps[0]).toHaveTextContent('Jan')
    const cards = screen.getByTestId('weft-ui-cards')
    expect(cards).toHaveTextContent('Idea')
    expect(cards).toHaveTextContent('Sketch it')
    expect(cards).toHaveTextContent('new')
  })

  it('draws several cards from one fence', () => {
    renderMd(fence('weft-ui', '[{"type":"metrics","items":[{"label":"a","value":1}]},{"type":"timeline","steps":["x"]}]'))
    expect(screen.getByTestId('weft-ui-metrics')).toBeInTheDocument()
    expect(screen.getByTestId('weft-ui-timeline')).toBeInTheDocument()
  })

  it('treats every payload string as text and only ever styles with theme tokens', () => {
    renderMd(
      fence(
        'weft-ui',
        JSON.stringify({
          type: 'cards',
          items: [{ title: '<img src=x onerror=alert(1)>', body: '<script>alert(2)</script>', tone: 'url(http://evil.test/x)' }],
        }),
      ),
    )
    const card = screen.getByTestId('weft-ui-block')
    expect(card.querySelector('img, script')).toBeNull()
    expect(card).toHaveTextContent('<img src=x onerror=alert(1)>')
    // A tone that is not one of the theme's falls back, and nothing of it reaches a style.
    for (const el of card.querySelectorAll('[style]')) expect(el.getAttribute('style')).not.toMatch(/url\(|evil|http/i)
  })

  it('stays quiet while a card is still streaming, and explains a card that is wrong', () => {
    const partial = ['```weft-ui', '{"type":"metrics","items":[{"label":"a"'].join('\n')
    renderMd(partial, { streaming: true })
    expect(screen.getByTestId('weft-ui-streaming')).toHaveTextContent('Still being written')
    expect(screen.queryByTestId('weft-ui-source')).toBeNull()
    cleanup()

    renderMd(partial)
    expect(screen.getByTestId('weft-ui-source')).toHaveTextContent('"items"')
    expect(screen.queryByTestId('weft-ui-streaming')).toBeNull()
    expect(screen.getByTestId('weft-ui-invalid')).toBeVisible()
    cleanup()

    renderMd(fence('weft-ui', '{not json}'))
    expect(screen.getByTestId('weft-ui-invalid')).toHaveTextContent('isn’t valid JSON yet')
    cleanup()

    renderMd(fence('weft-ui', '{"type":"sparkles"}'))
    expect(screen.getByTestId('weft-ui-invalid')).toHaveTextContent('“sparkles” cannot be drawn yet')
    cleanup()

    renderMd(fence('weft-ui', '{"type":"metrics","items":[]}'))
    expect(screen.getByTestId('weft-ui-invalid')).toHaveTextContent('nothing in here yet')
    expect(screen.getByTestId('weft-ui-toggle-source')).toBeDisabled()
  })

  it('switches to the source and back', () => {
    renderMd(fence('weft-ui', '{"type":"metrics","items":[{"label":"a","value":1}]}'))
    fireEvent.click(screen.getByTestId('weft-ui-toggle-source'))
    expect(screen.getByTestId('weft-ui-source')).toHaveTextContent('"metrics"')
    expect(screen.queryByTestId('weft-ui-metrics')).toBeNull()
    fireEvent.click(screen.getByTestId('weft-ui-toggle-source'))
    expect(screen.getByTestId('weft-ui-metrics')).toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------------------------
// §4.2 html-preview sandbox
// ---------------------------------------------------------------------------------------------
describe('html-preview · sandboxed iframe', () => {
  const PAGE = '<h1 id="hi">Hello</h1><script>document.title = "x"</script>'

  it('renders ONLY `allow-scripts` — an opaque origin, no forms, popups, modals or top navigation', () => {
    renderMd(fence('html-preview', PAGE))
    const frame = screen.getByTestId('weft-html-preview-frame') as HTMLIFrameElement
    expect(frame.tagName).toBe('IFRAME')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('sandbox')).not.toMatch(/same-origin|forms|popups|modals|top-navigation|downloads/)
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(frame.getAttribute('title')).toBe('Small page')
    expect(frame.getAttribute('src')).toBeNull()
    // The agent's markup lives inside the frame's document, not in this one.
    expect(document.getElementById('hi')).toBeNull()
    expect(document.querySelector('script')).toBeNull()
  })

  it('injects the live theme tokens and the base style into a complete document', () => {
    document.documentElement.style.setProperty('--ink', '#123456')
    document.documentElement.style.setProperty('--bg-surface', 'rgb(250, 249, 245)')
    renderMd(fence('html-preview', PAGE))
    const doc = (screen.getByTestId('weft-html-preview-frame') as HTMLIFrameElement).getAttribute('srcdoc') as string
    expect(doc).toMatch(/^<!doctype html><html><head><meta charset="utf-8">/)
    expect(doc).toContain('<style>:root{')
    expect(doc).toContain('--ink:#123456')
    expect(doc).toContain('--bg-surface:rgb(250, 249, 245)')
    expect(doc).toContain('color-scheme:light')
    expect(doc).toContain(PAGE)
  })

  it('follows the app theme', () => {
    renderMd(fence('html-preview', PAGE))
    const frame = screen.getByTestId('weft-html-preview-frame')
    expect(frame.getAttribute('srcdoc')).toContain('color-scheme:light')
    act(() => useUIStore.setState({ theme: 'midnight' }))
    expect(frame.getAttribute('srcdoc')).toContain('color-scheme:dark')
  })

  it('merges the base style into an agent-supplied full document instead of nesting a second one', () => {
    const full = '<!doctype html><html lang="en"><head><title>T</title></head><body>B</body></html>'
    const doc = buildHtmlPreviewDoc(full, '--ink:#111', false)
    expect(doc.match(/<head/g)).toHaveLength(1)
    expect(doc.match(/<html/g)).toHaveLength(1)
    expect(doc).toMatch(/<head><meta charset="utf-8">.*<\/style><title>T<\/title>/)
    expect(buildHtmlPreviewDoc('<html><body>x</body></html>', '', true)).toMatch(/<html><head><meta charset="utf-8">.*color-scheme:dark.*<\/head><body>x/)
    expect(buildHtmlPreviewDoc('<p>x</p>', '', false)).toMatch(/<body><p>x<\/p><\/body>/)
  })

  it('cannot be broken out of through the attribute that carries it', () => {
    const hostile = '</iframe><script>window.__pwned = 1</script><iframe srcdoc="'
    renderMd(fence('html-preview', hostile))
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    expect(document.querySelector('script')).toBeNull()
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined()
    expect(screen.getByTestId('weft-html-preview-frame').getAttribute('srcdoc')).toContain(hostile)
  })

  it('toggles source and expand, and keeps typing out of the frame while a fence is still streaming', () => {
    vi.useFakeTimers()
    const view = renderMd(fence('html-preview', '<p>one</p>'))
    const frame = screen.getByTestId('weft-html-preview-frame')
    expect(frame).not.toHaveAttribute('data-tall')
    fireEvent.click(screen.getByTestId('weft-html-toggle-expand'))
    expect(frame).toHaveAttribute('data-tall')
    expect(screen.getByTestId('weft-html-toggle-expand')).toHaveAttribute('aria-pressed', 'true')

    view.rerender(
      <QueryClientProvider client={view.qc}>
        <WeftMarkdown content={fence('html-preview', '<p>one</p><p>two</p>')} showToolbar={false} hideMeta />
      </QueryClientProvider>,
    )
    expect(frame.getAttribute('srcdoc')).not.toContain('two') // settled, not reloaded per token
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(frame.getAttribute('srcdoc')).toContain('<p>two</p>')

    fireEvent.click(screen.getByTestId('weft-html-toggle-source'))
    expect(screen.queryByTestId('weft-html-preview-frame')).toBeNull()
    expect(screen.getByTestId('weft-html-source')).toHaveTextContent('<p>two</p>')
    expect(screen.queryByTestId('weft-html-toggle-expand')).toBeNull()
  })

  it('refuses to run an oversized document and shows its source instead', () => {
    renderMd(fence('html-preview', `<p>${'x'.repeat(HTML_PREVIEW_MAX_CHARS + 10)}</p>`))
    expect(screen.queryByTestId('weft-html-preview-frame')).toBeNull()
    expect(screen.getByTestId('weft-html-too-large')).toHaveTextContent('too large to run')
    expect(screen.getByTestId('weft-html-source')).toBeInTheDocument()
    expect(screen.queryByTestId('weft-html-note')).toBeNull()
  })

  it('is honest that the app\'s security policy may stop scripts, while the sandbox note stays out of the way of the source view', () => {
    renderMd(fence('html-preview', PAGE))
    const note = screen.getByTestId('weft-html-note')
    expect(note).toHaveTextContent('Runs on its own. Scripts may not run.')
    fireEvent.click(screen.getByTestId('weft-html-toggle-source'))
    expect(screen.queryByTestId('weft-html-note')).toBeNull()
    fireEvent.click(screen.getByTestId('weft-html-toggle-source'))
    expect(screen.getByTestId('weft-html-note')).toBeInTheDocument()
  })

  it('says the same in zh-CN', () => {
    setStudioLocale('zh-CN')
    renderMd(fence('html-preview', PAGE))
    expect(screen.getByTestId('weft-html-note')).toHaveTextContent('隔离运行，脚本可能不执行')
  })
})

// ---------------------------------------------------------------------------------------------
// §4.3 native video embed
// ---------------------------------------------------------------------------------------------
const VIDEO_META: Record<string, AssetPreviewMeta> = { ast_v1: { title: 'Demo reel', media_kind: 'video' } }

describe('MarkdownVideoEmbed · weft://asset video', () => {
  it('renders a native, responsive <video> for a known video asset', () => {
    renderMd('@[Demo reel](weft://asset/ast_v1)', { assetMetaMap: VIDEO_META })
    const card = screen.getByTestId('weft-video-embed-ast_v1')
    expect(card).toHaveTextContent('Demo reel')
    const video = screen.getByTestId('weft-video-player-ast_v1') as HTMLVideoElement
    expect(video.tagName).toBe('VIDEO')
    expect(video.controls).toBe(true)
    expect(video.hasAttribute('playsinline')).toBe(true)
    expect(video.getAttribute('preload')).toBe('metadata')
    expect(video.getAttribute('poster')).toBe(`/api/v1/vault/assets/ast_v1/content?variant=preview1024&v=${PREVIEW_VERSION}`)
    expect(video.getAttribute('src')).toBe('/api/v1/vault/assets/ast_v1/content?variant=original')
    expect(video.style.getPropertyValue('--ratio')).toBe('') // 16:9 until the film says otherwise
    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1080 })
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1920 })
    fireEvent.loadedMetadata(video)
    expect(video.style.getPropertyValue('--ratio')).toBe('0.5625')
    expect(screen.queryByTestId('weft-asset-card-ast_v1')).toBeNull()
    expect(screen.queryByTestId('weft-audio-embed-ast_v1')).toBeNull()
  })

  it('offers 0.75× · 1× · 1.25× · 1.5× · 2×, applies the choice, and follows the native speed menu', () => {
    renderMd('weft://asset/ast_v1', { assetMetaMap: VIDEO_META })
    const video = screen.getByTestId('weft-video-player-ast_v1') as HTMLVideoElement
    const speed = screen.getByTestId('weft-video-speed-ast_v1')
    expect(speed).toHaveTextContent('1×')
    fireEvent.click(speed)
    expect(within(screen.getByRole('menu')).getAllByRole('menuitemradio').map((line) => line.textContent)).toEqual(['0.75×', '1×', '1.25×', '1.5×', '2×'])

    fireEvent.click(screen.getByTestId('context-menu-item-speed-1.5'))
    expect(video.playbackRate).toBe(1.5)
    expect(speed).toHaveTextContent('1.5×')

    video.playbackRate = 0.75 // changed from the browser's own controls
    fireEvent(video, new Event('ratechange'))
    expect(speed).toHaveTextContent('0.75×')

    pick('weft-video-speed-ast_v1', 'speed-2')
    expect(video.playbackRate).toBe(2)
    video.playbackRate = 1 // a new source resets the element; the user's choice is re-applied on metadata
    fireEvent.loadedMetadata(video)
    expect(video.playbackRate).toBe(2)
  })

  it('shows Picture-in-Picture only where the engine supports it, and toggles it', async () => {
    renderMd('weft://asset/ast_v1', { assetMetaMap: VIDEO_META })
    expect(screen.queryByTestId('weft-video-pip-ast_v1')).toBeNull()
    cleanup()

    const request = vi.fn(async () => undefined)
    const exit = vi.fn(async () => undefined)
    Object.defineProperty(document, 'pictureInPictureEnabled', { configurable: true, value: true })
    Object.defineProperty(document, 'exitPictureInPicture', { configurable: true, value: exit })
    Object.defineProperty(HTMLVideoElement.prototype, 'requestPictureInPicture', { configurable: true, value: request })
    try {
      renderMd('weft://asset/ast_v1', { assetMetaMap: VIDEO_META })
      const video = screen.getByTestId('weft-video-player-ast_v1')
      const pip = screen.getByTestId('weft-video-pip-ast_v1')
      fireEvent.click(pip)
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1))

      act(() => {
        fireEvent(video, new Event('enterpictureinpicture'))
      })
      expect(pip).toHaveAttribute('aria-pressed', 'true')
      Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, value: video })
      fireEvent.click(pip)
      await waitFor(() => expect(exit).toHaveBeenCalledTimes(1))
      act(() => {
        fireEvent(video, new Event('leavepictureinpicture'))
      })
      expect(pip).toHaveAttribute('aria-pressed', 'false')
    } finally {
      Reflect.deleteProperty(document, 'pictureInPictureEnabled')
      Reflect.deleteProperty(document, 'exitPictureInPicture')
      Reflect.deleteProperty(document, 'pictureInPictureElement')
      Reflect.deleteProperty(HTMLVideoElement.prototype, 'requestPictureInPicture')
    }
  })

  it('hands the asset to the inspector', () => {
    const onAssetClick = vi.fn()
    renderMd('weft://asset/ast_v1', { assetMetaMap: VIDEO_META, onAssetClick })
    fireEvent.click(screen.getByTestId('weft-video-inspect-ast_v1'))
    expect(onAssetClick).toHaveBeenCalledWith('ast_v1')
  })

  it('shows a calm message when the file cannot be played', () => {
    renderMd('weft://asset/ast_v1', { assetMetaMap: VIDEO_META })
    fireEvent.error(screen.getByTestId('weft-video-player-ast_v1'))
    expect(screen.getByTestId('weft-video-error-ast_v1')).toHaveTextContent('This video can’t be played here.')
    expect(screen.queryByTestId('weft-video-player-ast_v1')).toBeNull()
    expect(screen.queryByTestId('weft-video-speed-ast_v1')).toBeNull()
  })

  it('pauses the music player when a video starts, never two soundtracks at once', () => {
    renderMd('weft://asset/ast_v1', { assetMetaMap: VIDEO_META })
    act(() => useAudioPlayerStore.setState({ playing: true }))
    fireEvent.play(screen.getByTestId('weft-video-player-ast_v1'))
    expect(useAudioPlayerStore.getState().playing).toBe(false)
  })

  it('decides from the vault when the kind is unknown: video → player, audio → strip, image → card, web clip → bookmark', async () => {
    const asset = (id: string, kind: string, extra: object = {}) => ({
      id,
      title: `T ${id}`,
      tags: [],
      blob: { sha256: 'x', size: 1, mime: `${kind}/x`, media_kind: kind, created_at: '' },
      ...extra,
    })
    const assets: Record<string, object> = {
      ast_rv: asset('ast_rv', 'video'),
      ast_ra: asset('ast_ra', 'audio'),
      ast_ri: asset('ast_ri', 'image'),
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      const hit = Object.keys(assets).find((id) => url.startsWith(`/api/v1/vault/assets/${id}`))
      const body = hit ? assets[hit] : url.startsWith('/api/v1/audio/library') ? { tracks: [], albums: [], artists: [], playlists: [], synced_devices: [], hires_count: 0 } : { items: [] }
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    renderMd('weft://asset/ast_rv\n\nweft://asset/ast_ra\n\nweft://asset/ast_ri\n\nweft://asset/ast_clip', {
      assetMetaMap: { ast_clip: { source_type: 'web', source_url: 'https://example.test/a', title: 'Clip' } },
    })
    // until the lookup lands every unknown asset is a plain preview card
    expect(screen.getByTestId('weft-asset-card-ast_rv')).toBeInTheDocument()
    expect(await screen.findByTestId('weft-video-embed-ast_rv')).toBeInTheDocument()
    expect(await screen.findByTestId('weft-audio-embed-ast_ra')).toBeInTheDocument()
    expect(screen.getByTestId('weft-asset-card-ast_ri')).toBeInTheDocument()
    expect(screen.getByTestId('weft-bookmark-ast_clip')).toBeInTheDocument()
    expect(screen.queryByTestId('weft-video-embed-ast_ra')).toBeNull()
    expect(screen.queryByTestId('weft-video-embed-ast_ri')).toBeNull()
  })

  it('a click on the player never starts editing the Live block underneath', async () => {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <LiveMarkdownEditor value={'Intro\n\n@[Demo reel](weft://asset/ast_v1)'} onChange={() => undefined} assetMetaMap={VIDEO_META} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('weft-video-player-ast_v1'))
    expect(screen.queryByTestId('live-md-active-1')).toBeNull()
    pick('weft-video-speed-ast_v1', 'speed-2')
    expect(screen.queryByTestId('live-md-active-1')).toBeNull()
    fireEvent.click(screen.getByTestId('live-card-edit-1')) // the pencil is what opens it
    expect(screen.getByTestId('live-md-active-1')).toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------------------------
// Offline + CSP contract
// ---------------------------------------------------------------------------------------------
describe('offline contract · nothing here may need a relaxed CSP or a CDN', () => {
  const SRC = 'src'
  const walk = (dir: string): string[] =>
    (readdirSync(dir, { withFileTypes: true }) as Array<{ name: string; isDirectory: () => boolean }>).flatMap((e) =>
      e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`],
    )
  const sources = walk(SRC).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))

  it('keeps DefaultCSP strict: script-src \'self\' only, no unsafe-*, no remote hosts, fonts same-origin', () => {
    const go = readFileSync('../internal/webui/webui.go', 'utf8') as string
    const csp = /const DefaultCSP = "([^"]+)"/.exec(go)?.[1] ?? ''
    expect(csp).not.toBe('')
    expect(csp).toMatch(/(?:^|; )script-src 'self'(?:;|$)/)
    expect(csp).toMatch(/(?:^|; )default-src 'self'(?:;|$)/)
    expect(csp).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline|script-src[^;]*\*/)
    expect(csp).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)/)
    // No `font-src`: faces fall back to default-src 'self', which is why the build must not inline them as data: URIs.
    expect(csp).not.toMatch(/font-src/)
    const vite = readFileSync('vite.config.ts', 'utf8') as string
    expect(vite).toMatch(/assetsInlineLimit:\s*\(file\)\s*=>\s*\(FONT_FILE_RE\.test\(file\)\s*\?\s*false/)
  })

  it('loads KaTeX lazily and locally: one static importer, a dynamic seam, no CDN anywhere', () => {
    const importers = sources.filter((f) => /from 'katex'|import 'katex/.test(readFileSync(f, 'utf8') as string))
    expect(importers).toEqual(['src/components/markdown/katexRuntime.ts'])
    expect(readFileSync('src/components/markdown/useKatex.ts', 'utf8')).toContain("import('./katexRuntime')")
    const cdn = sources.filter((f) => /cdn\.jsdelivr|unpkg\.com|cdnjs\.|fonts\.googleapis|fonts\.gstatic/i.test(readFileSync(f, 'utf8') as string))
    expect(cdn).toEqual([])
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
    expect(JSON.parse(readFileSync('package.json', 'utf8') as string).dependencies.katex).toMatch(/^\^?0\./)
  })
})

// ---------------------------------------------------------------------------------------------
// A document that was given to somebody outside (`handedOut`)
// ---------------------------------------------------------------------------------------------
describe('a page that was given to somebody outside', () => {
  const DOC = [
    '说到 @[封面](weft://asset/ast_pic) 、@[收尾](weft://task/tsk_1) 、[[另一份文档]] 和 #排版。',
    '@[封面](weft://asset/ast_pic)',
    '@[开场](weft://asset/ast_film)',
    '@[雨声](weft://asset/ast_rain)',
    '@[没人认得](weft://asset/ast_lost)',
    fence('svg', '<svg viewBox="0 0 9 9"><rect width="9" height="9"/></svg>'),
    fence('html-preview', '<title>小页面</title><p>看</p>'),
  ].join('\n\n')
  const META: Record<string, AssetPreviewMeta> = {
    ast_pic: { title: '封面', media_kind: 'image', preview_url: '/api/v1/public/shares/t/assets/ast_pic/content?variant=preview1024' },
    ast_film: { title: '开场', media_kind: 'video' },
    ast_rain: { title: '雨声', media_kind: 'audio' },
  }

  it('asks the vault for nothing, leads nowhere, and does not offer what cannot be played', async () => {
    const fetching = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }))
    setStudioLocale('zh-CN')
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter><WeftMarkdown content={DOC} showToolbar={false} hideMeta uiMode="readonly" handedOut assetMetaMap={META} /></MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('weft-asset-card-ast_pic').querySelector('img')).toHaveAttribute('src', META.ast_pic.preview_url)
    expect(screen.getByTestId('weft-asset-card-ast_film')).toHaveTextContent('开场')
    expect(screen.getByTestId('weft-asset-card-ast_film')).toHaveTextContent('这里不能播放')
    expect(screen.getByTestId('weft-asset-card-ast_rain')).toHaveTextContent('这里不能播放')
    expect(screen.getByTestId('weft-asset-card-ast_lost')).toHaveTextContent('没人认得')
    expect(document.querySelector('video, audio')).toBeNull()
    for (const id of ['weft-task-chip-tsk_1', 'weft-tag-chip-排版', 'weft-wikilink-另一份文档', 'weft-asset-card-ast_pic']) expect(screen.getByTestId(id).tagName, id).not.toBe('BUTTON')
    expect(screen.queryByTestId('weft-svg-save')).toBeNull() // whoever reads it has no library to put it in
    expect(screen.getByTestId('weft-html-preview')).toHaveTextContent('小页面')
    expect(screen.queryByTestId('weft-html-note')).toBeNull() // nor anything to do about how this window runs small pages
    await act(async () => { await Promise.resolve() })
    expect(fetching).not.toHaveBeenCalled()
  })

  it('still leads to a thing from a text that is only read inside the Studio', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 404 }))
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter><WeftMarkdown content={DOC} showToolbar={false} hideMeta uiMode="readonly" assetMetaMap={META} /></MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('weft-task-chip-tsk_1').tagName).toBe('BUTTON')
    expect(screen.getByTestId('weft-video-player-ast_film')).toBeInTheDocument()
    expect(screen.getByTestId('weft-audio-embed-ast_rain')).toBeInTheDocument()
  })
})
