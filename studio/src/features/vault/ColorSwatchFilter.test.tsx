import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { logoutAuthSession } from '../../api/endpoints/auth'
import { getEvidenceSummary } from '../../api/endpoints/evidence'
import { getMCPStatus } from '../../api/endpoints/mcp'
import {
  batchAssets,
  deleteCollection,
  getCollection,
  getVaultFacets,
  listAssets,
  patchCollection,
  removeCollectionItem,
  seedVaultSamples,
} from '../../api/endpoints/vault'
import { UtilityDrawer } from '../../app/UtilityDrawer'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { RecipePipeline } from '../recipes/RecipePipeline'
import { ColorSwatchFilter } from './ColorSwatchFilter'

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('M4/M5 Darkroom Vault ColorSwatchFilter, UtilityDrawer Auth, Wire APIs & Recipe Compact Default', () => {
  it('selects and clears darkroom palette swatches and custom HEX values', () => {
    const onChange = vi.fn()
    const { rerender } = render(<ColorSwatchFilter value={undefined} onChange={onChange} />)

    fireEvent.click(screen.getByTestId('color-swatch-trigger'))
    expect(screen.getByTestId('color-swatch-popover')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('swatch-#C9A68B'))
    expect(onChange).toHaveBeenCalledWith('#C9A68B')

    rerender(<ColorSwatchFilter value="#C9A68B" onChange={onChange} />)
    expect(screen.getByTestId('color-swatch-trigger')).toHaveTextContent('#C9A68B')

    fireEvent.click(screen.getByTestId('color-swatch-clear'))
    expect(onChange).toHaveBeenCalledWith(undefined)
  })

  it('unlocks read-only auth session via UtilityDrawer POST /api/v1/auth/session', async () => {
    setStudioLocale('en')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/auth/session') {
        return new Response(
          JSON.stringify({ auth_required: true, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          ready: true,
          transport: 'stdio',
          command: 'weft',
          args: ['mcp'],
          tool_count: 6,
          tools: [],
          vault_asset_count: 12,
          kit_count: 3,
          repo_count: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <UtilityDrawer
            open
            onClose={vi.fn()}
            onOpenGitDiff={vi.fn()}
            authStatus={{ auth_required: true, authenticated: false, readonly_mode: false }}
            activeRepoId="official"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.change(screen.getByPlaceholderText(/X-Weft-Token/i), {
      target: { value: 'secret-tok-123' },
    })
    fireEvent.click(screen.getByTestId('utility-unlock-submit'))

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/auth/session',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'secret-tok-123' }),
        }),
      )
    })
  })

  it('sends M4/M5 Vault, Collection PATCH/DELETE, Facets, MCP, Logout, and Evidence Summary API calls', async () => {
    const calls: Array<{ url: string; method?: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push({ url: String(input), method: init?.method })
      if (init?.method === 'DELETE' && String(input).includes('/items/')) {
        return new Response(null, { status: 204 })
      }
      return new Response(
        JSON.stringify({
          items: [],
          total: 0,
          id: 'col_1',
          deleted: 'col_1',
          ready: true,
          auth_required: true,
          authenticated: false,
          readonly_mode: false,
          updated_ids: ['ast_1'],
          deleted_ids: [],
          failed: [],
          created_assets: [],
          reused_count: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    await listAssets({
      color: '#C9A68B',
      color_dist: 42,
      aspect: 'wide',
      alpha: 'fake',
      collection_id: 'col_1',
    })
    await getCollection('col_1')
    await removeCollectionItem('col_1', 'ast_1')
    await batchAssets({ asset_ids: ['ast_1'], qa_status: 'approved' })
    await seedVaultSamples()
    await patchCollection('col_1', { name: 'renamed-kit' }, 'W/"1"')
    await deleteCollection('col_1', 'W/"2"')
    await getVaultFacets()
    await getMCPStatus()
    await logoutAuthSession()
    await getEvidenceSummary('official')

    expect(calls[0].url).toContain('color=%23C9A68B')
    expect(calls[0].url).toContain('color_dist=42')
    expect(calls[0].url).toContain('aspect=wide')
    expect(calls[0].url).toContain('alpha=fake')
    expect(calls[0].url).toContain('collection_id=col_1')
    expect(calls[1].url).toBe('/api/v1/vault/collections/col_1')
    expect(calls[2]).toEqual({ url: '/api/v1/vault/collections/col_1/items/ast_1', method: 'DELETE' })
    expect(calls[3]).toEqual({ url: '/api/v1/vault/assets:batch', method: 'POST' })
    expect(calls[4]).toEqual({ url: '/api/v1/vault/samples:seed', method: 'POST' })
    expect(calls[5]).toEqual({ url: '/api/v1/vault/collections/col_1', method: 'PATCH' })
    expect(calls[6]).toEqual({ url: '/api/v1/vault/collections/col_1', method: 'DELETE' })
    expect(calls[7].url).toBe('/api/v1/vault/facets')
    expect(calls[8].url).toBe('/api/v1/mcp/status')
    expect(calls[9]).toEqual({ url: '/api/v1/auth/logout', method: 'POST' })
    expect(calls[10].url).toBe('/api/v1/vault/evidence/summary?repo_id=official')
  })

  it('defaults RecipePipeline to Compact Flow and switches to Detailed Layers on click', () => {
    render(
      <MemoryRouter>
        <RecipePipeline
          repoId="official"
          recipe={{
            id: 'drama-11-step',
            rel_path: 'recipes/drama.json',
            has_cycle: false,
            layers: [['format'], ['story'], ['final']],
            steps: [
              { id: 'format', ref: 'promptrepo://official/writing/format@1.0.0', layer: 0 },
              { id: 'story', ref: 'promptrepo://official/writing/story@1.0.0', layer: 1 },
              { id: 'final', ref: 'promptrepo://official/video/final@1.0.0', layer: 2 },
            ],
            edges: [
              { from: 'format', to: 'story', kind: 'explicit' },
              { from: 'story', to: 'final', kind: 'implicit' },
            ],
          }}
          onCheckConformance={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('pipeline-summary-bar')).toHaveTextContent('format → final')
    expect(screen.getByTestId('recipe-compact-flow')).toBeInTheDocument()
    expect(screen.queryByTestId('recipe-pipeline-layers')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('recipe-view-detailed'))
    expect(screen.getByTestId('recipe-pipeline-layers')).toBeInTheDocument()
    expect(screen.queryByTestId('recipe-compact-flow')).not.toBeInTheDocument()
  })
})
