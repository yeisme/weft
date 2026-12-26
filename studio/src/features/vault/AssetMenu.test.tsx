import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { asset, blob, daemon, folder, json, renderAt, type Call } from '../../test/library'

const ASSETS = [
  asset('ast_1', { title: 'Harbour', rating: 2, collection_ids: ['col_brand'] }),
  asset('ast_2', { title: 'Lake', rating: 2, collection_ids: ['col_brand'] }),
  asset('ast_3', { title: 'Guide', source_url: 'https://weft.test/guide' }),
]

async function library({ at = '/library?folder=col_brand', readonly = false } = {}) {
  const server = daemon({
    assets: ASSETS,
    folders: [folder('col_brand', 'Brand', { item_count: 2 })],
    answer: ({ url, method, body }: Call) => {
      if (url === '/api/v1/auth/status' && readonly) return json({ auth_required: false, authenticated: true, readonly_mode: true })
      if (url === '/api/v1/vault/assets:batch') return json({ updated: body.asset_ids.length, deleted: 0, change_id: 'chg_batch' })
      if (url === '/api/v1/vault/trash' && method === 'POST') return json({ change_id: 'chg_trash', asset_ids: body.asset_ids, folder_ids: [], kept_assets: 0 })
      return undefined
    },
  })
  renderAt(at, <StudioRoutes />, createStudioQueryClient())
  await screen.findByTestId(at.includes('col_brand') ? 'asset-tile-ast_1' : 'asset-tile-ast_3')
  if (readonly) await waitFor(() => expect(screen.queryByTestId('left-rail-new-folder')).toBeNull())
  return server
}

const tick = (...titles: string[]) => titles.forEach((title) => fireEvent.click(screen.getByRole('button', { name: `Select ${title}` })))
const tile = (id: string) => screen.getByTestId(`asset-tile-${id}`)
const menuOn = (id: string) => {
  fireEvent.contextMenu(tile(id), { clientX: 40, clientY: 60 })
  return within(screen.getByTestId('asset-context-menu'))
}
const items = () => Array.from(screen.getByTestId('asset-context-menu').querySelectorAll('[data-testid^="context-menu-item-"]')).map((item) => item.getAttribute('data-testid')!.replace('context-menu-item-', ''))
const pressed = () => screen.queryAllByRole('button', { pressed: true, name: /^Select / }).map((button) => button.getAttribute('aria-label'))

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useUndoStore.getState().clear()
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], viewMode: 'justified', inspectorOpen: false, rightDrawerMode: 'collapsed', agentDocked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [] }) })

