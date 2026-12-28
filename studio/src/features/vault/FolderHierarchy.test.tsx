import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionDTO } from '../../api/types.gen'
import { StudioRoutes } from '../../app/AppRoutes'
import { LeftRail } from '../../app/LeftRail'
import { PlaceTitle } from '../../app/PlaceTitle'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { asset, daemon, folder, json, renderAt, type Call } from '../../test/library'
import { useDragSession } from './dragSession'
import {
  buildFolderPathOptions,
  buildFolderTree,
  canReparentFolder,
  getDescendantIds,
  getFolderAncestors,
} from './folderTree'

const NOW = '2026-12-17T00:00:00Z'

const SAMPLE_FOLDERS: CollectionDTO[] = [
  { id: 'col_root', kind: 'folder', name: 'Brand Assets', item_count: 2, revision: 1, created_at: NOW, updated_at: NOW },
  {
    id: 'col_child',
    kind: 'folder',
    name: 'Motion Refs',
    parent_id: 'col_root',
    item_count: 3,
    items: [{ asset_id: 'ast_1', position: 0 }],
    revision: 1,
    created_at: NOW,
    updated_at: NOW,
  },
  { id: 'col_grand', kind: 'folder', name: 'Micro Loops', parent_id: 'col_child', item_count: 1, revision: 1, created_at: NOW, updated_at: NOW },
  { id: 'col_other', kind: 'folder', name: 'Sound Kit', item_count: 4, revision: 1, created_at: NOW, updated_at: NOW },
]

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

/** Starts to drag, and waits until the page knows what is in the air. */
async function pickUp(source: Element) {
  const dataTransfer = transfer()
  fireEvent.dragStart(source, { dataTransfer })
  await waitFor(() => expect(useDragSession.getState().now).not.toBeNull())
  return dataTransfer
}

const address = () => screen.getByTestId('address').textContent

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useDragSession.setState({ now: null })
  useUndoStore.getState().clear()
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], viewMode: 'justified', inspectorOpen: false, rightDrawerMode: 'collapsed', agentDocked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('folders: the tree behind them', () => {
  it('builds a nested folder forest, breadcrumb trail, and blocks cyclic reparenting', () => {
    const forest = buildFolderTree(SAMPLE_FOLDERS)
    expect(forest).toHaveLength(2)
    expect(forest[0]!.folder.id).toBe('col_root')
    expect(forest[0]!.recursiveCount).toBe(6)
    expect(forest[0]!.subfolderCount).toBe(2)

    const trail = getFolderAncestors(SAMPLE_FOLDERS, 'col_grand')
    expect(trail.map((c) => c.id)).toEqual(['col_root', 'col_child', 'col_grand'])

    expect(Array.from(getDescendantIds(SAMPLE_FOLDERS, 'col_root'))).toEqual(
      expect.arrayContaining(['col_root', 'col_child', 'col_grand']),
    )

    // Cycle & no-op checks
    expect(canReparentFolder(SAMPLE_FOLDERS, 'col_root', 'col_grand')).toBe(false)
    expect(canReparentFolder(SAMPLE_FOLDERS, 'col_root', 'col_root')).toBe(false)
    expect(canReparentFolder(SAMPLE_FOLDERS, 'col_root', '')).toBe(false) // already root
    expect(canReparentFolder(SAMPLE_FOLDERS, 'col_grand', '')).toBe(true)
    expect(canReparentFolder(SAMPLE_FOLDERS, 'col_other', 'col_child')).toBe(true)

    const optionsExcludingRootSubtree = buildFolderPathOptions(SAMPLE_FOLDERS, 'col_root')
    expect(optionsExcludingRootSubtree.map((o) => o.value)).toEqual(['col_other'])
  })
})

describe('the way down to a folder, in the title of the window', () => {
  const show = () => renderAt('/library?folder=col_grand', <><PlaceTitle url={{ folder: 'col_grand' }} fallback="All" /><LeftRail /></>)

  it('names every folder above, and each step goes there', async () => {
    daemon({ folders: SAMPLE_FOLDERS })
    show()
    const title = await screen.findByTestId('place-title')
    expect(within(title).getByTestId('place-menu')).toHaveTextContent('Micro Loops')
    expect(within(title).getAllByRole('button').map((b) => b.textContent)).toEqual(['All', 'Brand Assets', 'Motion Refs', 'Micro Loops'])
    fireEvent.click(within(title).getByRole('button', { name: 'Motion Refs' }))
    expect(address()).toBe('/library?folder=col_child')
  })

  it('takes a folder that is dropped on a step, and moves it there', async () => {
    const api = daemon({ folders: SAMPLE_FOLDERS, answer: ({ url }) => (url === '/api/v1/vault/collections:move' ? json({ items: [], change_id: 'chg_move' }) : undefined) })
    show()
    await screen.findByTestId('place-title')
    const dataTransfer = await pickUp(screen.getByTestId('left-rail-folder-col_other'))
    const step = screen.getByTestId('place-step-col_child')
    expect(fireEvent.dragOver(step, { dataTransfer })).toBe(false)
    fireEvent.drop(step, { dataTransfer })
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/collections:move', body: { ids: ['col_other'], parent_id: 'col_child' } }]))
  })

  it('makes a folder inside this one from its menu, named right in the tree', async () => {
    const made = folder('col_new', 'Loops', { parent_id: 'col_grand' })
    const api = daemon({ folders: SAMPLE_FOLDERS, answer: ({ url, method }) => (url === '/api/v1/vault/collections' && method === 'POST' ? json(made, 201) : undefined) })
    show()
    fireEvent.click(await screen.findByTestId('place-menu'))
    fireEvent.click(within(screen.getByTestId('place-menu-items')).getByRole('menuitem', { name: 'New folder inside' }))
    const field = await screen.findByTestId('folder-name-field')
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: 'Loops' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/collections', body: { name: 'Loops', kind: 'folder', parent_id: 'col_grand' } }]))
  })
})

