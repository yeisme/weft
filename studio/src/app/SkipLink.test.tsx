import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFolderTree } from '../features/vault/folders/folderStore'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { asset, daemon, folder, renderAt } from '../test/library'
import { StudioRoutes } from './AppRoutes'

function open(at = '/library', assets = [asset('ast_1', { title: 'Harbour', collection_ids: ['col_a'] }), asset('ast_2', { title: 'Lake', collection_ids: ['col_a'] })]) {
  daemon({ assets, folders: [folder('col_a', 'Alpha', { item_count: assets.length })] })
  renderAt(at, <StudioRoutes />, createStudioQueryClient())
}
const thing = (title: string) => screen.findByRole('button', { name: new RegExp(`^${title}, `) })

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  useFolderTree.setState({ open: {}, marked: [], editing: null, recent: [] })
  useUIStore.setState({ toasts: [], daemonReadonly: false, selectedAssetId: null, selectedAssetIds: [], viewMode: 'justified', inspectorOpen: false, rightDrawerMode: 'collapsed', agentDocked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('getting to the things without a mouse', () => {
  it('has a first stop that passes the side bar and lands on the first thing', async () => {
    open()
    const first = await thing('Harbour')
    const skip = screen.getByRole('link', { name: 'Skip to the content' })
    const stops = Array.from(document.querySelectorAll<HTMLElement>('a[href], button, input, textarea, [tabindex="0"]')).filter((el) => el.tabIndex >= 0)
    expect(stops[0]).toBe(skip)
    fireEvent.click(skip)
    expect(first).toHaveFocus()
  })

  it('lands on the page itself where there are no things', async () => {
    open('/library', [])
    fireEvent.click(await screen.findByRole('link', { name: 'Skip to the content' }))
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('goes on from a folder into what lies in it with →', async () => {
    open('/library?folder=col_a')
    const first = await thing('Harbour')
    const row = await screen.findByTestId('left-rail-folder-col_a')
    row.focus()
    fireEvent.keyDown(row, { key: 'ArrowRight' })
    await waitFor(() => expect(first).toHaveFocus())
  })
})
