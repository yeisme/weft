import { cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LeftRail } from '../../../app/LeftRail'
import { setStudioLocale } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { useUndoStore } from '../../../state/undoStore'
import { daemon, folder, json, renderAt, type Call } from '../../../test/library'
import { TrashQuestions } from '../trash/TrashQuestions'
import { useTrashQuestion } from '../trash/useTrashFolders'
import { useFolderTree } from './folderStore'

const FOLDERS = () => [
  folder('col_brand', 'Brand', { position: 1024 }),
  folder('col_logos', 'Logos', { parent_id: 'col_brand', position: 1024 }),
  folder('col_motion', 'Motion', { parent_id: 'col_brand', position: 2048 }),
  folder('col_poster', 'Poster', { position: 2048, item_count: 3, deep_count: 3 }),
  folder('col_sound', 'Sound', { position: 3072 }),
  folder('col_sketch', 'Sketches', { position: 4096 }),
]

/** The side bar with its folders, over a daemon that keeps what is made. */
async function sidebar(at = '/library') {
  const folders = FOLDERS()
  const server = daemon({
    folders,
    answer: ({ url, method, body }: Call) => {
      if (url === '/api/v1/vault/collections' && method === 'POST') {
        const made = folder('col_made', body.name, { parent_id: body.parent_id, position: 9000 })
        folders.push(made)
        return json(made, 201)
      }
      if (url.startsWith('/api/v1/vault/collections/') && method === 'PATCH') return json({ ...folders[0], ...body })
      if (url === '/api/v1/vault/trash' && method === 'POST') {
        for (const id of body.folder_ids as string[]) folders.splice(folders.findIndex((one) => one.id === id), 1)
        return json({ change_id: 'chg_trash', asset_ids: [], folder_ids: body.folder_ids, kept_assets: 0 })
      }
      return undefined
    },
  })
  renderAt(at, <><LeftRail /><TrashQuestions /></>)
  await screen.findByTestId('left-rail-folder-col_brand')
  return server
}

