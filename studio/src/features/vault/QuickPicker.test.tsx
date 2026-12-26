import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { asset, daemon, folder, json, renderAt, type Call } from '../../test/library'
import { useFolderTree } from './folders/folderStore'

const tags = (...labels: string[]) => labels.map((value) => ({ ns: 'tag', value }))
const ASSETS = [
  asset('ast_1', { title: 'Harbour', collection_ids: ['col_brand', 'col_posters'], tags: tags('coast') }),
  asset('ast_2', { title: 'Lake', collection_ids: ['col_brand'], tags: tags('coast', 'blue') }),
  asset('ast_3', { title: 'Guide', tags: [{ ns: 'lang', value: 'en' }] }),
]
const TAGS = [['tag', 'coast', 2], ['tag', 'blue', 1], ['lang', 'en', 9], ['tag', 'dusk', 5]].map(([ns, value, count]) => ({ key: `${ns}:${value}`, ns, value, count }))

async function library({ readonly = false } = {}) {
  const server = daemon({
    assets: ASSETS,
    folders: [folder('col_brand', 'Brand'), folder('col_posters', 'Posters'), folder('col_sound', 'Sound')],
    answer: ({ url, method, body }: Call) => {
      if (url === '/api/v1/auth/status' && readonly) return json({ auth_required: false, authenticated: true, readonly_mode: true })
      if (url.startsWith('/api/v1/tags')) return json({ items: TAGS, groups: [], untagged_count: 0 })
      if (url === '/api/v1/vault/assets:batch') return json({ updated: body.asset_ids.length, deleted: 0, change_id: 'chg_pick' })
      if (url === '/api/v1/vault/collections' && method === 'POST') return json(folder('col_made', body.name), 201)
      return undefined
    },
  })
  renderAt('/library', <StudioRoutes />, createStudioQueryClient())
  await screen.findByTestId('asset-tile-ast_1')
  if (readonly) await waitFor(() => expect(screen.queryByTestId('left-rail-new-folder')).toBeNull())
  return server
}

const tile = (id: string) => within(screen.getByTestId(`asset-tile-${id}`)).getByRole('button', { name: new RegExp(`^(Harbour|Lake|Guide),`) })
const tick = (...titles: string[]) => titles.forEach((title) => fireEvent.click(screen.getByRole('button', { name: `Select ${title}` })))
const pick = (id: string) => { fireEvent.click(screen.getByTestId(`asset-tile-${id}`)); tile(id).focus() }
const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })
const sent = (server: Awaited<ReturnType<typeof library>>) => server.writes().map((w) => w.body)

const folders = () => screen.queryByTestId('quick-folder-picker')
const tagList = () => screen.queryByTestId('quick-tag-picker')
const option = (name: RegExp) => screen.findByRole('option', { name })
const type = (text: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value: text } })
const enter = () => fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useUndoStore.getState().clear()
  useFolderTree.setState({ open: {}, marked: [], editing: null, recent: [] })
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], viewMode: 'justified', inspectorOpen: false, rightDrawerMode: 'collapsed', agentDocked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [] }) })

