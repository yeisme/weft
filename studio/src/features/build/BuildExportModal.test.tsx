import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { printDocumentPage } from './printDocumentPage'
import { setStudioLocale } from '../../i18n'
import { BuildExportModal, buildOutlineSummaryText, stripYamlFrontmatter } from './BuildExportModal'

const doc = '---\ntags: [纸]\n---\n\n# 印前说明\n\n先**打样**。\n\n- [x] 纸\n- [ ] 墨\n\n## 颜色'
let saved: { name: string; blob: Blob }[] = []

beforeEach(() => {
  setStudioLocale('zh-CN')
  saved = []
  let last: Blob
  URL.createObjectURL = vi.fn((blob: Blob) => { last = blob; return 'blob:weft/1' })
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob: last }) })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function opened(answer: () => Promise<Response> = async () => new Response('<!doctype html><h1>印前说明</h1>', { status: 200, headers: { 'Content-Type': 'text/html' } })) {
  const order: string[] = []
  const request = vi.fn((path: string) => { order.push(path); return answer() })
  vi.stubGlobal('fetch', request)
  const onSave = vi.fn(async () => { order.push('saved') })
  render(<BuildExportModal open projectId="prj_1" title="印前说明" slug="prepress" markdown={doc} onSave={onSave} onOpenShare={vi.fn()} onClose={vi.fn()} />)
  return { order }
}

it('writes the draft down first, then saves the page the service makes of it', async () => {
  const { order } = opened()
  await userEvent.click(screen.getByTestId('build-export-download-html'))
  await waitFor(() => expect(saved.map((one) => one.name)).toEqual(['印前说明.html']))
  expect(order).toEqual(['saved', '/api/v1/projects/prj_1/page.html?locale=zh-CN'])
  expect(await saved[0].blob.text()).toContain('<h1>印前说明</h1>')
  expect(screen.getByText('已下载')).toBeInTheDocument()
})

it('keeps the initiating row focused and ignores keyboard repeats while the page is being prepared', async () => {
  let finish!: (page: Response) => void
  const pending = new Promise<Response>((resolve) => { finish = resolve })
  const { order } = opened(() => pending)
  const row = screen.getByTestId('build-export-download-html')
  row.focus()
  await userEvent.keyboard('{Enter}')
  expect(row).toHaveAttribute('aria-busy', 'true')
  expect(row).toHaveAttribute('aria-disabled', 'true')
  expect(row).not.toBeDisabled()
  expect(screen.getByTestId('build-export-open-share')).toBeDisabled()
  await userEvent.keyboard('{Enter}')
  finish(new Response('<p>印前说明</p>', { headers: { 'Content-Type': 'text/html' } }))
  await screen.findByText('已下载')
  expect(row).toHaveFocus()
  expect(row).not.toHaveAttribute('aria-disabled')
  expect(order).toEqual(['saved', '/api/v1/projects/prj_1/page.html?locale=zh-CN'])
  expect(saved).toHaveLength(1)
})

it('says how many private assets the page goes without, and where to change that', async () => {
  opened(async () => new Response('<h1>印前说明</h1>', { status: 200, headers: { 'Content-Type': 'text/html', 'X-Weft-Withheld': '2' } }))
  expect(screen.queryByTestId('build-export-withheld')).toBeNull()
  await userEvent.click(screen.getByTestId('build-export-download-html'))
  expect(await screen.findByTestId('build-export-withheld')).toHaveTextContent('2 件私密的素材没有放进去。要放进去，在素材的「授权范围」里改。')
})

it('says so when the page could not be made, and saves nothing', async () => {
  opened(async () => new Response('{"error":{"code":"X","message":"no"}}', { status: 500, headers: { 'Content-Type': 'application/json' } }))
  await userEvent.click(screen.getByTestId('build-export-download-html'))
  expect(await screen.findByRole('alert')).toHaveTextContent('网页没有做出来')
  expect(saved).toEqual([])
})

