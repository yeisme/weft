import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { AssetDTO } from '../../api/types.gen'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { asset, daemon, renderAt } from '../../test/library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLibraryKeyboard } from './useLibraryKeyboard'

const items = ['a', 'b', 'c'].map((id) => ({ id, title: id } as AssetDTO))

beforeEach(() => useUIStore.setState({ captureModalOpen: false, smartFolderModal: { open: false, kind: 'smart' }, commandPaletteOpen: false, shortcutsOpen: false, authLocked: false }))
afterEach(cleanup)

function Harness(props: { selected: string | null; onSelect: (assetId: string) => void; onOpen: (assetId: string) => void }) {
  useLibraryKeyboard({ items, columns: 2, selectedAssetId: props.selected, lightboxOpen: false, readOnly: false, onSelectAsset: props.onSelect, onOpenQuickLook: props.onOpen, onRate: vi.fn() })
  return <div data-asset-tile="true" data-testid="tile-b"><div role="button" tabIndex={0}>B</div><button type="button">Button</button></div>
}

describe('useLibraryKeyboard', () => {
  it('opens the selected asset with Enter', () => {
    const onSelect = vi.fn(); const onOpen = vi.fn()
    render(<Harness selected="b" onSelect={onSelect} onOpen={onOpen} />)
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('b')
    expect(onOpen).toHaveBeenCalledWith('b')
  })

  it('starts arrow movement from the focused tile', () => {
    const onSelect = vi.fn(); const onOpen = vi.fn()
    render(<Harness selected="a" onSelect={onSelect} onOpen={onOpen} />)
    const tile = document.querySelector('[data-testid="tile-b"] [role="button"]') as HTMLElement
    act(() => tile.focus())
    fireEvent.keyDown(window, { key: 'ArrowDown' })
    expect(onSelect).toHaveBeenCalledWith('c')
  })

  it('leaves Enter to a focused tile button and ignores fields', () => {
    const onSelect = vi.fn(); const onOpen = vi.fn()
    render(<Harness selected="a" onSelect={onSelect} onOpen={onOpen} />)
    fireEvent.keyDown(screenButton(), { key: 'Enter' })
    expect(onOpen).not.toHaveBeenCalled()
    const input = document.createElement('input')
    document.body.append(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onOpen).not.toHaveBeenCalled()
    input.remove()
  })
})

function screenButton() { return document.querySelector('button') as HTMLElement }

describe('the keys of the library', () => {
  const IDS = ['a1', 'a2', 'a3', 'a4']
  const tile = (id: string) => screen.getByTestId(`asset-tile-${id}`)
  const box = (id: string) => within(tile(id)).getByRole('button', { name: /^Select / })
  const ticked = () => IDS.filter((id) => box(id).getAttribute('aria-pressed') === 'true')
  const current = () => IDS.filter((id) => tile(id).hasAttribute('data-selected'))
  const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })

  /** The library with four things in it, the first one picked and holding the keyboard. */
  async function open() {
    // The focus follows the keys a few frames late. Let what the test before asked for run out.
    for (let frame = 0; frame < 10; frame++) await new Promise((done) => requestAnimationFrame(done))
    setStudioLocale('en')
    localStorage.clear()
    useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [], daemonReadonly: false, toasts: [] })
    const server = daemon({ assets: IDS.map((id) => asset(id, { title: id.toUpperCase() })) })
    renderAt('/library', <StudioRoutes />, createStudioQueryClient())
    await screen.findByTestId('asset-tile-a1')
    fireEvent.click(tile('a1'))
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName(/^A1,/))
    return server
  }

  afterEach(() => { vi.restoreAllMocks(); useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [] }) })

  it('keeps what is ticked while the arrow keys move on', async () => {
    await open()
    press('x')
    press('ArrowRight')
    press('ArrowRight')
    expect(current()).toEqual(['a3'])
    press('x')
    press('ArrowLeft')
    expect(current()).toEqual(['a2'])
    expect(ticked()).toEqual(['a1', 'a3'])
  })

  it('takes the tick off again with a second x', async () => {
    await open()
    press('ArrowRight')
    press('x')
    expect(ticked()).toEqual(['a2'])
    press('x')
    expect(ticked()).toEqual([])
    expect(current()).toEqual(['a2'])
  })

  it('ticks everything on the way with ⇧ and an arrow, along the row and down to the next', async () => {
    await open()
    press('ArrowRight', { shiftKey: true })
    expect(ticked()).toEqual(['a1', 'a2'])
    press('ArrowDown', { shiftKey: true })
    expect(current()).toEqual(['a4'])
    expect(ticked()).toEqual(IDS)
  })

  it('looks at the one the keys are on with Space, and leaves the ticks', async () => {
    await open()
    press('x')
    press('ArrowRight')
    press(' ')
    const look = await screen.findByTestId('asset-lightbox')
    expect(look).toHaveAccessibleName('A2')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())
    expect(ticked()).toEqual(['a1'])

    // The same from anywhere else on the page.
    ;(document.activeElement as HTMLElement | null)?.blur()
    press(' ')
    expect(await screen.findByTestId('asset-lightbox')).toHaveAccessibleName('A2')
    expect(useUIStore.getState().selectedAssetIds).toEqual(['a1'])
  })

  it('rates all that is ticked with a digit, and only the one the keys are on when nothing is', async () => {
    const server = await open()
    press('ArrowRight')
    press('2')
    await waitFor(() => expect(server.writes()).toHaveLength(1))
    expect(server.writes()[0]).toMatchObject({ method: 'POST', url: '/api/v1/vault/assets:batch', body: { asset_ids: ['a2'], rating: 2 } })

    press('x')
    press('ArrowRight')
    press('x')
    press('ArrowRight')
    expect(current()).toEqual(['a4'])
    press('5')
    await waitFor(() => expect(server.writes()).toHaveLength(2))
    expect(server.writes()[1].body).toEqual({ asset_ids: ['a2', 'a3'], rating: 5 })
    expect(ticked()).toEqual(['a2', 'a3'])
  })
})
