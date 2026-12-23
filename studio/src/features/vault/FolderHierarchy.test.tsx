import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionDTO } from '../../api/types.gen'
import { LeftRailFolderTree } from '../../app/LeftRailFolderTree'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { AssetInspectorTags } from './AssetInspectorTags'
import {
  buildFolderPathOptions,
  buildFolderTree,
  canReparentFolder,
  getDescendantIds,
  getFolderAncestors,
} from './folderTree'
import { LibraryFolderHeader } from './LibraryFolderHeader'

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

describe('Folder hierarchy helpers & explorer UI', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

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

  it('renders collapsible nested LeftRailFolderTree and triggers subfolder creation & move', () => {
    const onSelect = vi.fn()
    const onCreateSub = vi.fn()
    const onMove = vi.fn()

    render(
      <LeftRailFolderTree
        folders={SAMPLE_FOLDERS}
        activeFolderId="col_grand"
        isLibrary
        daemonReadonly={false}
        onSelectFolder={onSelect}
        onCreateSubfolder={onCreateSub}
        onOpenContextMenu={vi.fn()}
        onFolderDrop={vi.fn()}
        onFolderMove={onMove}
      />,
    )

    // Ancestors of activeFolderId ("col_grand") auto-expand so child & grandchild are visible
    expect(screen.getByTestId('left-rail-folder-col_root')).toBeInTheDocument()
    expect(screen.getByTestId('left-rail-folder-col_child')).toBeInTheDocument()
    expect(screen.getByTestId('left-rail-folder-col_grand')).toBeInTheDocument()

    // Inline + creates subfolder under col_child
    fireEvent.click(screen.getByTestId('left-rail-folder-add-col_child'))
    expect(onCreateSub).toHaveBeenCalledWith('col_child')

    // Drag col_other onto col_child triggers onFolderMove('col_other', 'col_child')
    const dataStore = new Map<string, string>()
    const dt = {
      types: ['application/x-weft-folder-id'],
      effectAllowed: 'move',
      dropEffect: 'move',
      setData: (k: string, v: string) => dataStore.set(k, v),
      getData: (k: string) => dataStore.get(k) ?? '',
    }
    fireEvent.dragStart(screen.getByTestId('left-rail-folder-col_other'), { dataTransfer: dt })
    fireEvent.dragOver(screen.getByTestId('left-rail-folder-col_child'), { dataTransfer: dt })
    fireEvent.drop(screen.getByTestId('left-rail-folder-col_child'), { dataTransfer: dt })
    expect(onMove).toHaveBeenCalledWith('col_other', 'col_child')
  })

  it('renders breadcrumb, subfolder cards, and empty-directory panel in LibraryFolderHeader', () => {
    const qc = createStudioQueryClient()
    const onImport = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library?folder=col_root']}>
          <LibraryFolderHeader
            folderId="col_root"
            folders={SAMPLE_FOLDERS}
            directAssetCount={0}
            hasSearchQuery={false}
            readOnly={false}
            onImportHere={onImport}
            onMutated={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('library-folder-header')).toBeInTheDocument()
    expect(screen.getByTestId('folder-breadcrumb-root')).toBeInTheDocument()
    expect(screen.getByTestId('folder-breadcrumb-current')).toHaveTextContent('Brand Assets')
    expect(screen.getByTestId('folder-card-col_child')).toBeInTheDocument()
    expect(screen.getByTestId('folder-empty-state')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('folder-new-subfolder-btn'))
    expect(useUIStore.getState().smartFolderModal).toMatchObject({
      open: true,
      kind: 'folder',
      parentId: 'col_root',
    })
  })

  it('displays current folder chips in AssetInspectorTags and calls DELETE when removing', async () => {
    const calls: Array<{ url: string; method: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url.startsWith('/api/v1/vault/collections')) {
        if (method === 'DELETE') {
          return new Response(JSON.stringify({ removed: 'ast_1' }), { status: 200 })
        }
        return new Response(JSON.stringify({ items: SAMPLE_FOLDERS }), { status: 200 })
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AssetInspectorTags
            assetId="ast_1"
            collectionIds={['col_child']}
            tagLabels={[]}
            suggestedTags={[]}
            readOnly={false}
            busyAi={false}
            onUpdateTags={vi.fn().mockResolvedValue(true)}
            onAutoTag={vi.fn().mockResolvedValue(undefined)}
            onDismissSuggestion={vi.fn()}
            onApplyAllSuggestions={vi.fn().mockResolvedValue(undefined)}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const chip = await screen.findByTestId('inspector-folder-chip-col_child')
    expect(chip).toHaveTextContent('Brand Assets / Motion Refs')

    fireEvent.click(screen.getByTestId('inspector-folder-remove-col_child'))
    await waitFor(() => {
      expect(
        calls.some((c) => c.url === '/api/v1/vault/collections/col_child/items/ast_1' && c.method === 'DELETE'),
      ).toBe(true)
    })
  })
})