const row = (name: string) => screen.getByTestId(`left-rail-folder-col_${name}`)
const shown = () => screen.getAllByRole('treeitem').map((item) => item.dataset.testid!.replace('left-rail-folder-col_', ''))
const address = () => screen.getByTestId('address').textContent
const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })
/** A key at a moment of its own, for what is typed in one go and what after a pause. */
const typeAt = (key: string, at: number) => {
  const event = createEvent.keyDown(document.activeElement!, { key })
  Object.defineProperty(event, 'timeStamp', { value: at })
  fireEvent(document.activeElement!, event)
}
const marked = () => screen.getAllByRole('treeitem').filter((item) => item.hasAttribute('data-marked')).map((item) => item.dataset.testid!.replace('left-rail-folder-col_', ''))

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useFolderTree.setState({ open: {}, marked: [], editing: null, recent: [] })
  useTrashQuestion.setState({ asking: null })
  useUndoStore.getState().clear()
  useUIStore.setState({ toasts: [], daemonReadonly: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the folders in the side bar, with the keyboard', () => {
  it('walks the rows with ↑ ↓ Home and End, showing each folder it comes to', async () => {
    await sidebar()
    expect(shown()).toEqual(['brand', 'poster', 'sound', 'sketch'])
    // Tab comes to the tree once.
    expect(screen.getAllByRole('treeitem').filter((item) => item.tabIndex === 0)).toEqual([row('brand')])
    row('brand').focus()

    press('ArrowDown')
    expect(row('poster')).toHaveFocus()
    expect(address()).toBe('/library?folder=col_poster')
    press('End')
    expect(row('sketch')).toHaveFocus()
    press('ArrowUp')
    expect(row('sound')).toHaveFocus()
    expect(address()).toBe('/library?folder=col_sound')
    press('Home')
    expect(row('brand')).toHaveFocus()
    expect(address()).toBe('/library?folder=col_brand')
  })

  it('opens a folder with → and goes into it, closes it with ← and then goes to the one above', async () => {
    await sidebar()
    row('brand').focus()
    press('ArrowRight')
    expect(shown()).toEqual(['brand', 'logos', 'motion', 'poster', 'sound', 'sketch'])
    expect(row('brand')).toHaveFocus()
    expect(row('brand')).toHaveAttribute('aria-expanded', 'true')
    // Opening it goes nowhere yet.
    expect(address()).toBe('/library')
    press('ArrowRight')
    expect(row('logos')).toHaveFocus()
    expect(address()).toBe('/library?folder=col_logos')

    press('ArrowLeft')
    expect(row('brand')).toHaveFocus()
    expect(address()).toBe('/library?folder=col_brand')
    press('ArrowLeft')
    expect(shown()).toEqual(['brand', 'poster', 'sound', 'sketch'])
    expect(row('brand')).toHaveAttribute('aria-expanded', 'false')
  })

  it('jumps to the folder whose name is typed', async () => {
    await sidebar()
    row('brand').focus()
    typeAt('s', 1000)
    expect(row('sound')).toHaveFocus()
    typeAt('k', 1200)
    expect(row('sketch')).toHaveFocus()
    expect(address()).toBe('/library?folder=col_sketch')
    // After a pause a new name begins, searched from here on and then from the top.
    typeAt('s', 3000)
    expect(row('sound')).toHaveFocus()
    typeAt('s', 5000)
    expect(row('sketch')).toHaveFocus()
    typeAt('p', 7000)
    expect(row('poster')).toHaveFocus()
  })

  it('gives a folder another name where it stands, with Enter', async () => {
    const server = await sidebar()
    row('poster').focus()
    press('Enter')
    const field = screen.getByTestId('folder-name-field')
    expect(field).toHaveFocus()
    expect(field).toHaveValue('Poster')
    fireEvent.change(field, { target: { value: 'Prints' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'PATCH', url: '/api/v1/vault/collections/col_poster', body: { name: 'Prints' } }]))
    await waitFor(() => expect(row('poster')).toHaveFocus())
  })

  it('keeps the old name when Escape leaves the field, opened with F2', async () => {
    const server = await sidebar()
    row('poster').focus()
    press('F2')
    const field = screen.getByTestId('folder-name-field')
    fireEvent.change(field, { target: { value: 'Prints' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByTestId('folder-name-field')).toBeNull()
    expect(row('poster')).toHaveTextContent('Poster')
    await waitFor(() => expect(row('poster')).toHaveFocus())
    expect(server.writes()).toEqual([])
  })

  it('names a new folder where it will stand, then shows it and keeps the keyboard there', async () => {
    const server = await sidebar()
    fireEvent.click(screen.getByTestId('left-rail-new-folder'))
    const field = screen.getByTestId('folder-name-field')
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: 'Loops' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(screen.getByTestId('left-rail-folder-col_made')).toHaveFocus())
    expect(screen.getByTestId('left-rail-folder-col_made')).toHaveTextContent('Loops')
    // The row is there a moment before the address has followed.
    await waitFor(() => expect(address()).toBe('/library?folder=col_made'))
    expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/collections', body: { name: 'Loops', kind: 'folder' } }])
  })

  it('calls a new folder inside another one Untitled when no name is typed, and opens the one it went into', async () => {
    const server = await sidebar()
    // Opened and closed again by hand before.
    row('brand').focus()
    press('ArrowRight')
    press('ArrowLeft')
    expect(shown()).toEqual(['brand', 'poster', 'sound', 'sketch'])

    fireEvent.contextMenu(row('brand'))
    fireEvent.click(within(screen.getByTestId('left-rail-context-menu')).getByRole('menuitem', { name: 'New folder inside' }))
    const field = screen.getByTestId('folder-name-field')
    expect(field).toHaveFocus()
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/collections', body: { name: 'Untitled folder', kind: 'folder', parent_id: 'col_brand' } }]))
    await waitFor(() => expect(screen.getByTestId('left-rail-folder-col_made')).toHaveFocus())
    expect(screen.getByTestId('left-rail-folder-col_made')).toHaveAttribute('aria-level', '2')
  })
})