it('leaves the properties out of the Markdown on request, and asks only where there are some', async () => {
  opened()
  await userEvent.click(screen.getByTestId('build-export-download-md'))
  await userEvent.click(screen.getByTestId('build-export-include-fm'))
  await userEvent.click(screen.getByTestId('build-export-download-md'))
  await waitFor(() => expect(saved).toHaveLength(2))
  expect(await saved[0].blob.text()).toBe(doc)
  expect(await saved[1].blob.text()).toBe(stripYamlFrontmatter(doc))
})

it('copies the plain text where the browser takes nothing else', async () => {
  const copied = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  vi.stubGlobal('ClipboardItem', undefined)
  opened(async () => new Response('<p>先<b>打样</b>。</p><p>（没有放进来的素材）</p>', { headers: { 'Content-Type': 'text/html' } }))
  await userEvent.click(screen.getByTestId('build-export-copy-rich'))
  expect(await screen.findByText('复制了纯文本')).toBeInTheDocument()
  expect(copied).toHaveBeenCalledWith('先打样。\n（没有放进来的素材）')
})

it('copies the marks as well where it can', async () => {
  const items: Record<string, Blob | Promise<Blob>>[] = []
  vi.stubGlobal('ClipboardItem', class { constructor(item: Record<string, Blob | Promise<Blob>>) { items.push(item) } })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: vi.fn(async () => { await items[0]['text/html'] }) } })
  const { order } = opened(async () => new Response('<p>先<b>打样</b>。</p>', { status: 200, headers: { 'Content-Type': 'text/html' } }))
  screen.getByTestId('build-export-copy-rich').click()
  expect(await screen.findByText('复制好了')).toBeInTheDocument()
  expect(order[1]).toBe('/api/v1/projects/prj_1/page.html?locale=zh-CN&part=text')
  expect(await (await items[0]['text/html']).text()).toBe('<p>先<b>打样</b>。</p>')
  expect(await (await items[0]['text/plain']).text()).toBe('先打样。')
})

it('writes an outline in the language of the page', () => {
  expect(buildOutlineSummaryText('印前说明', doc, true)).toBe('印前说明\n====\n11 字 · 约 1 分钟 · 任务 1/2\n\n- 印前说明\n  - 颜色')
  expect(buildOutlineSummaryText('Demo', '# One\n\nTwo words')).toBe('Demo\n====\n3 words · 1 min\n\n- One')
  expect(buildOutlineSummaryText('One', '# One')).toContain('1 word · 1 min')
  expect(buildOutlineSummaryText('校样', '# 校样')).toContain('2 characters · 1 min')
})

it('keeps an unsaved draft off the clipboard and does not download the last saved copy', async () => {
  vi.stubGlobal('ClipboardItem', undefined)
  const copied = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  render(<BuildExportModal open projectId="prj_1" title="印前说明" slug="a" markdown={doc} onSave={async () => { throw new Error('offline') }} onClose={vi.fn()} />)
  await userEvent.click(screen.getByTestId('build-export-copy-rich'))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  await userEvent.click(screen.getByTestId('build-export-download-html'))
  expect(await screen.findByRole('alert')).toHaveTextContent('网页没有做出来')
  await userEvent.click(screen.getByTestId('build-export-print'))
  expect(await screen.findByRole('alert')).toHaveTextContent('打印')
  expect(document.querySelector('iframe')).toBeNull()
  expect(copied).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  expect(saved).toHaveLength(0)
})

