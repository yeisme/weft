import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CollectionDTO } from '../../api/types.gen'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ImportWizardModal } from './ImportWizardModal'
import { LibraryFolderHeader } from './LibraryFolderHeader'
import { LibraryWelcomeCanvas } from './LibraryWelcomeCanvas'

const NOW = '2026-12-17T00:00:00Z'

const FOLDERS: CollectionDTO[] = [
  { id: 'col_root', kind: 'folder', name: 'Brand Assets', item_count: 2, revision: 1, created_at: NOW, updated_at: NOW },
  { id: 'col_child', kind: 'folder', name: 'Motion Refs', parent_id: 'col_root', item_count: 1, revision: 1, created_at: NOW, updated_at: NOW },
]

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>
}

describe('ImportWizardModal & triggers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    useUIStore.setState({ toasts: [] })
  })

  it('runs dry-run preview, submits real import, invalidates queries, and jumps to target folder', async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
      requests.push({ url, body })
      if (url === '/api/v1/vault/import' && body.dry_run === true) {
        return new Response(
          JSON.stringify({
            source: 'obsidian',
            dry_run: true,
            scanned: 4,
            imported: 3,
            deduplicated: 1,
            skipped: 2,
            folders_count: 2,
            tags_count: 5,
            sample_folders: ['Design', 'Notes'],
            sample_tags: ['import:obsidian', 'pricing'],
            sample_titles: ['Pricing Notes', 'Visual System'],
            samples: [
              { title: 'Pricing Notes', folder: 'Design', duplicate: false },
              { title: 'Visual System', folder: 'Notes', duplicate: true },
            ],
            collection_id: 'col_child',
            collection_name: 'Motion Refs',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/vault/import' && body.dry_run === false) {
        return new Response(
          JSON.stringify({
            source: 'obsidian',
            dry_run: false,
            scanned: 4,
            imported: 3,
            deduplicated: 1,
            skipped: 2,
            folders_count: 2,
            tags_count: 5,
            sample_folders: ['Design', 'Notes'],
            sample_tags: ['import:obsidian', 'pricing'],
            sample_titles: ['Pricing Notes', 'Visual System'],
            samples: [
              { title: 'Pricing Notes', folder: 'Design', duplicate: false },
              { title: 'Visual System', folder: 'Notes', duplicate: true },
            ],
            collection_id: 'col_child',
            collection_name: 'Motion Refs',
            assigned_count: 4,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: FOLDERS }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries')
    const onClose = vi.fn()
    const onImported = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <LocationProbe />
          <ImportWizardModal
            open
            onClose={onClose}
            folders={FOLDERS}
            onImported={onImported}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Switch source to Obsidian and enter a local vault path
    fireEvent.click(screen.getByTestId('import-source-obsidian'))
    fireEvent.change(screen.getByTestId('import-wizard-path-input'), {
      target: { value: '~/Documents/StudioVault' },
    })

    // Select nested target folder via CustomSelect
    fireEvent.click(screen.getByTestId('import-wizard-folder-select'))
    const childOption = await screen.findByRole('option', { name: /Motion Refs/ })
    fireEvent.click(childOption)

    // 1. Trigger Dry-Run Preview
    fireEvent.click(screen.getByTestId('import-wizard-preview-btn'))

    const previewBox = await screen.findByTestId('import-wizard-preview')
    expect(previewBox).toHaveTextContent('Pricing Notes')
    expect(previewBox).toHaveTextContent('Visual System')
    expect(previewBox).toHaveTextContent('3')
    expect(requests[0]).toEqual({
      url: '/api/v1/vault/import',
      body: {
        source: 'obsidian',
        path: '~/Documents/StudioVault',
        dry_run: true,
        collection_id: 'col_child',
        recursive: true,
      },
    })

    // 2. Confirm Real Import
    fireEvent.click(screen.getByTestId('import-wizard-confirm-btn'))

    const resultBox = await screen.findByTestId('import-wizard-result')
    expect(resultBox).toHaveTextContent('Motion Refs')
    expect(onImported).toHaveBeenCalledTimes(1)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['vaultAssets'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['vaultCollections'] })
    expect(useUIStore.getState().toasts.some((toast) => toast.tone === 'success')).toBe(true)

    // 3. Jump to target folder closes modal and navigates
    fireEvent.click(screen.getByTestId('import-wizard-jump-folder-btn'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/library?folder=col_child')
  })

  it('surfaces formatted API errors via formatActionError in both inline alert and toast', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'PATH_DENIED',
            message: 'sensitive or protected system path is denied',
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ImportWizardModal open onClose={vi.fn()} folders={FOLDERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Empty path validation stays client-side
    fireEvent.click(screen.getByTestId('import-wizard-preview-btn'))
    expect(screen.getByTestId('import-wizard-error')).toBeInTheDocument()

    // Protected path triggers formatted backend error
    fireEvent.change(screen.getByTestId('import-wizard-path-input'), {
      target: { value: '~/.ssh' },
    })
    fireEvent.click(screen.getByTestId('import-wizard-preview-btn'))

    const alert = await screen.findByTestId('import-wizard-error')
    expect(alert).toHaveTextContent('sensitive or protected system path is denied')
    await waitFor(() => {
      const errToast = useUIStore.getState().toasts.find((toast) => toast.tone === 'error')
      expect(errToast?.description).toContain('sensitive or protected system path is denied')
    })
  })

  it('wires migration trigger into LibraryFolderHeader and LibraryWelcomeCanvas', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: FOLDERS }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const qc = createStudioQueryClient()
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library?folder=col_root']}>
          <LibraryFolderHeader
            folderId="col_root"
            folders={FOLDERS}
            directAssetCount={1}
            hasSearchQuery={false}
            readOnly={false}
            onImportHere={vi.fn()}
            onMutated={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('folder-migrate-import-btn'))
    expect(await screen.findByTestId('import-wizard-modal')).toBeInTheDocument()
    expect(screen.getByTestId('import-wizard-folder-select')).toHaveTextContent('Brand Assets')
    unmount()

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <LibraryWelcomeCanvas readOnly={false} onCaptureSpark={vi.fn()} onPickFiles={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('welcome-migrate-import-btn'))
    expect(await screen.findByTestId('import-wizard-modal')).toBeInTheDocument()
  })
})
