import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ProjectShareDTO } from '../../api/endpoints/shares'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { BuildShareModal } from './BuildShareModal'

const link = (part: Partial<ProjectShareDTO>): ProjectShareDTO => ({
  id: 'shr_1', project_id: 'prj_1', token: 'tok_one', share_url: '', locale: 'auto', show_toc: true, allow_download: true, has_passcode: false,
  view_count: 0, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', ...part,
})

function service(items: ProjectShareDTO[], base = 'https://weft.example.test') {
  const sent: { method: string; path: string; body?: Record<string, unknown> }[] = []
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
    if (method !== 'GET') sent.push({ method, path, body })
    const at = (one: ProjectShareDTO) => ({ ...one, share_url: `${base}/s/${one.token}` })
    let answer: unknown = { items: items.map(at), base_url: base }
    if (method === 'POST') { const made = link({ id: 'shr_new', token: 'tok_new', has_passcode: Boolean(body?.passcode) }); items.unshift(made); answer = at(made) }
    else if (method === 'PATCH') { items[0] = { ...items[0], revoked_at: body?.revoked ? '2026-12-02T08:00:00Z' : undefined }; answer = items[0] }
    else if (method === 'DELETE') { items.splice(0, 1); answer = { ok: true } }
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
  return sent
}
const show = (props: Partial<Parameters<typeof BuildShareModal>[0]> = {}) => render(
  <QueryClientProvider client={createStudioQueryClient()}><BuildShareModal open projectId="prj_1" projectTitle="印前说明" onClose={vi.fn()} {...props} /></QueryClientProvider>,
)

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('reserves link rows while loading and clears busy when real data arrives', async () => {
  service([link({})])
  show()
  const busy = screen.getByRole('status', { busy: true })
  expect(busy).toHaveTextContent('正在读取分享链接')
  expect(busy.querySelectorAll('.weft-line[data-tall]')).toHaveLength(3)
  await screen.findByTestId('share-row-tok_one')
  expect(busy).not.toBeInTheDocument()
})

it('goes straight to making the first link, and has it ready to copy', async () => {
  const sent = service([])
  const copied = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  const user = userEvent.setup()
  show()

  const code = await screen.findByTestId('share-passcode-input')
  await user.type(code, 'ab1')
  expect(screen.getByTestId('build-share-create-btn')).toBeDisabled()
  expect(screen.getByText('至少四位。')).toBeInTheDocument()
  await user.type(code, '2')
  await user.click(screen.getByTestId('build-share-create-btn'))

  expect(await screen.findByTestId('share-copy-tok_new')).toHaveFocus()
  expect(sent[0]).toMatchObject({ method: 'POST', path: '/api/v1/projects/prj_1/shares', body: { locale: 'auto', show_toc: true, allow_download: true, passcode: 'ab12' } })
  expect(screen.getByTestId('share-row-tok_new')).toHaveTextContent('weft.example.test/s/tok_new')
  expect(screen.getByTestId('share-row-tok_new')).toHaveTextContent('还没人看过 · 要口令')
  expect(await screen.findByRole('img', { name: '这个链接的二维码' })).toBeInTheDocument()
  // The settings for a new one are put away once it is there.
  expect(screen.queryByTestId('build-share-create-btn')).toBeNull()

  await user.click(screen.getByTestId('share-copy-tok_new'))
  expect(copied).toHaveBeenCalledWith('https://weft.example.test/s/tok_new')
  expect(screen.getByTestId('share-copy-tok_new')).toHaveTextContent('复制好了')
})

it('says before a link is made that only this computer could open it, and leads to the export', async () => {
  service([], 'http://127.0.0.1:7420')
  const onExport = vi.fn()
  show({ onExport })
  expect(await screen.findByTestId('share-only-here')).toHaveTextContent('这个 Weft 只在这台电脑上运行，链接也只有这台电脑打得开。')
  expect(screen.getByTestId('build-share-create-btn')).toBeInTheDocument()
  await userEvent.click(screen.getByTestId('share-export-instead'))
  expect(onExport).toHaveBeenCalledTimes(1)
})

it('offers no code for an address a phone cannot open, and says when it needs the same network', async () => {
  service([link({})], 'http://127.0.0.1:7420')
  const { unmount } = show()
  await screen.findByTestId('share-row-tok_one')
  expect(screen.queryByTestId('share-qr-tok_one')).toBeNull()
  unmount()
  service([link({})], 'http://192.168.1.20:18990')
  show()
  await userEvent.click(await screen.findByTestId('share-qr-tok_one'))
  expect(await screen.findByText('手机连着同一个网络，扫一下就能看，不用登录。')).toBeInTheDocument()
  expect(screen.queryByTestId('share-only-here')).toBeNull()
})