describe('the folder on screen', () => {
  const library = (at: string, options: Parameters<typeof daemon>[0]) => {
    const api = daemon(options)
    renderAt(at, <StudioRoutes />, createStudioQueryClient())
    return api
  }

  it('shows the folders inside as pockets, and opens one with a press', async () => {
    library('/library?folder=col_root', { folders: SAMPLE_FOLDERS, assets: [asset('ast_1', { collection_ids: ['col_root'] })] })
    const pocket = await screen.findByTestId('folder-card-col_child')
    expect(pocket).toHaveAccessibleName('Folder Motion Refs, 3 items · 1 folder')
    expect(screen.queryByTestId('folder-card-col_other')).toBeNull()
    fireEvent.click(pocket)
    expect(address()).toBe('/library?folder=col_child')
  })

  it('says that a folder is empty and offers to import, and says when the folder is not there', async () => {
    library('/library?folder=col_other', { folders: SAMPLE_FOLDERS })
    const empty = await screen.findByTestId('folder-empty-state')
    expect(empty).toHaveTextContent('This folder is still empty')
    expect(within(empty).getByRole('button', { name: 'Import files' })).toBeInTheDocument()
    cleanup()
    vi.restoreAllMocks()

    library('/library?folder=col_gone', { folders: SAMPLE_FOLDERS })
    fireEvent.click(within(await screen.findByTestId('folder-not-found')).getByRole('button', { name: 'Back to the library' }))
    expect(address()).toBe('/library')
  })

  const throwAway = async (answer: (call: Call) => Response | undefined) => {
    library('/library?folder=col_other', { folders: SAMPLE_FOLDERS, answer })
    fireEvent.click(await screen.findByTestId('place-menu'))
    fireEvent.click(within(screen.getByTestId('place-menu-items')).getByRole('menuitem', { name: /Move to the trash/ }))
    fireEvent.click(within(await screen.findByTestId('trash-folder-question')).getByRole('button', { name: 'Only the folder, keep the items' }))
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)?.title).toBe('Moved “Sound Kit” to the trash'))
    return useUIStore.getState().toasts.at(-1)!
  }
  const trashed = (change_id?: string) => ({ url, method }: Call) =>
    (url === '/api/v1/vault/trash' && method === 'POST' ? json({ change_id, asset_ids: [], folder_ids: ['col_other'], kept_assets: 0 }) : undefined)

  it('offers to take a thrown-away folder back when the server kept the change', async () => {
    const toast = await throwAway(trashed('chg_folder'))
    expect(toast.action?.label).toBe('Undo')
    expect(useUndoStore.getState().past.map((step) => step.serverChangeId)).toEqual(['chg_folder'])
  })

  it('offers no undo when the server kept no change', async () => {
    const toast = await throwAway(trashed(undefined))
    expect(toast.action).toBeUndefined()
    expect(useUndoStore.getState().past).toHaveLength(0)
  })

  it('files a drop on a pocket as one step, and takes it back with the same', async () => {
    const api = library('/library?folder=col_root', {
      folders: SAMPLE_FOLDERS,
      assets: [asset('ast_1', { collection_ids: ['col_root'] })],
      answer: ({ url }) => (url === '/api/v1/vault/assets:batch' ? json({ updated: 1, deleted: 0, change_id: 'chg_filed' })
        : url.startsWith('/api/v1/changes:') ? json({ change_id: 'chg_filed', restored_count: 1 }) : undefined),
    })
    const tile = await screen.findByTestId('asset-tile-ast_1')
    const dataTransfer = await pickUp(tile)
    fireEvent.drop(screen.getByTestId('folder-card-col_child'), { dataTransfer })
    // From one folder to another is a move.
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/assets:batch', body: { asset_ids: ['ast_1'], add_collection_id: 'col_child', remove_collection_id: 'col_root' } }]))
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    await act(() => useUndoStore.getState().undo())
    expect(api.writes().at(-1)).toMatchObject({ url: '/api/v1/changes:undo', body: { change_id: 'chg_filed' } })
  })

  it('says that filing did not work, and records nothing to take back', async () => {
    library('/library?folder=col_root', {
      folders: SAMPLE_FOLDERS,
      assets: [asset('ast_1', { collection_ids: ['col_root'] })],
      answer: ({ url }) => (url === '/api/v1/vault/assets:batch' ? json({ error: { code: 'NOT_FOUND', message: 'folder not found' } }, 404) : undefined),
    })
    const dataTransfer = await pickUp(await screen.findByTestId('asset-tile-ast_1'))
    fireEvent.drop(screen.getByTestId('folder-card-col_child'), { dataTransfer })
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)).toMatchObject({ tone: 'error' }))
    expect(useUndoStore.getState().past).toHaveLength(0)
  })
})
