import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, CollectionDTO } from '../../../api/types.gen'
import * as vaultApi from '../../../api/endpoints/vault'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { setStudioLocale } from '../../../i18n'
import { DrawerCabinet } from './DrawerCabinet'
import { OpenDrawer } from './OpenDrawer'

vi.mock('../../../api/endpoints/vault', async (importOriginal) => {
  const actual = await importOriginal<typeof vaultApi>()
  return { ...actual, listAssets: vi.fn() }
})
vi.mock('../folderUndo', () => ({ fileAssetsIntoFolder: vi.fn().mockResolvedValue(undefined) }))

const folder = (id: string, parent_id?: string): CollectionDTO => ({ id, parent_id, kind: 'folder', name: id, item_count: 1, preview_asset_ids: [], revision: 1, created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z' })
const asset = (id: string): AssetDTO => ({ id, title: `Card ${id}`, blob_sha256: id, stage: 'spark', rating: 0, source_type: 'local', rights: 'internal', sensitivity: 'normal', qa_status: 'approved', revision: 1, created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z' })

describe('drawer cabinet', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows only top-level folders and opens one drawer on click', () => {
    render(<QueryClientProvider client={createStudioQueryClient()}><DrawerCabinet folders={[folder('one'), folder('nested', 'one'), folder('two')]} onOpenAsset={vi.fn()} onSpread={vi.fn()} /></QueryClientProvider>)
    expect(screen.getAllByRole('button')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /one/ }))
    expect(screen.getByRole('dialog', { name: 'one' })).toBeInTheDocument()
  })

  it('opens after a real pull, ignores a small twitch, navigates cards, and returns focus', async () => {
    useUIStore.setState({ reducedMotion: true })
    vi.mocked(vaultApi.listAssets).mockResolvedValue({ items: [asset('a'), asset('b'), asset('c')], total: 3 })
    const onOpenAsset = vi.fn()
    render(<QueryClientProvider client={createStudioQueryClient()}><DrawerCabinet folders={[folder('one')]} onOpenAsset={onOpenAsset} onSpread={vi.fn()} /></QueryClientProvider>)
    const front = screen.getByRole('button', { name: /one/ })
    fireEvent.pointerDown(front, { button: 0, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(front, { clientY: 12, pointerId: 1 })
    fireEvent.pointerUp(front, { clientY: 12, pointerId: 1 })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.pointerDown(front, { button: 0, clientY: 10, pointerId: 2 })
    fireEvent.pointerMove(front, { clientY: 220, pointerId: 2 })
    fireEvent.pointerUp(front, { clientY: 220, pointerId: 2 })
    expect(await screen.findByRole('dialog', { name: 'one' })).toBeInTheDocument()
    const dialog = screen.getByRole('dialog', { name: 'one' })
    const second = await screen.findByRole('option', { name: 'Card b' })
    fireEvent.click(second)
    fireEvent.click(second)
    await waitFor(() => expect(onOpenAsset).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' })))
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(front).toHaveFocus()
    useUIStore.setState({ reducedMotion: false })
  })

  it('files a dropped asset and refuses the same drop in read-only mode', async () => {
    const { fileAssetsIntoFolder } = await import('../folderUndo')
    const data = { types: ['application/x-weft-asset-id'], getData: vi.fn().mockReturnValue('a'), dropEffect: 'none' } as unknown as DataTransfer
    const { rerender } = render(<QueryClientProvider client={createStudioQueryClient()}><DrawerCabinet folders={[folder('one')]} onOpenAsset={vi.fn()} onSpread={vi.fn()} /></QueryClientProvider>)
    const front = screen.getByRole('button', { name: /one/ })
    fireEvent.drop(front, { dataTransfer: data })
    await waitFor(() => expect(fileAssetsIntoFolder).toHaveBeenCalledWith(expect.anything(), 'one', ['a'], expect.any(String)))
    rerender(<QueryClientProvider client={createStudioQueryClient()}><DrawerCabinet folders={[folder('one')]} readOnly onOpenAsset={vi.fn()} onSpread={vi.fn()} /></QueryClientProvider>)
    fireEvent.drop(screen.getByRole('button', { name: /one/ }), { dataTransfer: data })
    expect(fileAssetsIntoFolder).toHaveBeenCalledTimes(1)
  })
})

describe('open drawer', () => {
  it('keeps an empty drawer labelled empty and asks to spread its folder', async () => {
    setStudioLocale('en')
    useUIStore.setState({ reducedMotion: true })
    vi.mocked(vaultApi.listAssets).mockResolvedValue({ items: [], total: 0 })
    const onSpread = vi.fn()
    render(<QueryClientProvider client={createStudioQueryClient()}><OpenDrawer folder={folder('empty')} slot={{ left: 0, top: 0, width: 100, height: 40 }} from={0} onClosed={vi.fn()} onOpenAsset={vi.fn()} onSpread={onSpread} /></QueryClientProvider>)
    expect(await screen.findByText('Empty drawer')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Spread out/ }))
    expect(onSpread).toHaveBeenCalledTimes(1)
    useUIStore.setState({ reducedMotion: false })
  })
})
