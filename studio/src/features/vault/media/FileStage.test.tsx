import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, BlobDTO } from '../../../api/types.gen'
import { setStudioLocale } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { asset, blob } from '../../../test/library'
import { FileStage } from './FileStage'

const file = (id: string, format: string, over: Partial<BlobDTO> = {}, more: Partial<AssetDTO> = {}) => asset(id, {
  title: 'Letter', original_name: `Letter.${format}`,
  blob: blob({ mime: 'application/octet-stream', media_kind: 'document', format, preview: 'none', has_text: true, size: 4096, width: undefined, height: undefined, ...over }),
  ...more,
})

function stage(of: AssetDTO, props: { playback?: boolean; readOnly?: boolean } = {}, fetched: (url: string, method?: string) => Response = () => new Response('Dear Ada, the tide turns at six.')) {
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => fetched(String(input), init?.method))
  render(<QueryClientProvider client={new QueryClient()}><FileStage asset={of} {...props} /></QueryClientProvider>)
  return spy
}

const words = () => screen.queryByText('Dear Ada, the tide turns at six.')
const choice = (name: 'Cover' | 'Text') => screen.queryByRole('radio', { name }) ?? screen.queryByRole('tab', { name }) ?? screen.queryByRole('button', { name })
const openApp = () => screen.queryByRole('button', { name: 'Open in default app' })

beforeEach(() => { setStudioLocale('en'); useUIStore.setState({ toasts: [] }) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('a file no viewer can play or page through', () => {
  it('opens with its text when it is a letter, and shows the cover when asked', async () => {
    const fetched = stage(file('ast_letter', 'docx', { preview: 'ready' }, { preview_url: '/cover' }))
    expect(await screen.findByText('Dear Ada, the tide turns at six.')).toBeInTheDocument()
    expect(fetched).toHaveBeenCalledWith('/api/v1/vault/assets/ast_letter/content?variant=text&v=5', expect.anything())
    expect(screen.queryByRole('img')).toBeNull()

    fireEvent.click(choice('Cover')!)
    expect(screen.getByRole('img', { name: 'Letter.docx' })).toHaveAttribute('src', '/cover')
    expect(words()).toBeNull()
    fireEvent.click(choice('Text')!)
    expect(await screen.findByText('Dear Ada, the tide turns at six.')).toBeInTheDocument()
  })

  it('shows the cover of a book first, since it says more', async () => {
    const fetched = stage(file('ast_book', 'epub', { preview: 'ready' }, { preview_url: '/cover' }))
    expect(screen.getByRole('img', { name: 'Letter.epub' })).toHaveAttribute('src', '/cover')
    expect(fetched).not.toHaveBeenCalled()
    fireEvent.click(choice('Text')!)
    expect(await screen.findByText('Dear Ada, the tide turns at six.')).toBeInTheDocument()
  })

  it('says what it is and why there is no cover, when there is none', () => {
    stage(file('ast_sheet', 'xlsx', { preview_note: 'encrypted', has_text: false, facts: { pages: 4 } }))
    const card = within(screen.getByTestId('file-stage'))
    expect(card.getByRole('heading', { name: 'Letter.xlsx' })).toBeInTheDocument()
    expect(card.getByText('XLSX')).toBeInTheDocument()
    expect(card.getByText('Protected with a password')).toBeInTheDocument()
    expect(card.getByText('Pages').nextElementSibling).toHaveTextContent('4')
    expect(screen.queryByRole('img')).toBeNull()
    expect(choice('Text')).toBeNull()
  })

  it('says so when the cover does not load, and falls back to the name', () => {
    stage(file('ast_deck', 'pptx', { preview: 'ready', has_text: false }, { preview_url: '/cover' }))
    fireEvent.error(screen.getByRole('img'))
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('The cover did not load')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Letter.pptx' })).toBeInTheDocument()
  })

  it('hands out the original under its own name, also of what lies in the trash', () => {
    stage(file('ast_sheet', 'xlsx', { has_text: false }))
    const link = screen.getByRole('link', { name: 'Download original' })
    expect(link).toHaveAttribute('href', '/api/v1/vault/assets/ast_sheet/content?variant=original&download=1')
    expect(link).toHaveAttribute('download', 'Letter.xlsx')
    cleanup()

    stage(file('ast_gone', 'docx', {}, { content_url: '/api/v1/vault/assets/ast_gone/content?trashed=1' }), { readOnly: true })
    expect(screen.getByRole('link', { name: 'Download original' })).toHaveAttribute('href', '/api/v1/vault/assets/ast_gone/content?trashed=1&download=1')
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith('/api/v1/vault/assets/ast_gone/content?variant=text&v=5&trashed=1', expect.anything())
  })

  it('opens the original in its own app, and says so when the computer cannot', async () => {
    let fails = false
    const fetched = stage(file('ast_sheet', 'xlsx', { has_text: false }), {}, () => new Response(JSON.stringify(fails ? { error: { code: 'INTERNAL', message: 'no app' } } : { ok: true }), { status: fails ? 500 : 200, headers: { 'Content-Type': 'application/json' } }))
    fireEvent.click(openApp()!)
    await waitFor(() => expect(fetched).toHaveBeenCalledWith('/api/v1/vault/assets/ast_sheet:open', expect.objectContaining({ method: 'POST' })))
    fails = true
    fireEvent.click(openApp()!)
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)?.title).toBe('This computer could not open the file.'))
  })

  it.each([
    ['the library can only be read', file('a', 'xlsx'), { readOnly: true }],
    ['the file can run a macro', asset('b', { original_name: 'Book.xlsm', blob: blob({ format: 'xlsx', media_kind: 'document', preview: 'none' }) }), {}],
    ['the name does not fit what is inside', asset('c', { original_name: 'Letter.exe', blob: blob({ format: 'docx', media_kind: 'document', preview: 'none' }) }), {}],
  ])('offers only the download when %s', (_why, of, props) => {
    stage(of, props)
    expect(openApp()).toBeNull()
    expect(screen.getByRole('link', { name: 'Download original' })).toBeInTheDocument()
  })

  it('says that the browser cannot play what should play', () => {
    stage(file('ast_film', 'avi', { media_kind: 'video', has_text: false }), { playback: true })
    expect(screen.getByText('Browsers cannot play this film. Open it in another app.')).toBeInTheDocument()
    cleanup()
    stage(file('ast_sound', 'aiff', { media_kind: 'audio', has_text: false }), { playback: true })
    expect(screen.getByText('This browser cannot play the file.')).toBeInTheDocument()
  })
})
