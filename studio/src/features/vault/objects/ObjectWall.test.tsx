import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import type { AssetDTO } from '../../../api/types.gen'
import { useLibraryZoomStore } from '../../../state/libraryZoom'
import { useUIStore } from '../../../state/ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectWall } from './ObjectWall'
import { expectFocusRing } from '../../../test/stylesheet'

vi.mock('./ObjectThing', () => ({ ObjectThing: () => <div data-testid="object-thing" /> }))

const asset = (id: string): AssetDTO => ({
  id, title: `Asset ${id}`, blob: { format: 'png', mime: 'image/png', media_kind: 'image', width: 100, height: 100 },
} as AssetDTO)

beforeEach(() => {
  useLibraryZoomStore.setState({ tileSizePx: 220 })
  useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [], reducedMotion: false })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1000 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 800 })
  vi.stubGlobal('ResizeObserver', class {
    static callbacks: Array<() => void> = []
    constructor(callback: () => void) { (this.constructor as typeof ResizeObserver & { callbacks: Array<() => void> }).callbacks.push(callback) }
    observe() {}
    disconnect() {}
  })
})

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('ObjectWall', () => {
  it('renders one tab stop, selects on click, opens on double click, and keeps the check separate', () => {
    const items = [asset('a'), asset('b')]
    const onSelect = vi.fn()
    const onOpen = vi.fn()
    const onCheck = vi.fn()
    render(<ObjectWall items={items} selectedAssetId={null} selectedAssetIds={[]} onSelectAsset={onSelect} onOpenAsset={onOpen} onToggleCheck={onCheck} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />)
    const tiles = items.map((item) => within(screen.getByTestId(`asset-tile-${item.id}`)).getByRole('button', { name: new RegExp(`^Asset ${item.id},`) }))
    expect(tiles.filter((el) => el.getAttribute('tabindex') === '0')).toHaveLength(1)
    fireEvent.click(screen.getByTestId('asset-tile-a'))
    expect(onSelect).toHaveBeenCalledWith(items[0])
    fireEvent.doubleClick(screen.getByTestId('asset-tile-a'))
    expect(onOpen).toHaveBeenCalledWith(items[0])
    fireEvent.click(within(screen.getByTestId('asset-tile-a')).getByRole('button', { name: /选择/ }))
    expect(onCheck).toHaveBeenCalledWith('a')
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(Array.from(document.querySelectorAll('[data-asset-tile] [tabindex="0"]')).every((el) => el.closest('[data-testid="asset-tile-a"]'))).toBe(true)
  })

  it('keeps the header inside the scrolling wall and brings a later tile into the page', () => {
    const items = Array.from({ length: 400 }, (_, i) => asset(String(i)))
    render(<ObjectWall items={items} selectedAssetId={null} selectedAssetIds={[]} onSelectAsset={vi.fn()} onOpenAsset={vi.fn()} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} header={<div data-testid="wall-header">Header</div>} />)
    const wall = screen.getByTestId('library-virtual-canvas')
    expect(wall).toContainElement(screen.getByTestId('wall-header'))
    expect(screen.queryByTestId('asset-tile-399')).not.toBeInTheDocument()
    fireEvent.scroll(wall, { target: { scrollTop: 5000 } })
    expect(wall.scrollTop).toBe(5000)
    expect(screen.getByTestId('asset-tile-95')).toBeInTheDocument()
  })

  it('keeps the same tile element through zoom and a narrower wall', () => {
    const items = Array.from({ length: 40 }, (_, i) => asset(String(i)))
    render(<ObjectWall items={items} selectedAssetId={null} selectedAssetIds={[]} onSelectAsset={vi.fn()} onOpenAsset={vi.fn()} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />)
    const wall = screen.getByTestId('library-virtual-canvas')
    const before = screen.getByTestId('asset-tile-0')
    fireEvent.wheel(wall, { ctrlKey: true, deltaY: -1 })
    expect(screen.getByTestId('asset-tile-0')).toBe(before)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 700 })
    const observer = ResizeObserver as typeof ResizeObserver & { callbacks: Array<() => void> }
    act(() => observer.callbacks.forEach((callback) => callback()))
    expect(screen.getByTestId('asset-tile-0')).toBe(before)
  })

  it('moves down and back up by rows, and opens from Enter and Space on the focused tile', () => {
    const items = Array.from({ length: 20 }, (_, i) => asset(String(i)))
    const onSelect = vi.fn()
    const onOpen = vi.fn()
    render(<ObjectWall items={items} selectedAssetId={null} selectedAssetIds={[]} onSelectAsset={onSelect} onOpenAsset={onOpen} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />)
    const first = within(screen.getByTestId('asset-tile-0')).getByRole('button', { name: /^Asset 0,/ })
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(onSelect).toHaveBeenCalledWith(items[5])
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' })
    expect(onSelect).toHaveBeenLastCalledWith(items[0])
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Enter' })
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: ' ' })
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('keeps what the arrow keys reach clear of the bars that float over the wall, going down and back up', () => {
    const items = Array.from({ length: 60 }, (_, i) => asset(String(i)))
    function Wall() {
      const [picked, setPicked] = useState<string | null>(null)
      return <ObjectWall items={items} selectedAssetId={picked} selectedAssetIds={[]} onSelectAsset={(a) => setPicked(a.id)} onOpenAsset={vi.fn()} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />
    }
    render(<Wall />)
    const wall = screen.getByTestId('library-virtual-canvas')
    const press = (key: string) => fireEvent.keyDown(document.activeElement as HTMLElement, { key })
    // Where the focused tile ends and begins, counted from the upper edge of what is on screen.
    const inView = () => {
      const tile = (document.activeElement as HTMLElement).closest<HTMLElement>('[data-asset-tile]')!
      const top = parseFloat(tile.style.top) - wall.scrollTop
      return { top, bottom: top + parseFloat(tile.style.getPropertyValue('--h')) }
    }
    act(() => within(screen.getByTestId('asset-tile-0')).getByRole('button', { name: /^Asset 0,/ }).focus())
    for (let row = 0; row < 6; row++) press('ArrowDown')
    expect(wall.scrollTop).toBeGreaterThan(0)
    expect(inView().top).toBeGreaterThanOrEqual(0)
    // 800px of wall: the lower 120 lie under the bars.
    expect(inView().bottom).toBeLessThanOrEqual(800 - 120)
    for (let row = 0; row < 6; row++) press('ArrowUp')
    expect(wall.scrollTop).toBe(0)
    expect(inView().top).toBeGreaterThanOrEqual(0)
  })

  it('gives the tile the keyboard reaches a ring, and nothing takes it away', () => {
    render(<ObjectWall items={[asset('a')]} selectedAssetId={null} selectedAssetIds={[]} onSelectAsset={vi.fn()} onOpenAsset={vi.fn()} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />)
    const hit = within(screen.getByTestId('asset-tile-a')).getByRole('button', { name: /^Asset a,/ })
    expectFocusRing(hit, 'src/features/vault/objects/objects.css')
  })

  it('drags every checked asset when the checked tile starts the drag', () => {
    const items = [asset('a'), asset('b'), asset('c')]
    render(<ObjectWall items={items} selectedAssetId={null} selectedAssetIds={['a', 'b']} onSelectAsset={vi.fn()} onOpenAsset={vi.fn()} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />)
    const data = new Map<string, string>()
    const transfer = { setData: (type: string, value: string) => data.set(type, value), setDragImage: vi.fn(), effectAllowed: '' } as unknown as DataTransfer
    fireEvent.dragStart(screen.getByTestId('asset-tile-a'), { dataTransfer: transfer })
    expect(JSON.parse(data.get('application/x-weft-asset-ids') ?? '')).toEqual(['a', 'b'])
    expect(data.get('application/x-weft-asset-id')).toBe('a')
  })
})
