import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ACCESS, makePack, seal, serve, site, type ShareContent } from './__fixtures__/makeShare'
import { codeFromAddress, Viewer } from './app'

const share: ShareContent = {
  title: '印前交接单',
  summary: '给印厂的纸样和清单',
  tags: ['印前'],
  markdown: '# 印前交接单\n\n这一页交给印厂。\n\n## 纸样\n\nweft://asset/ast_proof\n\n## 清单\n\n- [x] 纸张确认',
  files: [
    { id: 'ast_proof', title: '打样照片', mime: 'image/png', body: 'png' },
    { id: 'ast_quote', title: '印厂报价单', mime: 'application/pdf', body: 'pdf', summary: '含税' },
  ],
  translations: [
    { entity_type: 'project', locale: 'en', title: 'Prepress handover', markdown_doc: '## Proofs\n\nweft://asset/ast_proof\n\n## Checks\n\nWhat goes to the printer.' },
    { entity_type: 'asset', entity_id: 'ast_quote', locale: 'en', title: 'Printer quote' },
  ],
}

let saved: string[] = []

beforeEach(() => {
  localStorage.clear()
  saved = []
  let made = 0
  URL.createObjectURL = vi.fn(() => `blob:share/${(made += 1)}`)
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download)
  })
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function publicShare(files: Record<string, Uint8Array | undefined> = {}) {
  Object.assign(files, { 'weft/site.json': site('public'), 'weft/content.weftpack': await makePack(share) })
  const request = serve(files)
  vi.stubGlobal('fetch', request)
  return request
}

async function sealedShare() {
  const locked = await seal(await makePack(share))
  const files: Record<string, Uint8Array | undefined> = { 'weft/site.json': site('sealed'), 'weft/sealed/keys.json': locked.keys, 'weft/sealed/content.enc': locked.content }
  vi.stubGlobal('fetch', serve(files))
  return { files, locked }
}

