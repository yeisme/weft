import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionDTO, VaultFacetsResponse } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { VaultDock } from './VaultDock'

const SAMPLE_FACETS: VaultFacetsResponse = {
  total: 18,
  by_qa: { approved: 12, pending: 4, rejected: 2 },
  by_slot: [{ value: 'head_core', count: 5 }],
  by_aspect: { square: 8, landscape: 4, wide: 3, portrait: 3 },
  by_alpha: { rgba: 11, opaque: 6, fake: 1 },
  top_colors: ['#C9A68B', '#3B5949', '#D9A45B'],
  tags: [{ value: 'studio', count: 6 }],
}

const SAMPLE_COLLECTIONS: CollectionDTO[] = [
  {
    id: 'col_lin',
    kind: 'subject_kit',
    name: 'Lin Noir Kit',
    revision: 1,
    etag: 'W/"1"',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
]

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('VaultDock facets popover & bulk action dock morphing', () => {
  it('renders facet total, opens VaultFilterPopover, and updates filters for color/aspect/alpha/QA', () => {
    const onUpdateUrl = vi.fn()
    const qc = createStudioQueryClient()

    render(
      <QueryClientProvider client={qc}>
        <VaultDock
          filters={{ view: 'grid' }}
          facets={SAMPLE_FACETS}
          collections={SAMPLE_COLLECTIONS}
          totalFallback={0}
          layout="masonry"
          density="md"
          selectedIds={[]}
          hasActiveFilters={false}
          readOnly={false}
          onUpdateUrl={onUpdateUrl}
          onClearAllFilters={vi.fn()}
          onChangeLayout={vi.fn()}
          onChangeDensity={vi.fn()}
          onClearSelection={vi.fn()}
          onBulkCompleted={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('vault-dock-all')).toHaveTextContent('All 18')

    // Click quick collection chip
    fireEvent.click(screen.getByRole('button', { name: 'Lin Noir Kit' }))
    expect(onUpdateUrl).toHaveBeenCalledWith({ collection: 'col_lin' })

    // Open upward VaultFilterPopover
    fireEvent.click(screen.getByTestId('vault-filter-trigger'))
    expect(screen.getByTestId('vault-filter-popover')).toBeInTheDocument()

    // Click data-driven color swatch
    fireEvent.click(screen.getByTestId('vault-swatch-#C9A68B'))
    expect(onUpdateUrl).toHaveBeenCalledWith({ color: '#C9A68B' })

    // Click aspect pill
    fireEvent.click(screen.getByRole('button', { name: /Wide 16:9/i }))
    expect(onUpdateUrl).toHaveBeenCalledWith({ aspect: 'wide' })

    // Click alpha pill
    fireEvent.click(screen.getByRole('button', { name: /Fake α Suspect/i }))
    expect(onUpdateUrl).toHaveBeenCalledWith({ alpha: 'fake' })
  })

  it('morphs cleanly into VaultBulkDock when assets are selected and runs POST /api/v1/vault/assets:batch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ updated_ids: ['ast_1', 'ast_2'], deleted_ids: [], failed: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    const onBulkCompleted = vi.fn()
    const qc = createStudioQueryClient()

    render(
      <QueryClientProvider client={qc}>
        <VaultDock
          filters={{ view: 'grid' }}
          facets={SAMPLE_FACETS}
          collections={SAMPLE_COLLECTIONS}
          totalFallback={18}
          layout="masonry"
          density="md"
          selectedIds={['ast_1', 'ast_2']}
          hasActiveFilters={false}
          readOnly={false}
          onUpdateUrl={vi.fn()}
          onClearAllFilters={vi.fn()}
          onChangeLayout={vi.fn()}
          onChangeDensity={vi.fn()}
          onClearSelection={vi.fn()}
          onBulkCompleted={onBulkCompleted}
        />
      </QueryClientProvider>,
    )

    expect(screen.queryByTestId('vault-floating-dock')).not.toBeInTheDocument()
    const bulkDock = screen.getByTestId('vault-bulk-dock')
    expect(bulkDock).toHaveTextContent('2 selected')

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/vault/assets:batch',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ asset_ids: ['ast_1', 'ast_2'], qa_status: 'approved' }),
        }),
      )
      expect(onBulkCompleted).toHaveBeenCalledTimes(1)
    })
  })
})