interface VaultCall {
  method: string
  url: string
  body?: Record<string, unknown>
}

/** A small daemon: it remembers who is in `col_child` and answers folder deletion with a change id. */
function installVault({ changeId, members = ['ast_1'], refuse }: { changeId?: string; members?: string[]; refuse?: string } = {}) {
  const held = new Set(members)
  const calls: VaultCall[] = []
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
    calls.push({ method, url, body })
    if (url === '/api/v1/vault/collections/col_root' && method === 'DELETE') {
      return json({ deleted: 'col_root', change_id: changeId })
    }
    if (url === '/api/v1/vault/collections/col_child' && method === 'GET') {
      return json({ ...SAMPLE_FOLDERS[1], items: [...held].map((asset_id, position) => ({ asset_id, position })) })
    }
    if (url === '/api/v1/vault/collections/col_child/items' && method === 'POST') {
      const assetId = String(body?.asset_id)
      if (assetId === refuse) return json({ error: { code: 'NOT_FOUND', message: 'asset not found' } }, 404)
      held.add(assetId)
      return json(SAMPLE_FOLDERS[1])
    }
    const item = url.match(/^\/api\/v1\/vault\/collections\/col_child\/items\/([^/]+)$/)
    if (item && method === 'DELETE') {
      if (!held.delete(item[1]!)) return json({ error: { code: 'NOT_FOUND', message: 'collection item not found' } }, 404)
      return json({ removed: item[1] })
    }
    if (url.startsWith('/api/v1/changes:')) return json({ change_id: changeId, restored_count: 1 })
    return json({ items: [] })
  })
  const writes = () => calls.filter((c) => c.method !== 'GET')
  return { held, calls, writes }
}

