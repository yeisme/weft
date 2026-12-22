import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as translateApi from '../../api/endpoints/translate'
import type { AssetDTO } from '../../api/types.gen'
import type { BilingualViewMode } from '../../components/translation/BilingualBar'
import { BILINGUAL_SPLIT_MIN_WIDTH, LightboxDocumentPane } from './LightboxDocumentPane'

vi.mock('../../api/endpoints/translate', async () => {
  const actual = await vi.importActual<typeof translateApi>('../../api/endpoints/translate')
  return { ...actual, listTranslations: vi.fn() }
})
// The markdown renderer and the bilingual switcher are not what is under test here.
vi.mock('../../components/markdown/WeftMarkdown', () => ({
  WeftMarkdown: ({ content }: { content: string }) => <div data-testid="weft-markdown">{content}</div>,
}))
vi.mock('../../components/translation/BilingualBar', () => ({
  BilingualBar: () => <div data-testid="bilingual-bar" />,
}))

const asset = {
  id: 'ast_doc',
  title: 'Pricing notes',
  summary: 'Short summary',
  note: 'Body of the note.',
} as AssetDTO

/**
 * jsdom has no layout, so the grid is told how wide it is. The pane sits beside the right drawer,
 * so what matters is the grid's own width, never the window's.
 */
function mockGridWidth(width: number) {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const w = this.getAttribute('data-testid') === 'lightbox-document-grid' ? width : 0
    return { width: w, height: 0, top: 0, left: 0, right: w, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
}

async function renderPane(view: BilingualViewMode, width: number) {
  const spy = mockGridWidth(width)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <LightboxDocumentPane asset={asset} readOnly={false} bilingualView={view} onViewChange={() => {}} />
    </QueryClientProvider>,
  )
  // Wait for the translation query so the translated pane has content.
  await screen.findByText(/译文正文/)
  return { grid: screen.getByTestId('lightbox-document-grid'), spy }
}

describe('LightboxDocumentPane bilingual split', () => {
  beforeEach(() => {
    // The pane shows the translation for the locale opposite to the UI language; supply both so the
    // test does not depend on the default locale.
    vi.mocked(translateApi.listTranslations).mockResolvedValue({
      items: (['zh-CN', 'en'] as const).map((locale) => ({
        locale,
        title: '',
        summary: '',
        markdown_doc: '译文正文',
        note: '',
        stale: false,
      })),
    } as unknown as Awaited<ReturnType<typeof translateApi.listTranslations>>)
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('puts source and translation side by side once the grid is 768px wide', async () => {
    const { grid, spy } = await renderPane('bilingual', 900)
    expect(grid.className).toContain('grid-cols-2')
    expect(grid.className).not.toContain('grid-cols-1')
    expect(screen.getAllByTestId('weft-markdown')).toHaveLength(2)
    spy.mockRestore()
  })

  it('stacks the panes below the threshold, switching exactly at 768px', async () => {
    expect(BILINGUAL_SPLIT_MIN_WIDTH).toBe(768)
    const narrow = await renderPane('bilingual', BILINGUAL_SPLIT_MIN_WIDTH - 1)
    expect(narrow.grid.className).toContain('grid-cols-1')
    expect(narrow.grid.className).not.toContain('grid-cols-2')
    expect(screen.getAllByTestId('weft-markdown')).toHaveLength(2) // still both panes, just stacked
    narrow.spy.mockRestore()
    cleanup()

    const exact = await renderPane('bilingual', BILINGUAL_SPLIT_MIN_WIDTH)
    expect(exact.grid.className).toContain('grid-cols-2')
    exact.spy.mockRestore()
  })

  it('never splits a single-language view, however wide the grid is', async () => {
    const { grid, spy } = await renderPane('zh-CN', 1200)
    expect(grid.className).toContain('grid-cols-1')
    expect(screen.getAllByTestId('weft-markdown')).toHaveLength(1)
    spy.mockRestore()
  })
})
