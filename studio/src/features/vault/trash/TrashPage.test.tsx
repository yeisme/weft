import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../../app/AppRoutes'
import type { ListTrashResponse, TrashAssetDTO, TrashFolderDTO, TrashPlaceDTO } from '../../../api/endpoints/trash'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { useUndoStore } from '../../../state/undoStore'
import { asset, daemon, json, renderAt, type Call } from '../../../test/library'
import { useTrashQuestion } from './useTrashFolders'
import { useDestroyQuestion } from './useEmptyTrash'

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

function gone(id: string, title: string, hours: number, from: TrashPlaceDTO[] = []): TrashAssetDTO {
  return {
    id, title, media_kind: 'image', stage: 'curated', tags: [], deleted_at: ago(hours), from,
    asset: asset(id, { title, content_url: `/api/v1/vault/assets/${id}/content?trashed=1`, preview_url: `/preview/${id}` }),
  }
}

const OLD_SHOTS: TrashFolderDTO = {
  id: 'col_old', kind: 'folder', name: 'Old shots', parent_path: 'Brand', deleted_at: ago(1), item_count: 0, asset_count: 2, folder_count: 0, preview_urls: [],
}

/** A folder deeper down, inside the one above. */
const SELECTS: TrashFolderDTO = {
  id: 'col_selects', kind: 'folder', name: 'Selects', parent_path: 'Brand / Old shots', deleted_at: ago(1), item_count: 0, asset_count: 0, folder_count: 0, preview_urls: [],
}

