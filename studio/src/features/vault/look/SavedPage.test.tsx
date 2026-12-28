import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResearchRun } from '../../../api/endpoints/researchRuns'
import { host } from '../../../host'
import { setStudioLocale } from '../../../i18n'
import { asset, blob, daemon, json, renderAt, type Call } from '../../../test/library'
import { AssetInspector } from '../AssetInspector'
import { AssetLightbox } from '../AssetLightbox'
import { pageWords, shortAddress } from './pageWords'

const URL_ = 'https://www.skills.test/skills?utm_source=mail'
const page = asset('ast_page', {
  title: 'Skill catalog | Skills', source_url: URL_, source_type: 'web', original_name: 'clip.md',
  blob: blob({ mime: 'text/markdown', media_kind: 'document', format: 'md', has_text: true, size: 80, width: undefined, height: undefined }),
})
const TEXT = `# Skill catalog | Skills\n\nSource: ${URL_}\n\nBrowse every skill.`
const run: ResearchRun = {
  id: 'r', origin: 'library', title: 'Skills', status: 'done', phase: 'finished', note: '', read: true, sources: [], suggestions: [], session_id: 's1',
  links: [{ url: URL_, title: '', host: 'skills.test', status: 'ready', asset_id: 'ast_page' }], steps: [], counts: { read: 1, failed: 0, searches: 0 },
  limits: { max_pages: 12, max_searches: 6, max_minutes: 10 }, created_at: '', updated_at: '',
  report: { headline: '画风库最值得翻', points: [{ text: '有 200 种画风', sources: [], inferred: false }], related: [], gaps: [], next: [], markdown: '', by: 'agent' },
}

function look(runs: ResearchRun[], one = page) {
  const server = daemon({
    assets: [one],
    answer: ({ url }: Call) => {
      if (url.startsWith('/api/v1/research/runs')) return json({ items: runs, active: 0 })
      return url.includes('/ast_page/content') ? new Response(TEXT) : undefined
    },
  })
  renderAt(`/library?asset=${one.id}`, <AssetLightbox asset={one} siblings={[one]} hasPrev={false} hasNext={false} readOnly={false} onClose={() => {}} onPrev={() => {}} onNext={() => {}} onUpdated={() => {}} onDeleted={() => {}} onFindSimilarColor={() => {}} />)
  return server
}
const stage = async () => within(await screen.findByTestId('saved-page'))

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('a saved page in Quick Look', () => {
  it('says what it is and where, and opens the page', async () => {
    look([])
    const visit = vi.spyOn(host, 'openExternal').mockResolvedValue(undefined)
    const view = await stage()
    expect(view.getByRole('heading', { level: 1 })).toHaveTextContent(/^Skill catalog$/)
    expect(view.getByText('skills.test/skills')).toBeInTheDocument()
    expect(screen.getByTestId('lightbox-bar')).toHaveTextContent('网页')
    fireEvent.click(view.getByRole('button', { name: '打开网页' }))
    expect(visit).toHaveBeenCalledWith(URL_)
  })

  it('shows its words without the lines that stand above them already', async () => {
    look([])
    const view = await stage()
    expect(await view.findByText('Browse every skill.')).toBeInTheDocument()
    expect(view.queryByText(/Source:/)).toBeNull()
    expect(view.getAllByRole('heading')).toHaveLength(1)
  })

  it('opens at the report when there is one, with the words of the page one press away', async () => {
    look([run])
    const view = await stage()
    expect(await view.findByText('画风库最值得翻')).toBeInTheDocument()
    expect(view.queryByText('Browse every skill.')).toBeNull()
    fireEvent.click(view.getByRole('button', { name: '网页文字' }))
    expect(await view.findByText('Browse every skill.')).toBeInTheDocument()
    expect(view.queryByText('画风库最值得翻')).toBeNull()
  })

  it('only shows the words of what lies in the trash', async () => {
    const server = look([run], { ...page, content_url: '/api/v1/vault/assets/ast_page/content?variant=original&trashed=1' })
    const view = await stage()
    expect(await view.findByText('Browse every skill.')).toBeInTheDocument()
    expect(view.queryByRole('button', { name: '调研' })).toBeNull()
    expect(server.calls.some((call) => call.url.includes('/content') && !call.url.includes('trashed=1'))).toBe(false)
  })
})

describe('the details beside it', () => {
  it('do not repeat the picture and the report, which stand in the middle', async () => {
    daemon({ assets: [page], answer: ({ url }: Call) => (url.startsWith('/api/v1/research/runs') ? json({ items: [run], active: 0 }) : undefined) })
    const { unmount } = renderAt('/library', <AssetInspector assetId={page.id} initialAsset={page} />)
    expect(await screen.findByText('画风库最值得翻')).toBeInTheDocument()
    expect(document.querySelector('.insp-stand')).not.toBeNull()
    unmount()
    renderAt('/library', <AssetInspector assetId={page.id} initialAsset={page} beside />)
    expect(await screen.findByTestId('asset-inspector-details')).toBeInTheDocument()
    expect(document.querySelector('.insp-stand')).toBeNull()
    expect(screen.queryByTestId('link-research')).toBeNull()
  })

  it('name the site, which opens the page, and not the file Weft keeps it in', async () => {
    daemon({ assets: [page] })
    const visit = vi.spyOn(host, 'openExternal').mockResolvedValue(undefined)
    renderAt('/library', <AssetInspector assetId={page.id} initialAsset={page} beside />)
    const panel = within(await screen.findByTestId('asset-inspector-details'))
    fireEvent.click(panel.getByRole('button', { name: 'skills.test' }))
    await waitFor(() => expect(visit).toHaveBeenCalledWith(URL_))
    expect(panel.queryByText('clip.md')).toBeNull()
    expect(panel.queryByText(/^MD/)).toBeNull()
  })
})

describe('the words of a page', () => {
  it.each([
    ['name and address on top', '# A page\n\nSource: https://a.test/x\n\nWords.', 'Words.'],
    ['another name than the card has by now', '# Old name\n\n来源：https://a.test/x\nWords.', 'Words.'],
    ['only its name', '# A page\n\nWords.', 'Words.'],
    ['a heading of its own', '# Chapter one\n\nWords.', '# Chapter one\n\nWords.'],
    ['nothing but the address', '# A page\n\nSource: https://a.test/x', ''],
  ])('%s', (_name, text, words) => expect(pageWords(text, 'A page')).toBe(words))

  it('says an address without what only machines need', () => {
    expect(shortAddress('https://www.a.test/b%20c/?utm_source=x#top')).toBe('a.test/b c')
    expect(shortAddress('not an address')).toBe('not an address')
  })
})