describe('F files and T tags', () => {
  it('opens the folders for the one the keys are on, and Return files it there', async () => {
    const server = await library()
    pick('ast_3')
    press('f')
    expect(screen.getByRole('combobox', { name: 'Put in a folder' })).toHaveFocus()
    await option(/^Sound/)
    type('sou')
    enter()
    await waitFor(() => expect(sent(server)).toEqual([{ asset_ids: ['ast_3'], add_collection_id: 'col_sound' }]))
    expect(folders()).toBeNull()
  })

  it('says where the ticked ones lie: a press files the rest there, or takes all out of a folder they share', async () => {
    const server = await library()
    tick('Harbour', 'Lake')
    press('f')
    expect(await option(/^Brand/)).toHaveAttribute('aria-selected', 'true')
    // The words for whoever cannot see the mark. jsdom puts no space between the two.
    expect(screen.getByRole('option', { name: /^Posters/ })).toHaveAccessibleName(/^Posters ?some have it$/)
    expect(screen.getByRole('option', { name: /^Sound/ })).toHaveAccessibleName('Sound')

    fireEvent.click(screen.getByRole('option', { name: /^Posters/ }))
    await waitFor(() => expect(sent(server)).toEqual([{ asset_ids: ['ast_1', 'ast_2'], add_collection_id: 'col_posters' }]))
    press('f')
    fireEvent.click(await option(/^Brand/))
    await waitFor(() => expect(sent(server).at(-1)).toEqual({ asset_ids: ['ast_1', 'ast_2'], remove_collection_id: 'col_brand' }))
  })

  it('makes a folder from a name that matches none, and files them there', async () => {
    const server = await library()
    tick('Harbour', 'Guide')
    press('f')
    await option(/^Brand/)
    type('Tides')
    fireEvent.click(screen.getByRole('option', { name: 'New “Tides”' }))
    await waitFor(() => expect(sent(server)).toEqual([{ name: 'Tides', kind: 'folder' }, { asset_ids: ['ast_1', 'ast_3'], add_collection_id: 'col_made' }]))
  })

  it('tags all that is ticked, one tag after another, and takes off one that they all have', async () => {
    const server = await library()
    tick('Harbour', 'Lake')
    press('t')
    expect(screen.getByRole('combobox', { name: 'Add tags' })).toHaveFocus()
    expect(await option(/^coast/)).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('option', { name: /^blue/ })).toHaveAccessibleName(/some have it/)

    fireEvent.click(screen.getByRole('option', { name: /^dusk/ }))
    await waitFor(() => expect(sent(server)).toEqual([{ asset_ids: ['ast_1', 'ast_2'], add_tags: ['dusk'] }]))
    // The list stays for the next one.
    fireEvent.click(screen.getByRole('option', { name: /^coast/ }))
    await waitFor(() => expect(sent(server).at(-1)).toEqual({ asset_ids: ['ast_1', 'ast_2'], remove_tags: ['coast'] }))
    type('tide line')
    enter()
    await waitFor(() => expect(sent(server).at(-1)).toEqual({ asset_ids: ['ast_1', 'ast_2'], add_tags: ['tide line'] }))
    expect(tagList()).toBeInTheDocument()
  })

  it('lists the tags by use and leaves out what Weft set by itself', async () => {
    await library()
    pick('ast_3')
    press('t')
    await option(/^dusk/)
    // Each with how many carry it.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['dusk5', 'coast2', 'blue1'])
  })

  it('opens the same lists from the menu under the pointer', async () => {
    await library()
    for (const [entry, list] of [['folder', folders], ['tag', tagList]] as const) {
      fireEvent.contextMenu(screen.getByTestId('asset-tile-ast_2'))
      fireEvent.click(screen.getByTestId(`context-menu-item-${entry}`))
      await waitFor(() => expect(list()).toBeInTheDocument())
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
      expect(list()).toBeNull()
    }
  })

  it('closes with Escape and gives the keyboard back to the picture', async () => {
    const server = await library()
    pick('ast_2')
    press('t')
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
    expect(tagList()).toBeNull()
    expect(tile('ast_2')).toHaveFocus()
    expect(server.writes()).toEqual([])
  })

  it('leaves the letters alone where they are typed, with ⌘ or ⇧ held, and while something is looked at', async () => {
    await library()
    pick('ast_1')
    const search = screen.getByTestId('sooty-query-input')
    for (const key of ['f', 't']) {
      fireEvent.keyDown(search, { key })
      for (const more of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }]) press(key, more)
    }
    expect(folders()).toBeNull()
    expect(tagList()).toBeNull()

    fireEvent.doubleClick(screen.getByTestId('asset-tile-ast_1'))
    await screen.findByTestId('asset-lightbox')
    press('f')
    press('t')
    expect(folders()).toBeNull()
    expect(tagList()).toBeNull()
  })

  it('does nothing when nothing is picked, or when the library can only be read', async () => {
    await library()
    press('f')
    press('t')
    expect(folders()).toBeNull()
    expect(tagList()).toBeNull()
    cleanup()
    vi.restoreAllMocks()

    await library({ readonly: true })
    pick('ast_1')
    press('f')
    press('t')
    expect(folders()).toBeNull()
    expect(tagList()).toBeNull()
  })
})
