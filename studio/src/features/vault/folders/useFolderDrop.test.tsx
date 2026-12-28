import { cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../../app/AppRoutes'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { useUndoStore } from '../../../state/undoStore'
import { asset, daemon, folder, json, renderAt, type Call } from '../../../test/library'
import { useDragSession } from '../dragSession'
import { useFolderTree } from './folderStore'

const FOLDERS = [
  folder('col_brand', 'Brand', { position: 1024, item_count: 2, deep_count: 2 }),
  folder('col_logos', 'Logos', { parent_id: 'col_brand', position: 1024 }),
  folder('col_poster', 'Poster', { position: 2048 }),
  folder('col_sound', 'Sound', { position: 3072 }),
  folder('col_sketch', 'Sketches', { position: 4096 }),
]
const ASSETS = [asset('ast_1', { title: 'Harbour', collection_ids: ['col_brand'] }), asset('ast_2', { title: 'Lake', collection_ids: ['col_brand'] })]

async function library(at = '/library?folder=col_brand', { readonly = false } = {}) {
  const server = daemon({
    assets: ASSETS,
    folders: FOLDERS,
    answer: ({ url, body }: Call) => {
      if (url === '/api/v1/auth/status' && readonly) return json({ auth_required: false, authenticated: true, readonly_mode: true })
      if (url === '/api/v1/vault/assets:batch') return json({ updated: body.asset_ids.length, deleted: 0, change_id: 'chg_filed' })
      if (url === '/api/v1/vault/collections:move') return json({ items: [], change_id: 'chg_move' })
      return undefined
    },
  })
  renderAt(at, <StudioRoutes />, createStudioQueryClient())
  await screen.findByTestId('asset-tile-ast_1')
  await screen.findByTestId('left-rail-folder-col_poster')
  if (readonly) await waitFor(() => expect(screen.queryByTestId('left-rail-new-folder')).toBeNull())
  return server
}

const row = (name: string) => screen.getByTestId(`left-rail-folder-col_${name}`)
const shown = () => within(screen.getByRole('tree', { name: 'Folders' })).getAllByRole('treeitem').map((item) => item.dataset.testid!.replace('left-rail-folder-col_', ''))
const said = () => useUIStore.getState().toasts.at(-1)?.title

/** What a browser hands to the handlers of a drag. */
function transfer() {
  const data = new Map<string, string>()
  return {
    get types() { return [...data.keys()] },
    effectAllowed: 'none', dropEffect: 'none',
    setData: (type: string, value: string) => { data.set(type, value) },
    getData: (type: string) => data.get(type) ?? '',
    setDragImage: () => {},
  }
}

/** Starts to drag, and waits until the side bar knows what is in the air. */
async function pickUp(source: Element) {
  const dataTransfer = transfer()
  fireEvent.dragStart(source, { dataTransfer })
  await waitFor(() => expect(useDragSession.getState().now).not.toBeNull())
  return dataTransfer
}

/** Holds or lets go over a place, `y` of the way down. True when the place takes it. */
function at(type: 'dragOver' | 'drop', target: Element, dataTransfer: ReturnType<typeof transfer>, { y = 0.5, altKey = false } = {}) {
  target.getBoundingClientRect = () => ({ top: 100, left: 0, width: 200, height: 40, right: 200, bottom: 140, x: 0, y: 100, toJSON: () => ({}) }) as DOMRect
  const event = createEvent[type](target, { dataTransfer })
  // jsdom has no DragEvent, so what a browser reports with one is put on by hand.
  Object.defineProperties(event, { clientY: { value: 100 + 40 * y }, altKey: { value: altKey } })
  return !fireEvent(target, event)
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useDragSession.setState({ now: null })
  useFolderTree.setState({ open: {}, marked: [], editing: null, recent: [] })
  useUndoStore.getState().clear()
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], viewMode: 'justified', inspectorOpen: false, rightDrawerMode: 'collapsed', agentDocked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('dropping files on a folder in the side bar', () => {
  it('moves them there from the folder on screen, and shows where they will land', async () => {
    const server = await library()
    const data = await pickUp(screen.getByTestId('asset-tile-ast_1'))
    expect(at('dragOver', row('poster'), data)).toBe(true)
    expect(data.dropEffect).toBe('move')
    expect(row('poster')).toHaveAttribute('data-spot', 'into')
    at('drop', row('poster'), data)
    await waitFor(() => expect(said()).toBe('Moved to “Poster”'))
    expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/assets:batch', body: { asset_ids: ['ast_1'], add_collection_id: 'col_poster', remove_collection_id: 'col_brand' } }])
  })

  it('leaves them in the folder they were in too when ⌥ is held', async () => {
    const server = await library()
    const data = await pickUp(screen.getByTestId('asset-tile-ast_1'))
    at('dragOver', row('poster'), data, { altKey: true })
    expect(data.dropEffect).toBe('copy')
    at('drop', row('poster'), data, { altKey: true })
    await waitFor(() => expect(said()).toBe('Added to “Poster”'))
    expect(server.writes().map((w) => w.body)).toEqual([{ asset_ids: ['ast_1'], add_collection_id: 'col_poster' }])
  })

  it('only adds what is dragged from all assets', async () => {
    const server = await library('/library')
    const data = await pickUp(screen.getByTestId('asset-tile-ast_1'))
    at('dragOver', row('poster'), data)
    expect(data.dropEffect).toBe('copy')
    at('drop', row('poster'), data)
    await waitFor(() => expect(said()).toBe('Added to “Poster”'))
    expect(server.writes().map((w) => w.body)).toEqual([{ asset_ids: ['ast_1'], add_collection_id: 'col_poster' }])
  })

  it('takes all the ticked ones along', async () => {
    const server = await library()
    for (const title of ['Harbour', 'Lake']) fireEvent.click(screen.getByRole('button', { name: `Select ${title}` }))
    const data = await pickUp(screen.getByTestId('asset-tile-ast_2'))
    at('drop', row('sound'), data)
    await waitFor(() => expect(said()).toBe('Moved to “Sound” · 2 items'))
    expect(server.writes().map((w) => w.body)).toEqual([{ asset_ids: ['ast_1', 'ast_2'], add_collection_id: 'col_sound', remove_collection_id: 'col_brand' }])
  })

  it('opens a closed folder that they are held over, and not one they only pass', async () => {
    await library('/library')
    const data = await pickUp(screen.getByTestId('asset-tile-ast_1'))
    at('dragOver', row('brand'), data)
    fireEvent.dragLeave(row('brand'), { dataTransfer: data })
    await new Promise((done) => setTimeout(done, 750))
    expect(shown()).not.toContain('logos')

    at('dragOver', row('brand'), data)
    await waitFor(() => expect(shown()).toContain('logos'), { timeout: 2000 })
  })

  it('takes nothing when the library can only be read', async () => {
    const server = await library('/library', { readonly: true })
    const data = await pickUp(screen.getByTestId('asset-tile-ast_1'))
    expect(at('dragOver', row('poster'), data)).toBe(false)
    expect(row('poster')).not.toHaveAttribute('data-spot')
    at('drop', row('poster'), data)
    await new Promise((done) => setTimeout(done, 20))
    expect(server.writes()).toEqual([])
  })
})

describe('dragging a folder among the folders', () => {
  const moves = (server: ReturnType<typeof daemon>) => server.writes().map((w) => w.body)

  it('puts it inside the one it is dropped on the middle of', async () => {
    const server = await library()
    const data = await pickUp(row('sound'))
    expect(at('dragOver', row('poster'), data)).toBe(true)
    expect(data.dropEffect).toBe('move')
    expect(row('poster')).toHaveAttribute('data-spot', 'into')
    at('drop', row('poster'), data)
    await waitFor(() => expect(moves(server)).toEqual([{ ids: ['col_sound'], parent_id: 'col_poster' }]))
  })

  it.each([
    ['upper', 0.1, 'before', 'col_poster'],
    ['lower', 0.9, 'after', 'col_sketch'],
  ])('puts it beside the one it is dropped on the %s edge of', async (_edge, y, spot, before_id) => {
    const server = await library()
    // Onto the folder before it in the list: in front of it, or right behind it where it already is.
    const data = await pickUp(row('sound'))
    at('dragOver', row('poster'), data, { y })
    expect(row('poster')).toHaveAttribute('data-spot', spot)
    at('drop', row('poster'), data, { y })
    await waitFor(() => expect(moves(server)).toEqual([{ ids: ['col_sound'], parent_id: '', before_id }]))
  })

  it('puts marked folders behind the last one that stays where it is', async () => {
    const server = await library()
    // ⌘ takes the folder on screen along, so that one is unmarked again.
    fireEvent.click(row('sound'), { metaKey: true })
    fireEvent.click(row('sketch'), { metaKey: true })
    fireEvent.click(row('brand'), { metaKey: true })
    const data = await pickUp(row('sound'))
    at('drop', row('poster'), data, { y: 0.9 })
    // Both already follow it, and nothing else does: they go to the end of the list.
    await waitFor(() => expect(moves(server)).toEqual([{ ids: ['col_sound', 'col_sketch'], parent_id: '' }]))
  })

  it('never puts a folder inside itself', async () => {
    const server = await library()
    fireEvent.click(screen.getByTestId('left-rail-folder-toggle-col_brand'))
    const data = await pickUp(row('brand'))
    for (const y of [0.1, 0.5, 0.9]) expect(at('dragOver', row('logos'), data, { y })).toBe(false)
    expect(at('dragOver', row('brand'), data)).toBe(false)
    at('drop', row('logos'), data)
    await new Promise((done) => setTimeout(done, 20))
    expect(server.writes()).toEqual([])
  })

  it('puts it into a folder on the screen wherever on that pocket it is let go', async () => {
    const server = await library()
    const data = await pickUp(row('sound'))
    const pocket = screen.getByTestId('folder-card-col_logos')
    for (const y of [0.1, 0.9]) {
      expect(at('dragOver', pocket, data, { y })).toBe(true)
      expect(pocket).toHaveAttribute('data-over')
    }
    at('drop', pocket, data, { y: 0.1 })
    await waitFor(() => expect(moves(server)).toEqual([{ ids: ['col_sound'], parent_id: 'col_logos' }]))
  })
})