describe('the menu under the pointer', () => {
  it('offers everything that can be done with the one thing', async () => {
    await library({ at: '/library' })
    menuOn('ast_3')
    expect(items()).toEqual(['look', 'visit', 'folder', 'tag', 'rate', 'stage', 'copy', 'download', 'agent', 'canvas', 'watch', 'trash'])
    expect(screen.getByRole('menuitem', { name: /Move to the trash/ })).toBeInTheDocument()
  })

  it('takes a thing out of the folder on screen', async () => {
    const server = await library()
    fireEvent.click(menuOn('ast_1').getByRole('menuitem', { name: 'Take out of “Brand”' }))
    await waitFor(() => expect(server.writes()).toHaveLength(1))
    expect(server.writes()[0]).toMatchObject({ url: '/api/v1/vault/assets:batch', body: { asset_ids: ['ast_1'], remove_collection_id: 'col_brand' } })
  })

  it('is about all that is ticked, and leaves out what only one thing can do', async () => {
    await library()
    tick('Harbour', 'Lake')
    const menu = menuOn('ast_2')
    expect(items()).toEqual(['folder', 'tag', 'rate', 'copy', 'download', 'out', 'trash'])
    expect(menu.getByRole('menuitem', { name: /^Copy links/ })).toBeInTheDocument()
    expect(menu.getByRole('menuitem', { name: /Move 2 items to the trash/ })).toBeInTheDocument()
    expect(pressed()).toEqual(['Select Harbour', 'Select Lake'])
  })

  it('is about the one under the pointer when that one is not ticked, and the ticks go', async () => {
    await library({ at: '/library' })
    tick('Harbour', 'Lake')
    const menu = menuOn('ast_3')
    // Its keys stand beside the name.
    expect(menu.getByRole('menuitem', { name: /^Quick Look/ })).toBeInTheDocument()
    expect(menu.getByRole('menuitem', { name: /^Move to the trash/ })).toBeInTheDocument()
    expect(pressed()).toEqual([])
  })

  it.each([
    ['gives them all the same stars', (menu: ReturnType<typeof menuOn>) => menu.getByRole('button', { name: 'Rate 4 stars' }), '/api/v1/vault/assets:batch', { asset_ids: ['ast_1', 'ast_2'], rating: 4 }],
    ['takes them all out of the folder', (menu: ReturnType<typeof menuOn>) => menu.getByRole('menuitem', { name: 'Take out of “Brand”' }), '/api/v1/vault/assets:batch', { asset_ids: ['ast_1', 'ast_2'], remove_collection_id: 'col_brand' }],
    ['throws them all away in one step', (menu: ReturnType<typeof menuOn>) => menu.getByRole('menuitem', { name: /to the trash/ }), '/api/v1/vault/trash', { asset_ids: ['ast_1', 'ast_2'] }],
  ])('%s', async (_what, press, url, body) => {
    const server = await library()
    tick('Harbour', 'Lake')
    fireEvent.click(press(menuOn('ast_1')))
    await waitFor(() => expect(server.writes()).toHaveLength(1))
    expect(server.writes()[0]).toMatchObject({ method: 'POST', url, body })
    expect(screen.queryByTestId('asset-context-menu')).toBeNull()
  })

  it('copies a link for each of them, and downloads each', async () => {
    await library()
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const saved: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.getAttribute('href')!) })
    tick('Harbour', 'Lake')
    fireEvent.click(menuOn('ast_1').getByRole('menuitem', { name: /^Copy links/ }))
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)?.title).toBe('2 links copied'))
    expect(copy).toHaveBeenCalledWith('weft://asset/ast_1\nweft://asset/ast_2')

    fireEvent.click(menuOn('ast_1').getByRole('menuitem', { name: 'Download original' }))
    await waitFor(() => expect(saved).toEqual(['/api/v1/vault/assets/ast_1/content?variant=original&download=1', '/api/v1/vault/assets/ast_2/content?variant=original&download=1']), { timeout: 2000 })
  })

  describe('copying a note', () => {
    const note = asset('ast_note', { title: 'On white space', blob: blob({ mime: 'text/markdown', media_kind: 'document', format: 'md', has_text: true, size: 40 }) })
    const page = asset('ast_page', { title: 'Saved page', source_url: 'https://weft.test/page', blob: blob({ mime: 'text/markdown', media_kind: 'document', format: 'md', has_text: true, size: 40 }) })
    const open = async () => {
      daemon({ assets: [note, page], answer: ({ url }: Call) => (url.startsWith('/api/v1/vault/assets/ast_note/content') ? new Response('Leave it empty.') : undefined) })
      renderAt('/library', <StudioRoutes />, createStudioQueryClient())
      await screen.findByTestId('asset-tile-ast_note')
    }
    const said = () => useUIStore.getState().toasts.at(-1)?.title

    it('takes the words in a browser, and the address of a saved page', async () => {
      await open()
      const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
      fireEvent.click(menuOn('ast_note').getByRole('menuitem', { name: /^Copy/ }))
      await waitFor(() => expect(said()).toBe('Text copied'))
      expect(copy).toHaveBeenLastCalledWith('Leave it empty.')
      fireEvent.click(menuOn('ast_page').getByRole('menuitem', { name: /^Copy/ }))
      await waitFor(() => expect(said()).toBe('Link copied'))
      expect(copy).toHaveBeenLastCalledWith('https://weft.test/page')
    })

    it('takes the file in the desktop app, which offers the words beside it', async () => {
      await open()
      vi.spyOn(host, 'kind', 'get').mockReturnValue('mygo')
      const file = vi.spyOn(host, 'copyAsset').mockResolvedValue(undefined)
      const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
      fireEvent.click(menuOn('ast_note').getByTestId('context-menu-item-copy'))
      await waitFor(() => expect(said()).toBe('File copied'))
      expect(file).toHaveBeenCalledWith('ast_note')
      fireEvent.click(menuOn('ast_note').getByRole('menuitem', { name: 'Copy the text' }))
      await waitFor(() => expect(copy).toHaveBeenCalledWith('Leave it empty.'))
      menuOn('ast_page')
      expect(items()).not.toContain('copy-words')
    })
  })

  it('offers nothing that changes anything when the library can only be read', async () => {
    await library({ at: '/library', readonly: true })
    menuOn('ast_3')
    expect(items()).toEqual(['look', 'visit', 'copy', 'download', 'agent'])
  })
})
