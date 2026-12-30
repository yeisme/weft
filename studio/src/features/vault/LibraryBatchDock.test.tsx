import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { asset, daemon, folder, json, renderAt } from '../../test/library'
import { LibraryBatchDock } from './LibraryBatchDock'

const one = asset('one', { title: 'One' })
const two = asset('two', { title: 'Two' })
const api = () => daemon({
  folders: [folder('col_posters', 'Posters')],
  answer: ({ url }) => {
    if (url === '/api/v1/vault/assets:batch') return json({ updated: 2, deleted: 0, change_id: 'chg_batch' })
    if (url === '/api/v1/vault/trash') return json({ change_id: 'chg_trash', asset_ids: ['one', 'two'], folder_ids: [], kept_assets: 0 })
    return undefined
  },
})
const dock = (assets = [one], clear = vi.fn()) => {
  renderAt('/library', <LibraryBatchDock selectedAssets={assets} from={1} onClearSelection={clear} />)
  return clear
}

beforeEach(() => {
  setStudioLocale('en')
  useUndoStore.getState().clear()
  useUIStore.setState({ inspectorOpen: false, rightDrawerMode: 'collapsed', rightDrawerPeeking: false, inspectorTab: 'details', selectedAssetIds: [], selectedAssetId: null, toasts: [] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('what can be done with everything that is picked', () => {
  it('counts one in the singular and offers no comparison for it', () => {
    api()
    dock()
    expect(screen.getByTestId('batch-dock-count')).toHaveTextContent('1 selected')
    expect(screen.queryByRole('button', { name: 'Compare' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tag' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move to trash' })).toBeInTheDocument()
  })

  it('stays away until two are picked, unless the page asks for it earlier', () => {
    api()
    renderAt('/library', <LibraryBatchDock selectedAssets={[one]} onClearSelection={vi.fn()} />)
    expect(screen.queryByTestId('library-batch-dock')).toBeNull()
  })

  it.each([
    ['a new tag', 'Tag', { add_tags: ['swiss'] }],
    ['a folder', 'Folder', { add_collection_id: 'col_posters' }],
    ['a status', 'Status', { stage: 'building' }],
  ] as const)('gives all of them %s in one request that can be taken back', async (_what, button, change) => {
    const server = api()
    dock([one, two])
    fireEvent.click(screen.getByRole('button', { name: button }))
    if (button === 'Tag') {
      const field = screen.getByRole('combobox', { name: 'Add tags' })
      fireEvent.change(field, { target: { value: 'swiss' } })
      fireEvent.keyDown(field, { key: 'Enter' })
    } else if (button === 'Folder') fireEvent.click(await screen.findByRole('option', { name: 'Posters' }))
    else fireEvent.click(screen.getByRole('menuitem', { name: 'Building' }))
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/assets:batch', body: { asset_ids: ['one', 'two'], ...change } }]))
    await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
    expect(useUndoStore.getState().past[0]!.serverChangeId).toBe('chg_batch')
  })

  it('throws them away with one press, without a question, and offers to take it back', async () => {
    const server = api()
    useUIStore.setState({ selectedAssetIds: ['one', 'two'] })
    dock([one, two])
    fireEvent.click(screen.getByRole('button', { name: 'Move to trash' }))
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/trash', body: { asset_ids: ['one', 'two'] } }]))
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)).toMatchObject({ title: 'Moved 2 items to the trash', action: { label: 'Undo' } }))
    // What is gone is not picked any more.
    expect(useUIStore.getState().selectedAssetIds).toEqual([])
  })

  it('hands every picked one to the Agent and opens two of them side by side', () => {
    api()
    dock([one, two])
    fireEvent.click(screen.getByRole('button', { name: /Send 2 .*Agent/i }))
    expect(useUIStore.getState().agentContextPrompt).toBe('@[One](weft://asset/one) @[Two](weft://asset/two)')
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
    expect(useUIStore.getState().comparisonChoices?.map((choice) => choice.id)).toEqual(['one', 'two'])
  })

  it('lets Escape close an open list before it lets go of the selection', () => {
    api()
    const clear = dock()
    fireEvent.click(screen.getByRole('button', { name: 'Status' }))
    expect(screen.getByTestId('batch-dock-stage-popover')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('batch-dock-stage-popover')).not.toBeInTheDocument()
    expect(clear).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(clear).toHaveBeenCalledTimes(1)
  })

  it('keeps the selection while Quick Look is open', () => {
    api()
    const clear = dock()
    const look = document.createElement('div')
    look.dataset.testid = 'asset-lightbox'
    document.body.append(look)
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(clear).not.toHaveBeenCalled()
    look.remove()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(clear).toHaveBeenCalledTimes(1)
  })
})

it('keeps six controls on the phone and puts the remaining actions in More', () => {
  api()
  vi.stubGlobal('matchMedia', (media:string) => ({
    media, matches: media === '(max-width: 767px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
  } as unknown as MediaQueryList))
  dock([one, two])
  expect(screen.getByTestId('library-batch-dock').querySelectorAll('button')).toHaveLength(6)
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  expect(screen.getAllByRole('menuitem')).toHaveLength(4)
  expect(screen.getByRole('menuitem', { name: 'Compare' })).toBeVisible()
})