it('switches a link off and on, and asks before one is deleted for good', async () => {
  const sent = service([link({ view_count: 3 })])
  const user = userEvent.setup()
  show()
  expect(await screen.findByTestId('share-row-tok_one')).toHaveTextContent('看过 3 次')

  await user.click(screen.getByTestId('share-more-tok_one'))
  await user.click(within(screen.getByTestId('share-link-menu')).getByRole('menuitem', { name: '停用' }))
  await waitFor(() => expect(screen.getByTestId('share-row-tok_one')).toHaveTextContent('停用了'))
  expect(screen.queryByTestId('share-copy-tok_one')).toBeNull()

  await user.click(screen.getByTestId('share-more-tok_one'))
  await user.click(within(screen.getByTestId('share-link-menu')).getByRole('menuitem', { name: '删除…' }))
  expect(sent.map((one) => one.method)).toEqual(['PATCH'])
  await user.click(screen.getByTestId('share-delete-yes'))
  await waitFor(() => expect(sent.map((one) => one.method)).toEqual(['PATCH', 'DELETE']))
  expect(await screen.findByTestId('build-share-create-btn')).toBeInTheDocument()
})

it('asks for a language only where there is another one', async () => {
  service([])
  const { unmount } = show()
  await screen.findByTestId('build-share-create-btn')
  expect(screen.queryByTestId('share-locale')).toBeNull()
  unmount()
  show({ translated: true })
  expect(await screen.findByTestId('share-locale')).toBeInTheDocument()
})

it('describes the local-only link and labels the creation controls in English', async () => {
  setStudioLocale('en')
  service([], 'http://localhost:7000')
  show({ onExport: vi.fn() })
  expect(await screen.findByTestId('share-only-here')).toHaveTextContent('Only this computer can open these links.')
  expect(screen.getByTestId('share-expiry')).toHaveAccessibleName('Expires')
  expect(screen.getByTestId('build-share-create-btn')).toHaveAccessibleName('Create link')
  expect(screen.getByRole('switch', { name: 'Allow Markdown downloads' })).toBeChecked()
})

it('makes and changes nothing in read-only mode', async () => {
  service([link({ expires_at: '2020-01-01T00:00:00Z' })])
  show({ readOnly: true })
  expect(await screen.findByTestId('share-row-tok_one')).toHaveTextContent('已经到期')
  expect(screen.queryByTestId('share-more-tok_one')).toBeNull()
  expect(screen.queryByTestId('build-share-another')).toBeNull()
})

it('never sends a create request if the current document cannot be saved', async () => {
  const sent = service([])
  const onSave = vi.fn(async () => { throw new Error('cannot save') })
  show({ onSave })
  await userEvent.click(await screen.findByTestId('build-share-create-btn'))
  await screen.findByRole('alert')
  expect(onSave).toHaveBeenCalledOnce()
  expect(sent).toHaveLength(0)
})

it('does not show a QR code for an unspecified IPv6 or localhost. address', async () => {
  for (const base of ['http://[::]:7000', 'https://localhost.:9000', 'http://127.1:1234']) {
    service([link({})], base)
    const view = show()
    expect(await screen.findByTestId('share-only-here')).toBeInTheDocument()
    expect(screen.queryByTestId('share-qr-tok_one')).toBeNull()
    view.unmount()
  }
})

it('keeps expired and invalid links out of the open, copy and QR actions', async () => {
  service([link({ expires_at: 'unreadable' })])
  show()
  await screen.findByTestId('share-row-tok_one')
  expect(screen.queryByTestId('share-copy-tok_one')).toBeNull()
  expect(screen.queryByTestId('share-qr-tok_one')).toBeNull()
  await userEvent.click(screen.getByTestId('share-more-tok_one'))
  expect(screen.queryByRole('menuitem', { name: '在新标签页打开' })).toBeNull()
})

it('retires the copy action when a link expires while this dialog stays open', async () => {
  service([link({ expires_at: new Date(Date.now() + 500).toISOString() })])
  show()
  await screen.findByTestId('share-copy-tok_one')
  await waitFor(() => expect(screen.queryByTestId('share-copy-tok_one')).toBeNull(), { timeout: 2000 })
  expect(screen.getByTestId('share-row-tok_one')).toHaveTextContent('已经到期')
})

it('measures the server limit in UTF-8 bytes and does not submit during composition', async () => {
  const sent = service([])
  show()
  const input = await screen.findByTestId('share-passcode-input')
  fireEvent.change(input, { target: { value: '中文'.repeat(6) } })
  expect(screen.getByTestId('build-share-create-btn')).toBeDisabled()
  fireEvent.change(input, { target: { value: '书架上的花' } })
  expect(screen.getByTestId('build-share-create-btn')).toBeEnabled()
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(sent).toHaveLength(0)
})