describe('marking folders and throwing them away', () => {
  it('marks single rows with ⌘, a stretch with ⇧, and takes the marks off with Escape', async () => {
    await sidebar()
    fireEvent.click(row('poster'))
    row('poster').focus()
    fireEvent.click(row('sketch'), { metaKey: true })
    // The folder on screen is taken along, as in the Finder.
    expect(marked()).toEqual(['poster', 'sketch'])
    expect(address()).toBe('/library?folder=col_poster')
    fireEvent.click(row('sketch'), { metaKey: true })
    expect(marked()).toEqual(['poster'])

    fireEvent.click(row('brand'))
    expect(marked()).toEqual([])
    fireEvent.click(row('sound'), { shiftKey: true })
    expect(marked()).toEqual(['brand', 'poster', 'sound'])
    row('sound').focus()
    press('Escape')
    expect(marked()).toEqual([])
  })

  it('puts an empty folder in the trash with ⌘⌫ without asking', async () => {
    const server = await sidebar()
    row('sound').focus()
    press('Backspace', { metaKey: true })
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/trash', body: { folder_ids: ['col_sound'] } }]))
    expect(screen.queryByTestId('trash-folder-question')).toBeNull()
    await waitFor(() => expect(screen.queryByTestId('left-rail-folder-col_sound')).toBeNull())
  })

  it.each([
    ['only the folder goes', 'Only the folder, keep the items', { folder_ids: ['col_poster'] }],
    ['the items go along', 'The items as well', { folder_ids: ['col_poster'], with_assets: true }],
  ])('asks first about a folder with things in it, and then %s', async (_what, answer, sent) => {
    const server = await sidebar()
    row('poster').focus()
    press('Backspace', { metaKey: true })
    const question = await screen.findByTestId('trash-folder-question')
    expect(question).toHaveTextContent('“Poster” holds 3 items')
    expect(server.writes()).toEqual([])
    fireEvent.click(within(question).getByRole('button', { name: answer }))
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/trash', body: sent }]))
    expect(screen.queryByTestId('trash-folder-question')).toBeNull()
  })

  it('leaves the folder where it is when the question is closed', async () => {
    const server = await sidebar()
    row('poster').focus()
    press('Backspace', { metaKey: true })
    await screen.findByTestId('trash-folder-question')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('trash-folder-question')).toBeNull())
    expect(row('poster')).toBeInTheDocument()
    expect(server.writes()).toEqual([])
  })

  it('throws away all marked folders together, after asking about all they hold', async () => {
    const server = await sidebar()
    fireEvent.click(row('poster'), { metaKey: true })
    fireEvent.click(row('sound'), { metaKey: true })
    fireEvent.contextMenu(row('sound'))
    fireEvent.click(within(screen.getByTestId('left-rail-context-menu')).getByRole('menuitem', { name: /Move 2 folders to the trash/ }))
    const question = await screen.findByTestId('trash-folder-question')
    expect(question).toHaveTextContent('These 2 folders hold 3 items')
    fireEvent.click(within(question).getByRole('button', { name: 'Only the folder, keep the items' }))
    await waitFor(() => expect(server.writes()).toEqual([{ method: 'POST', url: '/api/v1/vault/trash', body: { folder_ids: ['col_poster', 'col_sound'] } }]))
  })

  it('neither renames nor throws away when the library can only be read', async () => {
    const server = await sidebar()
    useUIStore.setState({ daemonReadonly: true })
    await waitFor(() => expect(screen.queryByTestId('left-rail-new-folder')).toBeNull())
    row('sound').focus()
    press('Enter')
    press('Backspace', { metaKey: true })
    expect(screen.queryByTestId('folder-name-field')).toBeNull()
    expect(screen.queryByTestId('trash-folder-question')).toBeNull()
    await new Promise((done) => setTimeout(done, 20))
    expect(server.writes()).toEqual([])
  })
})
