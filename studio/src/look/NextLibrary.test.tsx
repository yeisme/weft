import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import type { AssetDTO } from '../api/types.gen'
import { createStudioQueryClient } from '../state/queryClient'
import { useLookStore } from './lookStore'
import { NextLibrary, type NextLibraryProps } from './NextLibrary'

const props = (): NextLibraryProps => ({
  folders: [], header: <h1>Library</h1>, onShowFolder: () => {}, viewMode: 'deck', frameless: false, items: [], selectedAssetId: null, selectedAssetIds: [], readOnly: false,
  onSelectAsset: (_asset: AssetDTO) => {}, onOpenAsset: (_asset: AssetDTO) => {}, onToggleCheck: () => {}, onQuickRate: () => {}, onAdvanceStage: () => {}, onContextMenuAsset: () => {}, onColumnsChange: () => {},
})

describe('next library', () => {
  afterEach(() => useLookStore.setState({ surface: 'wall', next: false }))

  it('shows the run sample surface', async () => {
    useLookStore.setState({ surface: 'run', next: true })
    render(<QueryClientProvider client={createStudioQueryClient()}><MemoryRouter><NextLibrary {...props()} /></MemoryRouter></QueryClientProvider>)
    await waitFor(() => expect(screen.getByTestId('run-sample')).toBeInTheDocument())
  })

  it('keeps the older library layout inside the wall branch', async () => {
    useLookStore.setState({ surface: 'wall', next: true })
    render(<QueryClientProvider client={createStudioQueryClient()}><MemoryRouter><NextLibrary {...props()} /></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByText('Library')).toBeInTheDocument()
  })
})
