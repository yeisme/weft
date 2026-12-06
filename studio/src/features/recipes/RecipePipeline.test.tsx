import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecipeConformanceDTO, RecipeDetailDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { RecipePipeline } from './RecipePipeline'
import { RecipesPage } from './RecipesPage'

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

const SAMPLE_RECIPE: RecipeDetailDTO = {
  id: 'drama-taste-hybrid-v1',
  schema_version: 'promptrepo.recipe.v0.1',
  rel_path: 'recipes/drama-taste-hybrid-v1.json',
  title: 'Drama & Taste Hybrid Pipeline',
  summary: 'Combines explicit depends_on chains with implicit step_output bindings.',
  has_cycle: false,
  layers: [['format'], ['story', 'extract'], ['scene']],
  steps: [
    {
      id: 'format',
      ref: 'promptrepo://official/writing/ai-drama-format-strategy@1.0.0?locale=en',
      role: 'main',
      locale: 'en',
      layer: 0,
    },
    {
      id: 'story',
      ref: 'promptrepo://official/writing/ai-drama-story-architecture@1.0.0?locale=en',
      role: 'main',
      locale: 'en',
      depends_on: ['format'],
      bindings: [
        {
          input: 'format_contract_json',
          source_kind: 'step_output',
          from_step: 'format',
        },
      ],
      layer: 1,
    },
    {
      id: 'extract',
      ref: 'promptrepo://official/design/taste-extract-beta@1.0.0-beta.1?locale=en',
      role: 'main',
      locale: 'en',
      bindings: [
        {
          input: 'research_question',
          source_kind: 'field',
          from_field: 'question',
        },
      ],
      layer: 1,
    },
    {
      id: 'scene',
      ref: 'promptrepo://official/video/ai-film-multi-profile-production@1.0.0?role=project-intent&locale=en',
      role: 'project-intent',
      locale: 'en',
      depends_on: ['story'],
      bindings: [
        {
          input: 'story_context_json',
          source_kind: 'step_output',
          from_step: 'story',
        },
        {
          input: 'taste_context',
          source_kind: 'step_output',
          from_step: 'extract',
        },
      ],
      layer: 2,
    },
  ],
  edges: [
    { from: 'format', to: 'story', kind: 'explicit' },
    { from: 'story', to: 'scene', kind: 'explicit' },
    { from: 'extract', to: 'scene', kind: 'implicit', field: 'taste_context' },
  ],
}