it('prints the saved, filtered page in isolation, keeps the withheld notice and releases the frame', async () => {
  const html = '<!doctype html><html><head><style>@media print{body{color:black}}</style></head><body>仅公开内容</body></html>'
  const { order } = opened(async () => new Response(html, { headers: { 'Content-Type': 'text/html', 'X-Weft-Withheld': '2' } }))
  const target = Object.assign(new EventTarget(), { print: vi.fn(() => target.dispatchEvent(new Event('beforeprint'))) })
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(target as unknown as Window)
  const row = screen.getByTestId('build-export-print')
  await userEvent.click(row)
  const frame = document.querySelector('iframe')!
  expect(frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals')
  expect(frame.srcdoc).toContain('仅公开内容')
  expect(frame.srcdoc).toContain('@media print')
  expect(frame.srcdoc).not.toContain('打样')
  expect(frame.srcdoc).toContain("default-src 'none'")
  expect(order).toEqual(['saved', '/api/v1/projects/prj_1/page.html?locale=zh-CN'])
  frame.dispatchEvent(new Event('load'))
  await waitFor(() => expect(target.print).toHaveBeenCalledTimes(1))
  expect(await screen.findByTestId('build-export-withheld')).toHaveTextContent('2 件')
  target.dispatchEvent(new Event('afterprint'))
  expect(await screen.findByText('已请求打印')).toBeInTheDocument()
  expect(row).toHaveFocus()
  expect(frame).not.toBeInTheDocument()
  expect(saved).toHaveLength(0)
})

it('acknowledges a deferred browser print event and keeps the frame until the dialog closes', async () => {
  const target = Object.assign(new EventTarget(), { print: vi.fn() })
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(target as unknown as Window)
  const signal = new AbortController()
  vi.useFakeTimers()
  try {
    const accepted = vi.fn()
    const pending = printDocumentPage('<html><head></head><body>Proof</body></html>', 'Proof', signal.signal).then(accepted)
    const frame = document.querySelector('iframe')!
    frame.dispatchEvent(new Event('load'))
    expect(target.print).toHaveBeenCalledOnce()
    expect(accepted).not.toHaveBeenCalled()
    target.dispatchEvent(new Event('beforeprint'))
    await Promise.resolve()
    expect(accepted).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(2500)
    expect(frame).toBeInTheDocument()
    target.dispatchEvent(new Event('afterprint'))
    await pending
    expect(frame).not.toBeInTheDocument()
  } finally {
    signal.abort()
    vi.useRealTimers()
  }
})

it('offers the offline page if print is blocked and leaves no frame or success state', async () => {
  setStudioLocale('en')
  opened()
  const target = Object.assign(new EventTarget(), { print: vi.fn(() => { throw new Error('blocked') }) })
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(target as unknown as Window)
  await userEvent.click(screen.getByRole('button', { name: /Print \/ Save as PDF/ }))
  document.querySelector('iframe')?.dispatchEvent(new Event('load'))
  expect(await screen.findByRole('alert')).toHaveTextContent('web page')
  expect(document.querySelector('iframe')).toBeNull()
  expect(screen.getByTestId('build-export-download-html')).toBeEnabled()
  expect(screen.queryByText('Print requested')).toBeNull()
})

it('cancels an in-flight print if the document is closed before the service replies', async () => {
  let finish!: (page: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { finish = resolve })))
  const { unmount } = render(<BuildExportModal open projectId="prj_1" title="印前说明" slug="a" markdown={doc} onClose={vi.fn()} />)
  await userEvent.click(screen.getByTestId('build-export-print'))
  unmount()
  const append = vi.spyOn(document.body, 'append')
  finish(new Response('<p>Late</p>', { headers: { 'Content-Type': 'text/html' } }))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(append).not.toHaveBeenCalled()
})

it('does not turn an empty or non-HTML success response into a download', async () => {
  opened(async () => Response.json({ items: [] }))
  await userEvent.click(screen.getByTestId('build-export-download-html'))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(saved).toHaveLength(0)
})

it('does not save a blank HTML body as a document', async () => {
  opened(async () => new Response('  ', { headers: { 'Content-Type': 'text/html' } }))
  await userEvent.click(screen.getByTestId('build-export-download-html'))
  await screen.findByRole('alert')
  expect(saved).toHaveLength(0)
})

it('handles a rejected clipboard write and a failed fragment without leaking the unfiltered source', async () => {
  const copied = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  vi.stubGlobal('ClipboardItem', class { constructor() { throw new Error('unsupported') } })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: vi.fn() } })
  opened(async () => new Response('', { status: 500 }))
  screen.getByTestId('build-export-copy-rich').click()
  expect(await screen.findByRole('alert')).toHaveTextContent('没能复制')
  expect(copied).not.toHaveBeenCalled()
})
