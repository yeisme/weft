import { useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatTranslation, useI18nStore } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { AssetRefChip } from './AssetRefChip'
import { LiveMarkdownEditor } from './LiveMarkdownEditor'
import { MarkdownBacklinksBar } from './MarkdownBacklinksBar'
import { MarkdownOutlineRail } from './MarkdownOutlineRail'
import { WeftMarkdown } from './WeftMarkdown'
import { splitMarkdownIntoSourceBlocks } from './liveMarkdownBlocks'
import { tokenizeMarkdownSource } from './markdownSyntaxHighlight'
import { parseInlineWeftTokens } from './markdownTokens'
import { scanInlineFormats } from './richBlockModel'
import { buildSlashItems } from './slashCatalog'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="m24-location-probe">{`${loc.pathname}${loc.search}`}</div>
}

function LiveDocHarness({ initial }: { initial: string }) {
  const [doc, setDoc] = useState(initial)
  return (
    <QueryClientProvider client={createStudioQueryClient()}>
      <MemoryRouter>
        <LiveMarkdownEditor value={doc} onChange={setDoc} />
        <pre data-testid="m24-live-doc">{doc}</pre>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('M24 Markdown Pro Upgrades', () => {
  beforeEach(() => {
    useI18nStore.setState({ locale: 'zh-CN' })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('1. parses and renders project, tag, canvas, digest weft:// refs and AssetRefChip router fallback', () => {
    const md = [
      'Refs:',
      '@[Alpha Project](weft://project/prj_1)',
      '@[Design Tag](weft://tag/design)',
      '@[Mood Board](weft://canvas/can_1)',
      '@[Weekly Digest](weft://digest/dig_1)',
      'and bare weft://project/prj_2',
    ].join(' ')

    const tokens = parseInlineWeftTokens(md)
    const entityTokens = tokens.filter((t) => t.kind === 'entity')
    expect(entityTokens).toHaveLength(5)
    expect(entityTokens.map((t) => [t.entityKind, t.entityId])).toEqual([
      ['project', 'prj_1'],
      ['tag', 'design'],
      ['canvas', 'can_1'],
      ['digest', 'dig_1'],
      ['project', 'prj_2'],
    ])

    // Ensure richBlockModel scanner prioritizes readable weft:// refs over generic markdown links
    const scanned = scanInlineFormats('@[Alpha Project](weft://project/prj_1) [ext](https://weft.dev)')
    expect(scanned.map((s) => s.raw)).toEqual([
      '@[Alpha Project](weft://project/prj_1)',
      '[ext](https://weft.dev)',
    ])

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/']}>
          <WeftMarkdown content={md} showToolbar={false} />
          <AssetRefChip assetId="ast_fallback_1" title="Hero Shot" />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('weft-project-chip-prj_1'))
    expect(screen.getByTestId('m24-location-probe')).toHaveTextContent('/build?project=prj_1')

    fireEvent.click(screen.getByTestId('weft-canvas-chip-can_1'))
    expect(screen.getByTestId('m24-location-probe')).toHaveTextContent('/tasks?board=can_1')

    fireEvent.click(screen.getByTestId('weft-digest-chip-dig_1'))
    expect(screen.getByTestId('m24-location-probe')).toHaveTextContent('/topics?digest=dig_1')

    fireEvent.click(screen.getByTestId('weft-tag-chip-design'))
    expect(screen.getByTestId('m24-location-probe')).toHaveTextContent('/library?q=tag%3Adesign')

    fireEvent.click(screen.getByTestId('weft-asset-chip-ast_fallback_1'))
    expect(screen.getByTestId('m24-location-probe')).toHaveTextContent('/library?asset=ast_fallback_1')
  })

  it('2. aligns [TOC] jump IDs across h1–h4 & duplicate headings in Live/Preview/Split/Share and flashes target', () => {
    vi.useFakeTimers()
    const doc = [
      '[TOC]',
      '',
      '# 概览',
      '',
      '## 细节',
      '',
      '#### 四级要点',
      '',
      '## 细节',
    ].join('\n')

    const { container, unmount } = render(<LiveDocHarness initial={doc} />)

    const h1 = container.querySelector('h1')!
    const h2s = Array.from(container.querySelectorAll('h2'))
    const h4 = container.querySelector('h4')!

    expect(h1.id).toBe('sec-概览-0')
    expect(h2s[0]!.id).toBe('sec-细节-1')
    expect(h4.id).toBe('sec-四级要点-2')
    expect(h2s[1]!.id).toBe('sec-细节-3')

    const scrollSpy = vi.fn()
    Object.defineProperty(h4, 'scrollIntoView', { configurable: true, value: scrollSpy })

    fireEvent.click(screen.getByTestId('md-toc-item-sec-四级要点-2'))
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect(h4.classList.contains('weft-heading-flash')).toBe(true)

    act(() => {
      vi.advanceTimersByTime(1250)
    })
    expect(h4.classList.contains('weft-heading-flash')).toBe(false)
    unmount()

    // Scoped lookup in Share mode ignores duplicate external IDs
    const { container: shareContainer } = render(
      <div>
        <div id="sec-四级要点-2" data-testid="external-collision" />
        <div data-testid="shared-document-page">
          <WeftMarkdown content={doc} defaultMode="split" />
        </div>
      </div>,
    )
    const shareH4 = shareContainer.querySelector('[data-testid="shared-document-page"] h4')!
    const extEl = screen.getByTestId('external-collision')
    const shareScrollSpy = vi.fn()
    const extScrollSpy = vi.fn()
    Object.defineProperty(shareH4, 'scrollIntoView', { configurable: true, value: shareScrollSpy })
    Object.defineProperty(extEl, 'scrollIntoView', { configurable: true, value: extScrollSpy })

    fireEvent.click(screen.getByTestId('md-toc-item-sec-四级要点-2'))
    expect(shareScrollSpy).toHaveBeenCalledTimes(1)
    expect(extScrollSpy).not.toHaveBeenCalled()
    expect(shareH4.classList.contains('weft-heading-flash')).toBe(true)
  })

  it('3a. MarkdownOutlineRail has w-6 trigger, 90ms/240ms hover timers, Pin lock, active auto-scroll & section drag', async () => {
    vi.useFakeTimers()

    function RailHarness() {
      const ref = useRef<HTMLDivElement>(null)
      const [open, setOpen] = useState(false)
      return (
        <div>
          <div ref={ref} data-testid="m24-rail-scroll">
            <h1 id="sec-alpha-0">Alpha</h1>
            <p>Alpha body line</p>
            <h2 id="sec-beta-1">Beta</h2>
            <p>Beta details</p>
          </div>
          <MarkdownOutlineRail scrollRef={ref} open={open} onOpenChange={setOpen} />
        </div>
      )
    }

    render(<RailHarness />)
    const rail = screen.getByTestId('md-outline-rail')
    const nav = screen.getByTestId('md-outline-nav')
    expect(rail.className.split(/\s+/)).toContain('w-6')
    // Panel stays mounted even while closed
    expect(nav).toHaveAttribute('data-open', 'false')

    // 90ms hover open timer
    fireEvent.mouseEnter(rail)
    act(() => {
      vi.advanceTimersByTime(60)
    })
    expect(nav).toHaveAttribute('data-open', 'false')
    act(() => {
      vi.advanceTimersByTime(40)
    })
    expect(nav).toHaveAttribute('data-open', 'true')

    // 240ms close grace timer
    fireEvent.mouseLeave(rail)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(nav).toHaveAttribute('data-open', 'true')
    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(nav).toHaveAttribute('data-open', 'false')

    // Pin lock keeps outline open on mouse leave and heading click
    fireEvent.mouseEnter(rail)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    fireEvent.click(screen.getByTestId('md-outline-pin'))
    expect(rail).toHaveAttribute('data-pinned', 'true')
    fireEvent.mouseLeave(rail)
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(nav).toHaveAttribute('data-open', 'true')

    // In JSDOM initial rects are all top=0 so active starts at last heading (1);
    // scrolling back toward top moves active to 0 and scrolls item-0 into view.
    vi.useRealTimers()
    const scrollContainer = screen.getByTestId('m24-rail-scroll')
    Object.defineProperty(scrollContainer, 'clientHeight', { configurable: true, value: 400 })
    const h1El = document.getElementById('sec-alpha-0')!
    const h2El = document.getElementById('sec-beta-1')!
    vi.spyOn(scrollContainer, 'getBoundingClientRect').mockReturnValue({ top: 0 } as DOMRect)
    vi.spyOn(h1El, 'getBoundingClientRect').mockReturnValue({ top: 20 } as DOMRect)
    vi.spyOn(h2El, 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect)

    const activeItem = screen.getByTestId('md-outline-item-0')
    const itemScrollSpy = vi.fn()
    Object.defineProperty(activeItem, 'scrollIntoView', { configurable: true, value: itemScrollSpy })
    fireEvent.scroll(scrollContainer)
    await waitFor(() => expect(itemScrollSpy).toHaveBeenCalledWith({ block: 'nearest' }))

    // Draggable outline row emits application/x-weft-entity payload with sectionMarkdown
    const row = activeItem.parentElement!
    expect(row).toHaveAttribute('draggable', 'true')
    const setData = vi.fn()
    fireEvent.dragStart(row, { dataTransfer: { setData, effectAllowed: '' } })
    const entityCall = setData.mock.calls.find((c) => c[0] === 'application/x-weft-entity')
    expect(entityCall).toBeDefined()
    const payload = JSON.parse(entityCall![1] as string)
    expect(payload).toMatchObject({ kind: 'section', id: 'sec-alpha-0', title: 'Alpha' })
    expect(payload.sectionMarkdown).toContain('# Alpha')
    expect(payload.sectionMarkdown).toContain('Alpha body line')
  })

  it('3b. MarkdownBacklinksBar rows are draggable with application/x-weft-entity JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          total: 2,
          items: [
            {
              source_kind: 'project',
              source_id: 'prj_99',
              title: '声景设计规范',
              relation: 'wikilink',
              route: '/build/prj_99',
            },
            {
              source_kind: 'topic',
              source_id: 'top_12',
              title: '环境声学',
              relation: 'mention',
              route: '/topics?topic=top_12',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <MarkdownBacklinksBar projectId="prj_1" />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('md-backlinks-toggle'))
    const projRow = await screen.findByTestId('md-backlink-project-prj_99')
    expect(projRow).toHaveAttribute('draggable', 'true')

    const setData = vi.fn()
    fireEvent.dragStart(projRow, { dataTransfer: { setData, effectAllowed: '' } })
    expect(setData).toHaveBeenCalledWith(
      'application/x-weft-entity',
      JSON.stringify({ kind: 'project', id: 'prj_99', title: '声景设计规范' }),
    )
  })

  it('4. splits TOC & footnotes cleanly, edits footnotes inline, previews on hover, highlights on click, and adds /footnote slash & syntax highlight', () => {
    vi.useFakeTimers()
    const raw = [
      '正文说明[^1]',
      '[TOC]',
      '[^1]: 初始脚注内容',
      '[^2]: 第二条脚注',
    ].join('\n')

    const split = splitMarkdownIntoSourceBlocks(raw)
    expect(split.map((b) => b.raw)).toEqual([
      '正文说明[^1]',
      '[TOC]',
      '[^1]: 初始脚注内容\n[^2]: 第二条脚注',
    ])

    // Syntax highlight for [^id] and [^id]: with exact byte parity
    const hlSample = '正文[^1]引用\n[^1]: 定义 **加粗**'
    const tokenLines = tokenizeMarkdownSource(hlSample)
    expect(tokenLines.map((l) => l.map((s) => s.text).join('')).join('\n')).toBe(hlSample)
    expect(tokenLines[0]!.some((s) => s.text === '[^1]' && s.kind === 'ref')).toBe(true)
    expect(tokenLines[1]![0]).toEqual({ text: '[^1]:', kind: 'ref' })

    // /footnote slash command
    const tZh = (key: Parameters<typeof formatTranslation>[1], params?: Record<string, string | number>) =>
      formatTranslation('zh-CN', key, params)
    const fnSlash = buildSlashItems(tZh, 'footnote')
    expect(fnSlash.map((i) => i.id)).toContain('footnote')
    expect(fnSlash.find((i) => i.id === 'footnote')!.run((k) => k).snippet).toBe('[^1]\n\n[^1]: ')

    // LiveMarkdownEditor inline footnote editing, hover preview, and click highlight
    render(<LiveDocHarness initial={'正文引用[^1]\n\n[^1]: 初始脚注说明'} />)

    // Hover preview tooltip on [^1]
    const refBtn = screen.getByTestId('md-footnote-ref-1')
    expect(screen.queryByTestId('md-footnote-preview-1')).toBeNull()
    fireEvent.mouseEnter(refBtn.parentElement!)
    expect(screen.getByTestId('md-footnote-preview-1')).toHaveTextContent('初始脚注说明')
    fireEvent.mouseLeave(refBtn.parentElement!)

    // Click [^1] scrolls and flashes #fn-1
    const fnRow = document.getElementById('fn-1')!
    const fnScrollSpy = vi.fn()
    Object.defineProperty(fnRow, 'scrollIntoView', { configurable: true, value: fnScrollSpy })
    fireEvent.click(refBtn)
    expect(fnScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    expect(fnRow.classList.contains('weft-heading-flash')).toBe(true)
    act(() => {
      vi.advanceTimersByTime(1250)
    })
    expect(fnRow.classList.contains('weft-heading-flash')).toBe(false)

    // Inline edit id & body
    fireEvent.click(screen.getByTestId('md-footnote-edit-1'))
    fireEvent.change(screen.getByTestId('md-footnote-edit-id-1'), { target: { value: 'note1' } })
    fireEvent.change(screen.getByTestId('md-footnote-edit-text-1'), { target: { value: '修订后的脚注' } })
    fireEvent.click(screen.getByTestId('md-footnote-save-1'))
    expect(screen.getByTestId('m24-live-doc')).toHaveTextContent('[^note1]: 修订后的脚注')

    // Add footnote
    fireEvent.click(screen.getByTestId('md-footnote-add'))
    fireEvent.change(screen.getByTestId('md-footnote-add-text'), { target: { value: '新增补充说明' } })
    fireEvent.click(screen.getByTestId('md-footnote-add-save'))
    expect(screen.getByTestId('m24-live-doc')).toHaveTextContent('[^2]: 新增补充说明')

    // Delete footnote
    fireEvent.click(screen.getByTestId('md-footnote-delete-note1'))
    expect(screen.getByTestId('m24-live-doc').textContent).not.toContain('[^note1]:')
    expect(screen.getByTestId('m24-live-doc')).toHaveTextContent('[^2]: 新增补充说明')
  })

  it('5. parses prototype refs, navigates on click, and opens HoverDwellPreview on EntityRefChip hover dwell', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'proto_1',
          title: 'Launchpad Prototype',
          summary: 'Interactive onboarding flow',
          device_type: 'desktop',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/build']}>
          <WeftMarkdown content="Review @[Launchpad Prototype](weft://prototype/proto_1) now." showToolbar={false} />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const chip = screen.getByTestId('weft-prototype-chip-proto_1')
    expect(chip).toBeInTheDocument()

    // Hover dwell shows dwell ring, then opens glass preview dialog after 420ms.
    fireEvent.mouseEnter(chip.parentElement!)
    expect(screen.getByTestId('weft-prototype-dwell-proto_1')).toHaveAttribute('data-dwelling', 'true')
    act(() => {
      vi.advanceTimersByTime(450)
    })
    expect(screen.getByTestId('weft-prototype-preview-proto_1')).toBeInTheDocument()

    // Clicking the chip navigates cleanly to `/prototypes/proto_1`.
    fireEvent.click(chip)
    expect(screen.getByTestId('m24-location-probe')).toHaveTextContent('/prototypes/proto_1')
  })
})
