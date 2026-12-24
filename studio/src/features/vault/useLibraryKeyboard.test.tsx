import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { AssetDTO } from '../../api/types.gen'
import { useUIStore } from '../../state/ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLibraryKeyboard } from './useLibraryKeyboard'

const items = ['a', 'b', 'c'].map((id) => ({ id, title: id } as AssetDTO))

beforeEach(() => useUIStore.setState({ captureModalOpen: false, smartFolderModal: { open: false, kind: 'smart' }, commandPaletteOpen: false, shortcutsOpen: false, authLocked: false }))
afterEach(cleanup)

function Harness(props: { selected: string | null; onSelect: (assetId: string) => void; onOpen: (assetId: string) => void }) {
  useLibraryKeyboard({ items, columns: 2, selectedAssetId: props.selected, lightboxOpen: false, readOnly: false, onSelectAsset: props.onSelect, onOpenQuickLook: props.onOpen, onRateAsset: vi.fn() })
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