it('shows a public share as a document, with what came along, and asks nothing but its own folder', async () => {
  localStorage.setItem('weft-share-locale', 'zh-CN')
  const request = await publicShare()
  render(<Viewer />)

  expect(await screen.findByRole('heading', { level: 1, name: '印前交接单' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { name: '印前交接单' })).toHaveLength(1)
  expect(screen.getByText(/分钟读完/).parentElement).toHaveTextContent(/分享.*分钟读完.*#印前/)
  // The contents are read off the page once it stands.
  expect(within(await screen.findByRole('navigation', { name: '目录' })).getAllByRole('button').map((entry) => entry.textContent)).toEqual(['纸样', '清单', '随附的文件'])
  expect(screen.getByRole('img', { name: '打样照片' })).toHaveAttribute('src', 'blob:share/1')
  expect(screen.getByText('印厂报价单').parentElement).toHaveTextContent('PDF · 3 B · 含税')
  expect(document.title).toBe('印前交接单')
  expect(request.mock.calls.every(([path]) => String(path).startsWith('./weft/'))).toBe(true)
})

it('changes the language of the page and of the text, and remembers the look', async () => {
  localStorage.setItem('weft-share-locale', 'zh-CN')
  await publicShare()
  const user = userEvent.setup()
  render(<Viewer />)

  await user.click(await screen.findByTestId('share-language'))
  await user.click(screen.getByRole('menuitemradio', { name: 'English' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Prepress handover' })).toBeInTheDocument()
  expect(screen.getByText('Printer quote')).toBeInTheDocument()
  expect(document.documentElement.lang).toBe('en')
  expect(localStorage.getItem('weft-share-locale')).toBe('en')

  await user.click(screen.getByTestId('share-look'))
  await user.click(screen.getByRole('menuitemradio', { name: 'Midnight' }))
  expect(document.documentElement.dataset.theme).toBe('midnight')
  expect(localStorage.getItem('weft-share-theme')).toBe('midnight')
})

it('saves the text that is shown, or everything, when asked', async () => {
  await publicShare()
  const user = userEvent.setup()
  render(<Viewer />)

  await user.click(await screen.findByTestId('share-download'))
  await user.click(screen.getByTestId('share-download-text'))
  await user.click(screen.getByTestId('share-download'))
  await user.click(screen.getByTestId('share-download-all'))
  await user.click(screen.getByRole('button', { name: 'Download Printer quote' }))
  await vi.waitFor(() => expect(saved).toEqual(['Prepress handover.md', 'weft-share.weftpack', '印厂报价单.pdf']))
})

it('says why there is nothing to read, and tries again', async () => {
  const files: Record<string, Uint8Array | undefined> = {}
  vi.stubGlobal('fetch', serve(files))
  const user = userEvent.setup()
  render(<Viewer />)

  expect(await screen.findByRole('heading', { name: 'This share cannot be opened' })).toBeInTheDocument()
  Object.assign(files, { 'weft/site.json': site('public'), 'weft/content.weftpack': await makePack(share) })
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Prepress handover' })).toBeInTheDocument()
})

it('keeps a sealed share shut for a wrong code and opens it with the right one', async () => {
  await sealedShare()
  const user = userEvent.setup()
  render(<Viewer />)

  const field = await screen.findByTestId('share-unlock-input')
  expect(screen.getByRole('heading', { name: 'A sealed share' })).toBeInTheDocument()
  await user.type(field, '0000-0000-0000-0000-0000-0000-01')
  // What is being typed is not tried until the button is pressed.
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(screen.getByTestId('share-unlock-submit'))
  expect(await screen.findByRole('alert')).toHaveTextContent('That code does not open it')
  expect(saved).toEqual([])

  await user.clear(field)
  await user.type(field, ACCESS)
  await user.click(screen.getByTestId('share-unlock-submit'))
  expect(await screen.findByRole('heading', { level: 1, name: 'Prepress handover' })).toBeInTheDocument()
  expect(screen.getByText('Sealed share')).toBeInTheDocument()
  // Whoever has a code gets what it opens, and is told so.
  expect(saved).toEqual(['weft-decrypted.weftpack'])
  expect(screen.getByText(/saved to this device/)).toHaveTextContent('weft-decrypted.weftpack')
})

it('opens with a code that came with the link, without being asked', async () => {
  await sealedShare()
  render(<Viewer linked={ACCESS} />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Prepress handover' })).toBeInTheDocument()
})

it('opens when the link is put into the tab that already asks for a code', async () => {
  await sealedShare()
  render(<Viewer />)
  await screen.findByTestId('share-unlock-input')

  window.history.replaceState(null, '', `#c=${ACCESS}`)
  window.dispatchEvent(new HashChangeEvent('hashchange'))

  expect(await screen.findByRole('heading', { level: 1, name: 'Prepress handover' })).toBeInTheDocument()
  expect(window.location.hash).toBe('')
})

it('tells content that did not arrive from content that was changed', async () => {
  const { files, locked } = await sealedShare()
  files['weft/sealed/content.enc'] = undefined
  const user = userEvent.setup()
  render(<Viewer />)

  await user.type(await screen.findByTestId('share-unlock-input'), ACCESS)
  await user.click(screen.getByTestId('share-unlock-submit'))
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be read')

  const changed = locked.content.slice()
  changed[changed.length - 1] ^= 1
  files['weft/sealed/content.enc'] = changed
  await user.click(screen.getByTestId('share-unlock-submit'))
  await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('were changed'))
  expect(saved).toEqual([])
})

it('asks for https before it asks for a code', async () => {
  Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true })
  await sealedShare()
  render(<Viewer />)
  expect(await screen.findByRole('alert')).toHaveTextContent('https')
  expect(screen.getByTestId('share-unlock-submit')).toBeDisabled()
})

it('works its menus from the keyboard', async () => {
  await publicShare()
  const user = userEvent.setup()
  render(<Viewer />)

  const look = await screen.findByTestId('share-look')
  look.focus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('menuitemradio', { name: 'Gallery White' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('menuitemradio', { name: 'Graphite' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(look).toHaveFocus()
  expect(screen.queryByRole('menu')).toBeNull()

  // Tab goes on from the button.
  await user.keyboard('{Enter}')
  await user.tab()
  expect(screen.queryByRole('menu')).toBeNull()
  expect(screen.getByTestId('share-download')).toHaveFocus()
})

it('opens a small film with the page and only names one too large for a browser', async () => {
  vi.stubGlobal('fetch', serve({
    'weft/site.json': site('public'),
    'weft/content.weftpack': await makePack({
      title: '两段片子',
      markdown: '看看。',
      files: [
        { id: 'ast_short', title: 'short', mime: 'video/mp4', body: 'one' },
        { id: 'ast_long', title: 'long', mime: 'video/mp4', body: 'two', size: 300 * 1024 * 1024 },
      ],
    }),
  }))
  const user = userEvent.setup()
  render(<Viewer />)

  expect(await screen.findByLabelText('short', { selector: 'video' })).toHaveAttribute('src', 'blob:share/1')
  await user.click(screen.getByRole('button', { name: 'Play long' }))
  expect(await screen.findByText(/Too large for a browser/, { selector: 'button span' })).toBeInTheDocument()
  expect(saved).toEqual([])
})

it('takes a code out of the address as soon as it has read it', () => {
  window.history.replaceState(null, '', '/folder/index.html?from=mail#c=ABCD-EFGH')
  expect(codeFromAddress()).toBe('ABCD-EFGH')
  expect(window.location.hash).toBe('')
  expect(`${window.location.pathname}${window.location.search}`).toBe('/folder/index.html?from=mail')
  window.history.replaceState(null, '', '/')
})
