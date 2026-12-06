import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  batchAssets,
  getCollection,
  listAssets,
  removeCollectionItem,
  seedVaultSamples,
} from '../../api/endpoints/vault'
import { AuthBanner } from '../../components/ui/AuthBanner'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { RecipePipeline } from '../recipes/RecipePipeline'
import { ColorSwatchFilter } from './ColorSwatchFilter'

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('M4 Darkroom Vault ColorSwatchFilter, AuthBanner, Vault APIs & Recipe Compact Flow', () => {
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

  it('unlocks read-only auth preview session via POST /api/v1/auth/session', async () => {
    setStudioLocale('en')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ auth_required: true, authenticated: true, readonly_mode: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <AuthBanner authStatus={{ auth_required: true, authenticated: false, readonly_mode: false }} />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('auth-session-banner')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /unlock session/i }))
    fireEvent.change(screen.getByPlaceholderText(/X-Weft-Token/i), {
      target: { value: 'secret-tok-123' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }))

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

  it('sends M4 Vault filter query params, batch actions, collection helpers, and sample seed', async () => {
    const urls: Array<{ url: string; method?: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      urls.push({ url: String(input), method: init?.method })
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 })
      }
      return new Response(
        JSON.stringify({
          items: [],
          total: 0,
          id: 'col_1',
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

    expect(urls[0].url).toContain('color=%23C9A68B')
    expect(urls[0].url).toContain('color_dist=42')
    expect(urls[0].url).toContain('aspect=wide')
    expect(urls[0].url).toContain('alpha=fake')
    expect(urls[0].url).toContain('collection_id=col_1')
    expect(urls[1].url).toBe('/api/v1/vault/collections/col_1')
    expect(urls[2]).toEqual({ url: '/api/v1/vault/collections/col_1/items/ast_1', method: 'DELETE' })
    expect(urls[3]).toEqual({ url: '/api/v1/vault/assets:batch', method: 'POST' })
    expect(urls[4]).toEqual({ url: '/api/v1/vault/samples:seed', method: 'POST' })
  })

  it('switches RecipePipeline between Detailed Layers and Compact Flow overview', () => {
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
    expect(screen.getByTestId('recipe-pipeline-layers')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('recipe-view-compact'))
    expect(screen.getByTestId('recipe-compact-flow')).toBeInTheDocument()
    expect(screen.queryByTestId('recipe-pipeline-layers')).not.toBeInTheDocument()
  })
})
