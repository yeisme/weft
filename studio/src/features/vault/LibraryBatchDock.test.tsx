import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { createStudioQueryClient } from '../../state/queryClient'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryBatchDock } from './LibraryBatchDock'

const selected = [{ id: 'one', title: 'One' } as AssetDTO]

function renderDock(props: Omit<React.ComponentProps<typeof LibraryBatchDock>, 'selectedAssets'> & { selectedAssets?: AssetDTO[] }) {
  return render(<QueryClientProvider client={createStudioQueryClient()}><LibraryBatchDock selectedAssets={props.selectedAssets ?? selected} {...props} /></QueryClientProvider>)
}

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({ inspectorOpen: false, rightDrawerMode: 'collapsed', rightDrawerPeeking: false, inspectorTab: 'details', selectedAssetIds: [] })
})
afterEach(cleanup)

describe('LibraryBatchDock', () => {
  it('shows one selected asset with singular words and no comparison action', () => {
    renderDock({ from: 1, onRunBatch: vi.fn(), onClearSelection: vi.fn() })
    expect(screen.getByTestId('batch-dock-count')).toHaveTextContent('1 selected')
    expect(screen.queryByTestId('batch-compare')).not.toBeInTheDocument()
    expect(screen.getByTestId('batch-dock-tag-btn')).toHaveTextContent('Tag')
    expect(screen.getByTestId('batch-dock-delete-btn')).toHaveTextContent('Delete')
  })

  it('lets Escape close a dock menu before releasing selection', () => {
    const clear = vi.fn()
    renderDock({ from: 1, onRunBatch: vi.fn(), onClearSelection: clear })
    fireEvent.click(screen.getByTestId('batch-dock-stage-btn'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('batch-dock-stage-popover')).not.toBeInTheDocument()
    expect(clear).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(clear).toHaveBeenCalledTimes(1)
  })

  it('keeps selection while Quick Look or another popover is open', () => {
    const clear = vi.fn()
    renderDock({ from: 1, onRunBatch: vi.fn(), onClearSelection: clear })
    const lightbox = document.createElement('div'); lightbox.dataset.testid = 'asset-lightbox'; document.body.append(lightbox)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(clear).not.toHaveBeenCalled()
    lightbox.remove()
    fireEvent.click(screen.getByTestId('batch-dock-tag-btn'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(clear).not.toHaveBeenCalled()
  })
})