function renderHeader(folderId = 'col_root') {
  const qc = createStudioQueryClient()
  const invalidate = vi.spyOn(qc, 'invalidateQueries')
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/library?folder=${folderId}`]}>
        <LibraryFolderHeader
          folderId={folderId}
          folders={SAMPLE_FOLDERS}
          directAssetCount={0}
          hasSearchQuery={false}
          readOnly={false}
          onImportHere={vi.fn()}
          onMutated={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const refreshed = () => invalidate.mock.calls.map(([filters]) => filters?.queryKey)
  return { ...view, invalidate, refreshed }
}

function assetDrop(...ids: string[]) {
  const data: Record<string, string> = {
    'application/x-weft-asset-ids': JSON.stringify(ids),
    'application/x-weft-asset-id': ids[0]!,
  }
  return { dataTransfer: { types: Object.keys(data), getData: (type: string) => data[type] ?? '' } }
}

const deleteCurrentFolder = () => {
  // The first press arms the button, the second deletes.
  fireEvent.click(screen.getByTestId('folder-delete-btn'))
  fireEvent.click(screen.getByTestId('folder-delete-btn'))
}

const dropOnChild = (...ids: string[]) => fireEvent.drop(screen.getByTestId('folder-card-col_child'), assetDrop(...ids))
const toastTitles = (tone: string) => useUIStore.getState().toasts.filter((t) => t.tone === tone)

describe('Deleting a folder and filing into one can be undone', () => {
  beforeEach(() => {
    useUndoStore.getState().clear()
    useUIStore.setState({ toasts: [] })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('undoes and redoes a folder deletion through the daemon change log', async () => {
    const vault = installVault({ changeId: 'chg_folder' })
    const { refreshed, invalidate } = renderHeader()
    deleteCurrentFolder()
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    expect(useUndoStore.getState().past[0]!.serverChangeId).toBe('chg_folder')

    invalidate.mockClear()
    await useUndoStore.getState().undo()
    expect(vault.writes().at(-1)).toEqual({ method: 'POST', url: '/api/v1/changes:undo', body: { change_id: 'chg_folder' } })
    expect(refreshed()).toEqual(expect.arrayContaining([queryKeys.vaultCollectionsAll, queryKeys.vaultFacets, queryKeys.vaultAssetsAll]))

    await useUndoStore.getState().redo()
    expect(vault.writes().at(-1)).toEqual({ method: 'POST', url: '/api/v1/changes:redo', body: { change_id: 'chg_folder' } })
    // Nothing is recreated by name.
    expect(vault.writes().filter((c) => c.url === '/api/v1/vault/collections')).toHaveLength(0)
  })

  it('offers no undo when an older daemon returns no change id', async () => {
    const vault = installVault()
    renderHeader()
    deleteCurrentFolder()
    await waitFor(() => expect(toastTitles('success')).toHaveLength(1))
    expect(vault.writes().map((c) => c.method)).toEqual(['DELETE'])
    expect(useUndoStore.getState().past).toHaveLength(0)
  })

  it('files a drop as one step and undo removes only what the drop added', async () => {
    const vault = installVault({ members: ['ast_1'] })
    renderHeader()
    dropOnChild('ast_1', 'ast_2', 'ast_3')
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    // The member it already had is not added again, which would reset its position.
    expect(vault.writes().map((c) => c.body?.asset_id)).toEqual(['ast_2', 'ast_3'])
    expect([...vault.held]).toEqual(['ast_1', 'ast_2', 'ast_3'])

    await useUndoStore.getState().undo()
    expect([...vault.held]).toEqual(['ast_1'])
    await useUndoStore.getState().redo()
    expect([...vault.held]).toEqual(['ast_1', 'ast_2', 'ast_3'])
  })

  it('records nothing when the folder already holds everything dropped', async () => {
    const vault = installVault({ members: ['ast_1', 'ast_2'] })
    renderHeader()
    dropOnChild('ast_2', 'ast_1')
    await waitFor(() => expect(toastTitles('success')).toHaveLength(1))
    expect(vault.writes()).toHaveLength(0)
    expect(useUndoStore.getState().past).toHaveLength(0)
  })

  it('can still undo after one of the added assets was taken out by hand', async () => {
    const vault = installVault({ members: [] })
    renderHeader()
    dropOnChild('ast_2', 'ast_3')
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    vault.held.delete('ast_2')

    await useUndoStore.getState().undo()
    expect([...vault.held]).toEqual([])
    expect(useUndoStore.getState().past).toHaveLength(0)
  })

  it('keeps the assets that did land undoable when another one is refused', async () => {
    const vault = installVault({ members: ['ast_1'], refuse: 'ast_gone' })
    renderHeader()
    dropOnChild('ast_2', 'ast_gone')
    await waitFor(() => expect(toastTitles('error')).toHaveLength(1))
    expect(useUndoStore.getState().past).toHaveLength(1)

    await useUndoStore.getState().undo()
    expect([...vault.held]).toEqual(['ast_1'])
  })
})