describe('RecipePipeline read-only vertical view & conformance overlay', () => {
  it('renders topological layers, direct designer ref links, explicit depends_on vs implicit dashed step_output pills, and zero drag editing', () => {
    const onCheck = vi.fn()
    const { container } = render(
      <MemoryRouter>
        <RecipePipeline repoId="official" recipe={SAMPLE_RECIPE} onCheckConformance={onCheck} />
      </MemoryRouter>,
    )

    // Strictly read-only: zero draggable step nodes
    expect(container.querySelectorAll('[draggable="true"]').length).toBe(0)
    expect(screen.getByText('Read-only')).toBeInTheDocument()

    // M5 defaults to Compact Flow overview; switch to Detailed Layers to inspect bindings
    expect(screen.getByTestId('recipe-compact-flow')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('recipe-view-detailed'))

    // Topological layers L0 -> L1 -> L2
    expect(screen.getByTestId('pipeline-layer-0')).toBeInTheDocument()
    expect(screen.getByTestId('pipeline-layer-1')).toBeInTheDocument()
    expect(screen.getByTestId('pipeline-layer-2')).toBeInTheDocument()

    // Short ref links jump directly to /s/:repo/:pkg/:id/:role
    const sceneLink = screen.getByTestId('step-ref-link-scene')
    expect(sceneLink).toHaveAttribute(
      'href',
      '/s/official/video/ai-film-multi-profile-production/project-intent',
    )
    expect(sceneLink).toHaveTextContent('video/ai-film-multi-profile-production@1.0.0')

    // Explicit depends_on connector uses solid border + explicit marker
    const explicitDep = screen.getByTestId('explicit-dep-scene-story')
    expect(explicitDep).toHaveAttribute('data-dependency-kind', 'explicit')
    expect(explicitDep.className).toContain('border-solid')

    // Implicit step_output binding renders dashed pill `← extract.output` labeled `implicit`
    const implicitPill = screen.getByTestId('step-binding-scene-taste_context')
    expect(implicitPill).toHaveAttribute('data-dependency-kind', 'implicit')
    expect(implicitPill.className).toContain('border-dashed')
    expect(implicitPill).toHaveTextContent('taste_context')
    expect(implicitPill).toHaveTextContent('← extract.output')
    expect(implicitPill).toHaveTextContent('implicit')

    // Explicit step_output binding (backed by depends_on) stays solid
    const explicitBinding = screen.getByTestId('step-binding-scene-story_context_json')
    expect(explicitBinding).toHaveAttribute('data-dependency-kind', 'explicit')
    expect(explicitBinding.className).toContain('border-solid')

    // Interactive Check Conformance trigger
    fireEvent.click(screen.getByTestId('check-conformance-btn'))
    expect(onCheck).toHaveBeenCalledTimes(1)
  })

  it('overlays conformance pass/fail summary bar and per-step error/warning findings', () => {
    const failingConformance: RecipeConformanceDTO = {
      schema_version: 'promptrepo.recipe.v0.1',
      conformant: false,
      valid: true,
      order: ['format', 'story', 'extract', 'scene'],
      findings: [
        {
          code: 'UNKNOWN_BINDING_INPUT',
          severity: 'error',
          step: 'scene',
          field: 'taste_context',
          message: 'Input "taste_context" is not declared on project-intent contract.',
        },
        {
          code: 'IMPLICIT_STEP_DEPENDENCY',
          severity: 'warning',
          step: 'scene',
          field: 'taste_context',
          message: 'Step "scene" binds output of "extract" without declaring depends_on.',
        },
      ],
    }

    const { rerender } = render(
      <MemoryRouter>
        <RecipePipeline
          repoId="official"
          recipe={SAMPLE_RECIPE}
          conformance={failingConformance}
          onCheckConformance={() => {}}
        />
      </MemoryRouter>,
    )

    const summary = screen.getByTestId('conformance-summary-bar')
    expect(summary).toHaveAttribute('data-conformant', 'false')
    expect(summary).toHaveTextContent('Conformance Issues Found')
    expect(summary).toHaveTextContent('1 error')
    expect(summary).toHaveTextContent('1 warning')

    fireEvent.click(screen.getByTestId('recipe-view-detailed'))

    const stepBadges = screen.getByTestId('step-finding-badges-scene')
    expect(stepBadges).toHaveTextContent('1 error')
    expect(stepBadges).toHaveTextContent('1 warning')

    const findingsList = screen.getByTestId('step-findings-list-scene')
    expect(findingsList).toHaveTextContent('UNKNOWN_BINDING_INPUT')
    expect(findingsList).toHaveTextContent(
      'Input "taste_context" is not declared on project-intent contract.',
    )
    expect(findingsList).toHaveTextContent('IMPLICIT_STEP_DEPENDENCY')

    // Passing state
    rerender(
      <MemoryRouter>
        <RecipePipeline
          repoId="official"
          recipe={SAMPLE_RECIPE}
          conformance={{
            conformant: true,
            valid: true,
            order: ['format', 'story', 'extract', 'scene'],
            findings: [],
          }}
          onCheckConformance={() => {}}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('conformance-summary-bar')).toHaveAttribute(
      'data-conformant',
      'true',
    )
    expect(screen.getByTestId('conformance-summary-bar')).toHaveTextContent('Conformance Passed')
    expect(screen.queryByTestId('step-findings-list-scene')).not.toBeInTheDocument()
  })

  it('invokes POST /api/v1/repos/{r}/recipes/{id}:check from RecipesPage and overlays findings', async () => {
    const frontendTaste: RecipeDetailDTO = {
      id: 'frontend-taste-v1',
      schema_version: 'promptrepo.recipe.v0.1',
      rel_path: 'recipes/frontend-taste-v1.json',
      has_cycle: false,
      layers: [['extract'], ['brief'], ['review']],
      steps: [
        {
          id: 'extract',
          ref: 'promptrepo://official/design/taste-extract-beta@1.0.0-beta.1?locale=en',
          layer: 0,
        },
        {
          id: 'brief',
          ref: 'promptrepo://official/design/frontend-taste-brief-beta@1.0.0-beta.1?locale=en',
          bindings: [{ input: 'taste_context', source_kind: 'step_output', from_step: 'extract' }],
          layer: 1,
        },
        {
          id: 'review',
          ref: 'promptrepo://official/design/frontend-taste-review-beta@1.0.0-beta.1?locale=en',
          bindings: [{ input: 'design_brief', source_kind: 'step_output', from_step: 'brief' }],
          layer: 2,
        },
      ],
      edges: [
        { from: 'extract', to: 'brief', kind: 'implicit', field: 'taste_context' },
        { from: 'brief', to: 'review', kind: 'implicit', field: 'design_brief' },
      ],
    }

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/repos/official/recipes') {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'frontend-taste-v1',
                rel_path: 'recipes/frontend-taste-v1.json',
                step_count: 3,
                edge_count: 2,
                has_cycle: false,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/repos/official/recipes/frontend-taste-v1') {
        return new Response(JSON.stringify(frontendTaste), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/repos/official/recipes/frontend-taste-v1:check' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            recipe_id: 'frontend-taste-v1',
            conformance: {
              conformant: false,
              valid: true,
              order: ['extract', 'brief', 'review'],
              findings: [
                {
                  code: 'IMPLICIT_STEP_OUTPUT',
                  severity: 'warning',
                  step: 'brief',
                  field: 'taste_context',
                  message: 'Depends on extract via step_output without depends_on.',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 404 })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/recipes/official/frontend-taste-v1']}>
          <Routes>
            <Route element={<Outlet context={{ activeRepoId: 'official', repos: [] }} />}>
              <Route path="/recipes/:repo/:id" element={<RecipesPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('recipe-compact-flow')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('recipe-view-detailed'))
    await waitFor(() => {
      expect(screen.getByTestId('step-binding-brief-taste_context')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('check-conformance-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('conformance-summary-bar')).toBeInTheDocument()
    })

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/repos/official/recipes/frontend-taste-v1:check',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(screen.getByTestId('step-findings-list-brief')).toHaveTextContent(
      'Depends on extract via step_output without depends_on.',
    )
  })
})
