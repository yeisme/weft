import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale, useI18nStore } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { queryKeys } from '../../state/queryClient'
import { SharedDocumentPage } from './SharedDocumentPage'

const share = {
  id: 'shr_1', project_id: 'prj_1', token: 'tok', share_url: '', locale: 'auto', show_toc: true, allow_download: true,
  has_passcode: false, view_count: 0, created_at: '2026-12-14T00:00:00Z', updated_at: '2026-12-14T00:00:00Z',
}
const view = (over: Record<string, unknown> = {}) => ({
  share, project_id: 'prj_1', slug: 'demo', title: '秋季复盘', summary: '三个月的数字', stage: 'realized', tags: ['打样'], assets: [],
  markdown_doc: '# 秋季复盘\n\n开头。\n\n## 数字\n\n一。\n\n## 安排\n\n二。',
  ...over,
})
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const answerWith = (...replies: (() => Promise<Response> | Response)[]) => {
  let at = 0
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => replies[Math.min(at++, replies.length - 1)]())
}
const open = () => render(
  <MemoryRouter initialEntries={['/s/tok']}>
    <Routes><Route path="/s/:token" element={<SharedDocumentPage />} /></Routes>
  </MemoryRouter>,
)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  setStudioLocale('zh-CN')
  useUIStore.setState({ theme: 'light' })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a shared document', () => {
  it('stands under its title once, with when it was shared and how long it takes', async () => {
    answerWith(() => reply(200, view()))
    open()
    await screen.findByTestId('shared-document-page')
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['秋季复盘'])
    expect(screen.getByText(/12月14日分享/)).toBeInTheDocument()
    expect(screen.getByText('约 1 分钟读完')).toBeInTheDocument()
    expect(screen.getByText('#打样')).toBeInTheDocument()
    expect(screen.getByTestId('share-download-md')).toHaveAttribute('href', '/api/v1/public/shares/tok/download.md')
    expect(document.title).toBe('秋季复盘 · Weft')
  })

  it('lists its headings beside the text and goes to the one pressed', async () => {
    const go = vi.fn()
    const before = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = go
    try {
      answerWith(() => reply(200, view()))
      open()
      const list = await screen.findByRole('navigation', { name: '目录' })
      expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['数字', '安排'])
      fireEvent.click(within(list).getByRole('button', { name: '安排' }))
      expect(go).toHaveBeenCalledTimes(1)
      expect(go.mock.contexts[0]).toBe(screen.getByRole('heading', { level: 2, name: /安排/ }))
    } finally {
      Element.prototype.scrollIntoView = before
    }
  })

  it('has no list where its author switched it off', async () => {
    answerWith(() => reply(200, view({ share: { ...share, show_toc: false } })))
    open()
    await screen.findByTestId('shared-document-page')
    expect(screen.queryByRole('navigation', { name: '目录' })).toBeNull()
    expect(screen.queryByTestId('share-contents')).toBeNull()
  })

  it('gives a guest the pictures and words, and leads nowhere else', async () => {
    const fetched = answerWith(() => reply(200, view({
      markdown_doc: '见 @[网格系统](weft://topic/t1) 和 #排版\n\n@[网格](weft://asset/ast_1)\n\n@[晨雾](weft://asset/ast_2)',
      assets: [
        { asset_id: 'ast_1', title: '网格', media_kind: 'image', content_url: '/c/1', preview_url: '/c/1?variant=preview1024', thumb_url: '/c/1?variant=thumb256' },
        { asset_id: 'ast_2', title: '晨雾', media_kind: 'audio', content_url: '' },
      ],
    })))
    open()
    const page = await screen.findByTestId('shared-document-page')
    expect(screen.getByTestId('weft-topic-chip-t1').tagName).toBe('SPAN')
    expect(screen.getByTestId('weft-tag-chip-排版').tagName).toBe('SPAN')
    expect(screen.getByTestId('weft-asset-card-ast_1').querySelector('img')).toHaveAttribute('src', '/c/1?variant=preview1024')
    expect(screen.getByTestId('weft-asset-card-ast_2')).toHaveTextContent('这里不能播放')
    expect(page.querySelector('audio')).toBeNull()
    // Nothing is asked of the vault behind the page.
    expect(fetched.mock.calls.map(([url]) => String(url))).toEqual(['/api/v1/public/shares/tok'])
  })

  it('does not borrow the private preview or tags cached in the signed-in Studio', async () => {
    const client = new QueryClient()
    client.setQueryData(queryKeys.vaultAsset('ast_cached'), {
      id: 'ast_cached', title: 'Internal', tags: [{ ns: 'tag', value: 'only-at-home' }],
      blob: { media_kind: 'image' }, thumb_url: '/api/v1/vault/assets/ast_cached/content',
    })
    answerWith(() => reply(200, view({
      markdown_doc: '@[示例](weft://asset/ast_cached)',
      assets: [{ asset_id: 'ast_cached', title: '示例', media_kind: 'image', content_url: '/public-image' }],
    })))
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/s/tok']}>
      <Routes><Route path="/s/:token" element={<SharedDocumentPage />} /></Routes>
    </MemoryRouter></QueryClientProvider>)
    const page = await screen.findByTestId('shared-document-page')
    expect(page).toHaveTextContent('示例')
    expect(page).not.toHaveTextContent('only-at-home')
    expect(page.innerHTML).not.toContain('/api/v1/vault/')
  })

  it('asks for the passcode, says when it is wrong, and sends the right one along with what it opens', async () => {
    const picture = '/api/v1/public/shares/tok/assets/ast_1/content?variant=preview1024'
    const file = '/api/v1/public/shares/tok/download.md'
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const blob = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:private-test')
    const release = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const code = (init?.headers as Record<string, string> | undefined)?.['X-Weft-Share-Passcode']
      if (code !== '2468') return reply(401, view({ markdown_doc: '', summary: '', passcode_required: true }))
      if (url === picture) return new Response('image', { headers: { 'Content-Type': 'image/png' } })
      if (url === file) return new Response('words', { headers: { 'Content-Type': 'text/markdown' } })
      return reply(200, view({
        cover_url: picture, markdown_doc: '前言 ![图片](weft://asset/ast_1) 和 ![缺图](weft://asset/ast_2)',
        assets: [
          { asset_id: 'ast_1', title: '图片', media_kind: 'image', content_url: picture },
          { asset_id: 'ast_2', title: '缺图', media_kind: 'image', content_url: 'https://unrelated.example/asset' },
        ],
      }))
    })
    open()
    const field = await screen.findByTestId('share-unlock-input')
    expect(screen.getByRole('heading', { name: '秋季复盘' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.change(field, { target: { value: '9999' } })
    fireEvent.click(screen.getByTestId('share-unlock-submit'))
    expect(await screen.findByRole('alert')).toHaveTextContent('口令不对')
    expect(sessionStorage.getItem('weft-share-code:tok')).toBeNull()

    fireEvent.change(field, { target: { value: '2468' } })
    fireEvent.click(screen.getByTestId('share-unlock-submit'))
    const page = await screen.findByTestId('shared-document-page')
    expect(sessionStorage.getItem('weft-share-code:tok')).toBe('2468')
    await waitFor(() => expect(page.querySelector('.weft-reading-cover')).toHaveAttribute('src', 'blob:private-test'))
    expect(page.innerHTML).not.toContain('2468')
    expect(page.innerHTML).not.toContain('/api/v1/vault/')
    expect(fetched.mock.calls.filter(([url]) => url === picture)).toHaveLength(1)
    fireEvent.click(screen.getByTestId('share-download-md'))
    await waitFor(() => expect(clicked).toHaveBeenCalledOnce())
    expect(blob).toHaveBeenCalledTimes(2)
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/public/shares/tok', '/api/v1/public/shares/tok', '/api/v1/public/shares/tok', picture, file,
    ])
    cleanup()
    expect(release).toHaveBeenCalledWith('blob:private-test')
  })

  it('delivers a Unicode passcode as UTF-8 header bytes and only keeps it after acceptance', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const header = new Headers(init?.headers).get('X-Weft-Share-Passcode') || ''
      const decoded = new TextDecoder().decode(Uint8Array.from(header, ch => ch.charCodeAt(0)))
      return decoded === '书架上的花' ? reply(200, view()) : reply(401, view({ passcode_required: true }))
    })
    open()
    fireEvent.change(await screen.findByTestId('share-unlock-input'), { target: { value: '书架上的花' } })
    fireEvent.click(screen.getByTestId('share-unlock-submit'))
    expect(sessionStorage.getItem('weft-share-code:tok')).toBeNull()
    await screen.findByTestId('shared-document-page')
    expect(sessionStorage.getItem('weft-share-code:tok')).toBe('书架上的花')
    expect(fetched.mock.calls[1][1]?.redirect).toBe('error')
  })

  it.each([
    [410, '这个链接已经失效'],
    [404, '找不到这篇文档'],
    [429, '试得太多了'],
  ])('says in plain words why there is nothing to read (%i)', async (status, words) => {
    answerWith(() => reply(status, { code: 'X', message: 'server words' }))
    open()
    expect(await screen.findByRole('heading', { name: words })).toBeInTheDocument()
    expect(screen.queryByText('server words')).toBeNull()
    // A link that is gone stays gone; only what may pass can be tried again.
    expect(screen.queryByRole('button', { name: '再试一次' }) !== null).toBe(status === 429)
  })

  it('can be tried again when nothing answered', async () => {
    answerWith(() => Promise.reject(new TypeError('offline')), () => reply(200, view()))
    open()
    expect(await screen.findByRole('heading', { name: '暂时打不开' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '再试一次' }))
    expect(await screen.findByTestId('shared-document-page')).toBeInTheDocument()
  })

  it('speaks to a newcomer as their browser does and reads in the dark on a dark computer, without keeping either', async () => {
    localStorage.clear()
    useI18nStore.setState({ locale: 'zh-CN' })
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('dark'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    answerWith(() => reply(200, view()))
    const page = open()
    expect(await screen.findByText(/Shared Dec 14/)).toBeInTheDocument()
    expect(useI18nStore.getState().locale).toBe('en')
    expect(useUIStore.getState().theme).toBe('dark')
    expect(localStorage.getItem('weft-studio-locale')).toBeNull()
    expect(localStorage.getItem('weft-studio-theme')).toBeNull()
    page.unmount()
    expect(useI18nStore.getState().locale).toBe('zh-CN')
    expect(useUIStore.getState().theme).toBe('light')
  })

  it('keeps the language somebody chose in Weft, whatever the share asks for', async () => {
    answerWith(() => reply(200, view({ share: { ...share, locale: 'en' } })))
    open()
    expect(await screen.findByText(/12月14日分享/)).toBeInTheDocument()
    expect(useI18nStore.getState().locale).toBe('zh-CN')
  })

  it('offers the translations by their own names and shows the one the share asks for', async () => {
    answerWith(() => reply(200, view({
      share: { ...share, locale: 'en' },
      translations: [{ locale: 'en', title: 'Autumn review', summary: '', markdown_doc: '# Autumn review\n\nThree months.' }],
    })))
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Autumn review' })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('share-language'))
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['原文', 'English'])
    fireEvent.click(screen.getByRole('menuitemradio', { name: '原文' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('秋季复盘')
  })
})
