import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { asset, blob, daemon, folder, json, renderAt } from '../../test/library'
import { AssetInspector } from './AssetInspector'

const SHA = 'abcdef1234'.repeat(6) + 'abcd'
const film = asset('ast_film', {
  title: 'Film', summary: 'Evening light', blob_sha256: SHA,
  blob: blob({ sha256: SHA, mime: 'video/mp4', media_kind: 'video', duration_ms: 64000 }),
})
const poster = asset('ast_poster', { title: 'Poster', blob: blob({ palette: ['#ab5a4a', '#f0c000'] }) })

/** A line of the facts, by what it is called. */
const fact = (name: string) => screen.queryByText(name, { selector: 'dt' })?.nextElementSibling

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useUIStore.setState({ toasts: [], daemonReadonly: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the details of one asset', () => {
  it('keeps a preview that opens from the keyboard, and the running time, when the poster fails', async () => {
    daemon({ assets: [film] })
    const open = vi.fn()
    renderAt('/library', <AssetInspector assetId={film.id} initialAsset={film} readOnly onOpenLightbox={open} />)

    const preview = screen.getByRole('button', { name: 'Open lightbox · Film' })
    fireEvent.error(preview.closest('[data-object="video"]')!.querySelector('img')!)
    expect(within(preview.closest('[data-object]') as HTMLElement).getByText('1:04')).toBeVisible()
    expect(fact('Length')).toHaveTextContent('1:04')
    expect(screen.getByDisplayValue('Evening light')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeDisabled()

    preview.focus()
    await userEvent.setup().keyboard('{Enter}')
    expect(open).toHaveBeenCalledWith(film)
  })

  it('keeps the hash folded under More and copies all of it', async () => {
    daemon({ assets: [film] })
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    renderAt('/library', <AssetInspector assetId={film.id} initialAsset={film} />)

    expect(screen.queryByTestId('spec-copy-sha-btn')).toBeNull()
    fireEvent.click(within(screen.getByTestId('fold-origin')).getByRole('button', { name: 'More', expanded: false }))
    expect(screen.getByTestId('spec-copy-sha-btn')).toHaveTextContent('abcdef12…34abcd')
    fireEvent.click(screen.getByTestId('spec-copy-sha-btn'))
    expect(copy).toHaveBeenCalledWith(SHA)
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)?.title).toBe('Copied'))
  })

  it('writes down only what the file says about itself', () => {
    daemon({ assets: [poster] })
    renderAt('/library', <AssetInspector assetId={poster.id} initialAsset={poster} />)

    expect(fact('Added')).toBeTruthy()
    for (const absent of ['Length', 'Exposure', 'File name', 'Changed', 'Last used']) expect(fact(absent)).toBeUndefined()
  })

  it('says format, pixels and weight under the name, and leaves out what it does not know', () => {
    const whole = asset('ast_whole', { blob: blob({ format: 'png' }) })
    daemon({ assets: [whole] })
    renderAt('/library', <AssetInspector assetId={whole.id} initialAsset={whole} />)
    expect(screen.getByText('PNG · 1600 × 1000 · 2.0 KB')).toBeInTheDocument()
    cleanup()

    const flat = asset('ast_flat', { blob: blob({ format: 'png', height: undefined }) })
    daemon({ assets: [flat] })
    renderAt('/library', <AssetInspector assetId={flat.id} initialAsset={flat} />)
    expect(screen.getByText('PNG · 2.0 KB')).toBeInTheDocument()
  })

  it('finds more of a colour with one press, and copies it with ⌥ or from its number', async () => {
    daemon({ assets: [poster] })
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const find = vi.fn()
    renderAt('/library', <AssetInspector assetId={poster.id} initialAsset={poster} onFilterByColor={find} />)

    const second = screen.getByRole('button', { name: 'Find colours like #f0c000' })
    fireEvent.click(second)
    expect(find).toHaveBeenCalledWith('#f0c000')
    expect(copy).not.toHaveBeenCalled()

    fireEvent.click(second, { altKey: true })
    expect(copy).toHaveBeenLastCalledWith('#F0C000')
    expect(find).toHaveBeenCalledTimes(1)

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Find colours like #ab5a4a' }))
    fireEvent.click(screen.getByRole('button', { name: '#AB5A4A' }))
    expect(copy).toHaveBeenLastCalledWith('#AB5A4A')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('offers a retry when the translations cannot be read, and leaves the note to write in', async () => {
    let asked = 0
    daemon({
      assets: [film],
      answer: ({ url }) => (url.startsWith('/api/v1/translations/') ? (asked++ === 0 ? json({ error: 'unavailable' }, 503) : json({ items: [] })) : undefined),
    })
    renderAt('/library', <AssetInspector assetId={film.id} initialAsset={film} />)

    expect(await screen.findByTestId('asset-inspector-translations-error')).toHaveTextContent('Translation data is unavailable right now.')
    expect(screen.getByRole('textbox', { name: 'Note' })).toBeEnabled()
    fireEvent.click(screen.getByTestId('asset-inspector-translations-retry'))
    await waitFor(() => expect(screen.queryByTestId('asset-inspector-translations-error')).toBeNull())
    expect(asked).toBe(2)
  })

  it('says which list could not be read, folders or documents, and reads only that one again', async () => {
    const asked = { folders: 0, documents: 0 }
    daemon({
      assets: [poster],
      answer: ({ url }) => {
        if (url.startsWith('/api/v1/vault/collections')) return asked.folders++, json({ error: 'folders unavailable' }, 503)
        if (url.startsWith('/api/v1/projects')) return asked.documents++, json({ error: 'documents unavailable' }, 503)
        return undefined
      },
    })
    renderAt('/library', <AssetInspector assetId={poster.id} initialAsset={poster} />)
    fireEvent.click(screen.getByRole('button', { name: 'Used in', expanded: false }))

    expect(await screen.findByText('Folders are unavailable right now.', { exact: false })).toBeInTheDocument()
    expect(await screen.findByText('Projects are unavailable right now.', { exact: false })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Put in a folder' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add to a document' })).toBeNull()

    const before = { ...asked }
    fireEvent.click(screen.getByTestId('inspector-folders-retry'))
    await waitFor(() => expect(asked).toEqual({ folders: before.folders + 1, documents: before.documents }))
    fireEvent.click(screen.getByTestId('inspector-projects-retry'))
    await waitFor(() => expect(asked).toEqual({ folders: before.folders + 1, documents: before.documents + 1 }))
  })

  it('shows the folders it lies in and takes it out of one with one press', async () => {
    const filed = { ...poster, collection_ids: ['col_child'] }
    const api = daemon({
      assets: [filed],
      folders: [folder('col_root', 'Brand'), folder('col_child', 'Motion', { parent_id: 'col_root' })],
      answer: ({ url }) => (url === '/api/v1/vault/assets:batch' ? json({ updated: 1, deleted: 0, change_id: 'chg_out' }) : undefined),
    })
    renderAt('/library', <AssetInspector assetId={filed.id} initialAsset={filed} />)

    const chip = await screen.findByTestId('inspector-folder-chip-col_child')
    expect(within(chip).getByTitle('Brand / Motion')).toHaveTextContent('Motion')
    fireEvent.click(within(chip).getByRole('button', { name: 'Remove from Current Folder: Motion' }))
    await waitFor(() => expect(api.writes()).toEqual([
      { method: 'POST', url: '/api/v1/vault/assets:batch', body: { asset_ids: ['ast_poster'], remove_collection_id: 'col_child' } },
    ]))
  })
})