/** A trash with two files and a folder of two more, over a daemon that takes things out of it. */
async function trash({ at = '/trash', readonly = false, empty = false } = {}) {
  let files = empty ? [] : [gone('ast_harbour', 'Harbour', 2, [{ id: 'col_brand', path: 'Brand', live: true }]), gone('ast_lake', 'Lake', 3)]
  let folders = empty ? [] : [OLD_SHOTS]
  const inside = [gone('ast_dune', 'Dune', 1), gone('ast_reef', 'Reef', 1)]
  let days = 0
  let deeper = true
  const listing = (where: string | null): ListTrashResponse => ({
    items: where === OLD_SHOTS.id ? inside : where ? [] : files,
    folders: where === OLD_SHOTS.id ? (deeper ? [SELECTS] : []) : where ? [] : folders,
    total: where ? inside.length : files.length + folders.length,
    ...(where === OLD_SHOTS.id ? { folder: OLD_SHOTS, trail: [] } : where ? { folder: SELECTS, trail: [{ id: OLD_SHOTS.id, name: OLD_SHOTS.name }] } : {}),
    entry_count: files.length + folders.length,
    asset_count: files.length + folders.length * 2,
    folder_count: folders.length,
    frees_bytes: 8192,
    auto_clear_days: days,
  })
  const server = daemon({
    answer: ({ url, method, body }: Call) => {
      const [path, search] = url.split('?')
      if (path === '/api/v1/auth/status' && readonly) return json({ auth_required: false, authenticated: true, readonly_mode: true })
      if (path === '/api/v1/vault/trash' && method === 'GET') {
        const where = new URLSearchParams(search).get('in')
        if (where && !folders.some((one) => one.id === where) && !(deeper && where === SELECTS.id)) return json({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
        return json(listing(where))
      }
      if (path === '/api/v1/vault/trash:restore') {
        const back = body.all ? files.map((one) => one.id) : body.asset_ids ?? []
        const backFolders = body.all ? folders.map((one) => one.id) : body.folder_ids ?? []
        files = files.filter((one) => !back.includes(one.id))
        folders = folders.filter((one) => !backFolders.includes(one.id))
        if (backFolders.includes(SELECTS.id)) deeper = false
        return json({ restored_ids: back, restored_count: back.length, restored_folder_ids: backFolders, change_id: 'chg_back' })
      }
      if (path === '/api/v1/vault/trash:empty') {
        const asked = body.all ? files.map((one) => one.id) : body.asset_ids
        files = files.filter((one) => !asked.includes(one.id))
        if (body.all) folders = []
        return json({ asset_count: asked.length, folder_count: 0, freed_bytes: 4096, kept: [] })
      }
      if (path === '/api/v1/vault/trash/settings') { days = body.auto_clear_days; return json({ auto_clear_days: days }) }
      return undefined
    },
  })
  renderAt(at, <StudioRoutes />, createStudioQueryClient())
  await screen.findByTestId(empty ? 'trash-nothing' : at.includes('in=') ? 'asset-tile-ast_dune' : 'asset-tile-ast_harbour')
  return server
}

const tile = (id: string) => screen.getByTestId(`asset-tile-ast_${id}`)
const there = () => ['harbour', 'lake', 'dune', 'reef'].filter((id) => screen.queryByTestId(`asset-tile-ast_${id}`))
const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })
const panel = () => within(screen.getByTestId('trash-panel'))
const address = () => screen.getByTestId('address').textContent
const said = () => useUIStore.getState().toasts.at(-1)?.title
const sent = (server: Awaited<ReturnType<typeof trash>>) => server.writes().map(({ method, url, body }) => [method, url, body])
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)))

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useUndoStore.getState().clear()
  useTrashQuestion.setState({ asking: null })
  useDestroyQuestion.setState({ asking: null })
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], inspectorOpen: true, rightDrawerMode: 'pinned', inspectorTab: 'details', agentDocked: false, agentLocked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('putting things back from the trash', () => {
  it('puts one file back from its tile, with a button that undoes it', async () => {
    const server = await trash()
    fireEvent.click(within(tile('harbour')).getByRole('button', { name: 'Put back' }))
    await waitFor(() => expect(there()).toEqual(['lake']))
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:restore', { asset_ids: ['ast_harbour'] }]])
    expect(said()).toBe('Put “Harbour” back')
    expect(useUIStore.getState().toasts.at(-1)?.action?.label).toBe('Undo')
  })

  it('says where one picked file came from, and puts it back from the panel', async () => {
    const server = await trash()
    fireEvent.click(tile('harbour'))
    expect(panel().getByRole('heading', { name: 'Harbour' })).toBeInTheDocument()
    expect(panel().getByText('Goes back to').closest('section')).toHaveTextContent('Brand')
    fireEvent.click(panel().getByRole('button', { name: 'Put back' }))
    await waitFor(() => expect(there()).toEqual(['lake']))
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:restore', { asset_ids: ['ast_harbour'], folder_ids: [] }]])
  })

  it('puts several back from the bar that comes up when more than one is picked', async () => {
    const server = await trash()
    fireEvent.click(tile('harbour'))
    expect(screen.queryByTestId('trash-dock-bar')).toBeNull()
    fireEvent.click(tile('lake'), { metaKey: true })
    const bar = screen.getByTestId('trash-dock-bar')
    expect(bar).toHaveTextContent('2 selected')
    fireEvent.click(within(bar).getByRole('button', { name: 'Put back' }))
    await waitFor(() => expect(there()).toEqual([]))
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:restore', { asset_ids: ['ast_harbour', 'ast_lake'], folder_ids: [] }]])
    expect(screen.queryByTestId('trash-dock-bar')).toBeNull()
  })

  it('puts everything back at once', async () => {
    const server = await trash()
    fireEvent.click(screen.getByRole('button', { name: 'Put all back' }))
    expect(await screen.findByTestId('trash-nothing')).toHaveTextContent('The trash is empty')
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:restore', { all: true }]])
  })

  it('opens a folder that lies there, and puts the whole folder back from inside it', async () => {
    const server = await trash()
    fireEvent.doubleClick(screen.getByRole('button', { name: 'Folder Old shots' }))
    await screen.findByTestId('asset-tile-ast_dune')
    expect(address()).toBe('/trash?in=col_old')
    expect(there()).toEqual(['dune', 'reef'])
    expect(screen.getByTestId('trash-title')).toHaveTextContent('Old shots')
    // Nothing picked: the panel is about the folder that is open.
    expect(panel().getByRole('heading', { name: 'Old shots' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Put this folder back' }))
    await waitFor(() => expect(address()).toBe('/trash'))
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:restore', { asset_ids: [], folder_ids: ['col_old'] }]])
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Folder Old shots' })).toBeNull())
  })

  it('goes one level up when a folder deeper in the trash is put back from inside it', async () => {
    const server = await trash({ at: '/trash?in=col_old' })
    fireEvent.doubleClick(screen.getByRole('button', { name: 'Folder Selects' }))
    await waitFor(() => expect(panel().getByRole('heading', { name: 'Selects' })).toBeInTheDocument())
    expect(address()).toBe('/trash?in=col_selects')

    fireEvent.click(screen.getByRole('button', { name: 'Put this folder back' }))
    await waitFor(() => expect(address()).toBe('/trash?in=col_old'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Folder Selects' })).toBeNull())
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:restore', { asset_ids: [], folder_ids: ['col_selects'] }]])
    await settle()
    expect(address()).toBe('/trash?in=col_old')
  })

  it('offers no way to put back or delete in the bar, the panel or by keys when the library can only be read', async () => {
    const server = await trash({ readonly: true })
    fireEvent.click(tile('harbour'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Put all back' })).toBeNull())
    expect(screen.queryByTestId('trash-empty-all')).toBeNull()
    expect(panel().queryByRole('button', { name: 'Put back' })).toBeNull()
    for (const more of [{ metaKey: true }, { metaKey: true, altKey: true }, { metaKey: true, shiftKey: true }]) press('Backspace', more)
    await settle()
    expect(screen.queryByTestId('trash-destroy-question')).toBeNull()
    expect(server.writes()).toEqual([])
  })
})

describe('the keys of the trash', () => {
  it('puts what is picked back with ⌘⌫', async () => {
    const server = await trash()
    press('Backspace', { metaKey: true })
    fireEvent.click(tile('lake'))
    press('Backspace', { metaKey: true })
    await waitFor(() => expect(there()).toEqual(['harbour']))
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:restore', { asset_ids: ['ast_lake'], folder_ids: [] }]])
  })

  it('asks before ⌥⌘⌫ deletes what is picked for good', async () => {
    const server = await trash()
    fireEvent.click(tile('lake'))
    press('Backspace', { metaKey: true, altKey: true })
    const question = await screen.findByTestId('trash-destroy-question')
    expect(screen.getByRole('dialog', { name: 'Delete “Lake” for good?' })).toContainElement(question)
    expect(server.writes()).toEqual([])
    fireEvent.click(screen.getByTestId('trash-destroy-confirm'))
    await waitFor(() => expect(there()).toEqual(['harbour']))
    expect(sent(server)).toEqual([['POST', '/api/v1/vault/trash:empty', { asset_ids: ['ast_lake'], folder_ids: [] }]])
    await waitFor(() => expect(said()).toBe('Deleted 1 item for good'))
  })

  it('asks before ⇧⌘⌫ empties the trash, and only clears what was there when it asked', async () => {
    const server = await trash()
    press('Backspace', { metaKey: true, shiftKey: true })
    const question = await screen.findByTestId('trash-destroy-question')
    await waitFor(() => expect(question).toHaveTextContent('3 items will be deleted for good, freeing 8.0 KB.'))
    fireEvent.click(screen.getByTestId('trash-destroy-confirm'))
    await waitFor(() => expect(server.writes()).toHaveLength(1))
    expect(server.writes()[0]).toMatchObject({ url: '/api/v1/vault/trash:empty', body: { all: true, before: OLD_SHOTS.deleted_at } })
  })

  it('picks everything with ⌘A and lets go of it with Escape', async () => {
    await trash()
    press('a', { metaKey: true })
    expect(screen.getByTestId('trash-dock-bar')).toHaveTextContent('3 selected')
    expect(panel().getByRole('heading', { name: '3 selected' })).toBeInTheDocument()
    press('Escape')
    expect(screen.queryByTestId('trash-dock-bar')).toBeNull()
  })

  it('goes into a picked folder with ⌘↓ and out again with ⌘↑ or Escape', async () => {
    await trash()
    fireEvent.click(screen.getByRole('button', { name: 'Folder Old shots' }))
    expect(address()).toBe('/trash')
    press('ArrowDown', { metaKey: true })
    await screen.findByTestId('asset-tile-ast_dune')
    expect(address()).toBe('/trash?in=col_old')
    press('ArrowUp', { metaKey: true })
    await screen.findByTestId('asset-tile-ast_harbour')
    expect(address()).toBe('/trash')

    fireEvent.click(screen.getByRole('button', { name: 'Folder Old shots' }))
    press('ArrowDown', { metaKey: true })
    await screen.findByTestId('asset-tile-ast_dune')
    press('Escape')
    await waitFor(() => expect(address()).toBe('/trash'))
  })

  it('leaves a folder that is gone from the trash', async () => {
    daemon({ answer: ({ url }) => (url.startsWith('/api/v1/vault/trash?in=') ? json({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404) : undefined) })
    renderAt('/trash?in=col_gone', <StudioRoutes />, createStudioQueryClient())
    await waitFor(() => expect(address()).toBe('/trash'))
  })
})

describe('looking at something in the trash', () => {
  const look = async (id = 'harbour') => {
    fireEvent.click(tile(id))
    press(' ')
    return screen.findByTestId('asset-lightbox')
  }

  it('opens with Space, steps through the trash, and the panel describes what is seen', async () => {
    await trash()
    await look()
    expect(screen.getByTestId('lightbox-name')).toHaveTextContent('Harbour')
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await waitFor(() => expect(screen.getByTestId('lightbox-name')).toHaveTextContent('Lake'))
    expect(panel().getByRole('heading', { name: 'Lake' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: ' ' })
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())
    expect(panel().getByRole('heading', { name: 'Lake' })).toBeInTheDocument()
  })

  it('shows no details of its own, and nothing to share, rate or mark', async () => {
    const server = await trash()
    await look()
    expect(screen.queryByTestId('lightbox-inspector-rail')).toBeNull()
    expect(screen.queryByTestId('asset-inspector-details')).toBeNull()
    expect(screen.getByTestId('trash-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('lightbox-qa')).toBeNull()
    expect(screen.queryByTestId('image-region-mode-btn')).toBeNull()

    fireEvent.click(screen.getByTestId('lightbox-more'))
    const offered = within(screen.getByTestId('lightbox-more-menu')).getAllByRole('menuitem').map((item) => item.textContent)
    expect(offered).toEqual(['Copy', 'Download original'])

    fireEvent.keyDown(window, { key: '5' })
    fireEvent.keyDown(window, { key: 'r' })
    await settle()
    expect(server.writes()).toEqual([])
    expect(server.calls.filter((call) => call.url.includes('/regions'))).toEqual([])
  })

  it('offers Quick Look for one file from its menu, and not for two', async () => {
    await trash()
    fireEvent.contextMenu(tile('lake'))
    fireEvent.click(within(screen.getByTestId('trash-item-menu')).getByRole('menuitem', { name: /Quick Look/ }))
    expect(await screen.findByTestId('asset-lightbox')).toHaveAccessibleName('Lake')
    fireEvent.click(screen.getByTestId('lightbox-close'))
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())

    fireEvent.click(tile('harbour'), { metaKey: true })
    fireEvent.contextMenu(tile('harbour'))
    expect(within(screen.getByTestId('trash-item-menu')).getByRole('menuitem', { name: /Quick Look/ })).toBeDisabled()
  })
})

describe('the trash and time', () => {
  it('clears itself after as many days as are chosen', async () => {
    const server = await trash()
    fireEvent.click(screen.getByRole('button', { name: 'Clear by itself: Never' }))
    fireEvent.click(within(screen.getByTestId('trash-clear-menu')).getByTestId('context-menu-item-30'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear by itself: After 30 days' })).toBeInTheDocument())
    expect(sent(server)).toEqual([['PUT', '/api/v1/vault/trash/settings', { auto_clear_days: 30 }]])
  })

  it('says that it is empty, and offers nothing to do about it', async () => {
    await trash({ empty: true })
    expect(screen.getByTestId('trash-nothing')).toHaveTextContent('The trash is empty')
    expect(screen.queryByTestId('trash-empty-all')).toBeNull()
    expect(screen.queryByTestId('trash-restore-all')).toBeNull()
  })
})
