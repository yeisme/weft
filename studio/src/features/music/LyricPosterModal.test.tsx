import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { fetchCoverAsDataUrl, renderPosterPngBlob } from './lyricPoster'
import { LyricPosterModal } from './LyricPosterModal'
import { TRACKS } from './musicTestKit'

/** jsdom neither fetches the cover nor draws the picture, so those two answer for themselves here. */
vi.mock('./lyricPoster', async (original) => ({
  ...(await original<typeof import('./lyricPoster')>()),
  fetchCoverAsDataUrl: vi.fn(async () => 'data:image/png;base64,AAAA'),
  renderPosterPngBlob: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}))

const TRACK: AudioTrackDTO = { ...TRACKS[0], cover_url: '/api/v1/vault/assets/ast/content?variant=thumb256' }
const LINES = [{ timeSec: 0, text: 'Warm paper desk' }]
const svg = () => decodeURIComponent(screen.getByRole('img', { name: '歌词海报' }).getAttribute('src')!.split(',')[1])
const open = (onClose = vi.fn()) => {
  render(<LyricPosterModal open track={TRACK} lines={LINES} onClose={onClose} />)
  return onClose
}

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('the lyric poster dialog', () => {
  it('passes a PNG promise to the clipboard in the click and copies exactly the chosen paper and layout', async () => {
    const write = vi.fn<(items: ClipboardItem[]) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { write } })
    vi.stubGlobal('ClipboardItem', class { data: unknown; constructor(data: unknown) { this.data = data } })
    open()
    expect(screen.getByTestId('poster-copy-btn')).toBeDisabled()
    await screen.findByRole('img', { name: '歌词海报' })
    fireEvent.click(screen.getByTestId('poster-paper-darkroom'))
    fireEvent.click(screen.getByTestId('poster-layout-words'))
    const copy = screen.getByTestId('poster-copy-btn')
    copy.focus()
    fireEvent.click(copy)
    expect(copy).toHaveAttribute('aria-busy', 'true')
    expect(copy).toHaveAttribute('aria-disabled', 'true')
    expect(copy).toHaveFocus()
    fireEvent.click(copy)
    expect(write).toHaveBeenCalledTimes(1)
    const item = write.mock.calls[0][0][0] as unknown as { data: Record<string, Promise<Blob>> }
    expect(item.data['image/png']).toBeInstanceOf(Promise)
    expect((await item.data['image/png']).type).toBe('image/png')
    expect(renderPosterPngBlob).toHaveBeenCalledWith(svg())
    expect(svg()).toContain('#171716')
    expect(svg()).not.toContain('<image ')
    expect(await screen.findByRole('status')).toHaveTextContent('图片已复制')
    expect(copy).toHaveFocus()
    expect(copy).not.toHaveAttribute('aria-busy')
    fireEvent.click(screen.getByTestId('poster-paper-warm'))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it.each(['unavailable', 'denied', 'encoding'])('keeps download available if clipboard copying fails (%s)', async (why) => {
    vi.stubGlobal('ClipboardItem', why === 'unavailable' ? undefined : class {})
    vi.stubGlobal('navigator', { clipboard: { write: vi.fn(async () => { if (why === 'denied') throw new Error('denied') }) } })
    if (why === 'encoding') vi.mocked(renderPosterPngBlob).mockRejectedValueOnce(new Error('encoding failed'))
    const onClose = open()
    await screen.findByRole('img', { name: '歌词海报' })
    fireEvent.click(screen.getByTestId('poster-copy-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent('下载图片')
    expect(screen.getByTestId('poster-download-btn')).toBeEnabled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('waits for the cover before the picture can be kept, and can leave the cover out', async () => {
    open()
    expect(screen.getByTestId('poster-save-library-btn')).toBeDisabled()
    expect(screen.getByTestId('poster-download-btn')).toBeDisabled()

    await screen.findByRole('img', { name: '歌词海报' })
    expect(svg()).toContain('<image ')
    expect(screen.getByTestId('poster-save-library-btn')).toBeEnabled()
    fireEvent.click(screen.getByTestId('poster-layout-words'))
    expect(svg()).not.toContain('<image ')
    fireEvent.click(screen.getByTestId('poster-layout-cover'))
    expect(svg()).toContain('<image ')
  })

  it('explains a missing cover, keeps the words downloadable and cancels outstanding reads on close', async () => {
    vi.mocked(fetchCoverAsDataUrl).mockResolvedValueOnce(null)
    const { unmount } = render(<LyricPosterModal open track={TRACK} lines={LINES} onClose={vi.fn()} />)
    expect(await screen.findByRole('status')).toHaveTextContent('封面没有载入')
    expect(svg()).not.toContain('<image ')
    expect(screen.getByTestId('poster-download-btn')).toBeEnabled()
    const signal = vi.mocked(fetchCoverAsDataUrl).mock.calls[0][1]
    unmount()
    expect(signal?.aborted).toBe(true)
  })

  it('says where it stands that the poster was not saved, and stays open', async () => {
    const onClose = open()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ error: { code: 'INTERNAL', message: 'disk full' } }, { status: 500 }))
    await waitFor(() => expect(screen.getByTestId('poster-save-library-btn')).toBeEnabled())
    fireEvent.click(screen.getByTestId('poster-save-library-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent('海报没有存下来')
    expect(renderPosterPngBlob).toHaveBeenCalledWith(svg())
    expect(onClose).not.toHaveBeenCalled()
    expect(useUIStore.getState().toasts.filter((toast) => toast.tone === 'error')).toEqual([])
  })

  it('saves the picture that is shown to the library and closes', async () => {
    const onClose = open()
    const post = vi.fn(async () => Response.json({ asset: { id: 'ast_new' }, deduped: false }, { status: 201 }))
    vi.spyOn(globalThis, 'fetch').mockImplementation(post)
    await waitFor(() => expect(screen.getByTestId('poster-save-library-btn')).toBeEnabled())
    fireEvent.click(screen.getByTestId('poster-save-library-btn'))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(post).toHaveBeenCalledTimes(1)
  })
})
