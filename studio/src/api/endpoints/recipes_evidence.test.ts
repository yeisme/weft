import { afterEach, describe, expect, it, vi } from 'vitest'
import * as evidenceModule from './evidence'
import { listEvidence, recordEvidence } from './evidence'
import { checkRecipe, getRecipe, listRecipes } from './recipes'

afterEach(() => {
  vi.restoreAllMocks()
})

function mockJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Recipes & Immutable Evidence API clients', () => {
  it('calls recipe list, detail, and :check endpoints and handles both conformance response shapes', async () => {
    const calls: Array<{ url: string; method?: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      calls.push({ url, method: init?.method })

      if (url.endsWith('/recipes')) {
        return mockJson({
          items: [
            {
              id: 'frontend-taste-v1',
              rel_path: 'recipes/frontend-taste-v1.json',
              step_count: 3,
              edge_count: 2,
              has_cycle: false,
            },
          ],
        })
      }
      if (url.endsWith('/recipes/frontend-taste-v1')) {
        return mockJson({
          id: 'frontend-taste-v1',
          rel_path: 'recipes/frontend-taste-v1.json',
          steps: [],
          edges: [],
          has_cycle: false,
        })
      }
      if (url.endsWith('/recipes/frontend-taste-v1:check')) {
        return mockJson({
          recipe_id: 'frontend-taste-v1',
          conformance: {
            conformant: true,
            valid: true,
            order: ['extract', 'brief', 'review'],
            findings: [],
          },
        })
      }
      if (url.endsWith('/recipes/research-summary:check')) {
        // Also tolerate flat RecipeConformanceDTO response
        return mockJson({
          conformant: false,
          valid: true,
          order: ['research', 'summary'],
          findings: [
            {
              code: 'IMPLICIT_DEPENDENCY',
              severity: 'warning',
              step: 'summary',
              message: 'Implicit step_output dependency on research',
            },
          ],
        })
      }
      return mockJson({}, 404)
    })

    const listed = await listRecipes('official')
    expect(listed.items).toHaveLength(1)
    expect(listed.items[0].id).toBe('frontend-taste-v1')

    const detail = await getRecipe('official', 'frontend-taste-v1')
    expect(detail.steps).toEqual([])
    expect(detail.edges).toEqual([])

    const checkedWrapped = await checkRecipe('official', 'frontend-taste-v1')
    expect(checkedWrapped.recipe_id).toBe('frontend-taste-v1')
    expect(checkedWrapped.conformance.conformant).toBe(true)

    const checkedFlat = await checkRecipe('official', 'research-summary')
    expect(checkedFlat.recipe_id).toBe('research-summary')
    expect(checkedFlat.conformance.conformant).toBe(false)
    expect(checkedFlat.conformance.findings).toHaveLength(1)

    expect(calls.map((c) => `${c.method ?? 'GET'} ${c.url}`)).toEqual([
      'GET /api/v1/repos/official/recipes',
      'GET /api/v1/repos/official/recipes/frontend-taste-v1',
      'POST /api/v1/repos/official/recipes/frontend-taste-v1:check',
      'POST /api/v1/repos/official/recipes/research-summary:check',
    ])
  })

  it('exposes strictly read + append-only evidence API (list, summary + POST record, zero update/delete)', async () => {
    const exportedKeys = Object.keys(evidenceModule).sort()
    expect(exportedKeys).toEqual(['getEvidenceSummary', 'listEvidence', 'recordEvidence'])

    const calls: Array<{ url: string; method?: string; body?: unknown }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push({ url: String(input), method: init?.method, body: init?.body })
      if (init?.method === 'POST') {
        return mockJson(
          {
            id: 'ev_01',
            output_asset_id: 'ast_01',
            solution_ref: 'promptrepo://official/image/demo@1.0.0-beta.1',
            role: 'main',
            locale: 'en',
            template_digest: 'sha256:abc',
            variables_redacted_json: { subject: 'hero' },
            variables_digest: 'sha256:def',
            canonical: false,
            qa_status: 'pending',
            created_at: '2026-12-05T12:00:00Z',
          },
          201,
        )
      }
      return mockJson({ items: [] })
    })

    await listEvidence({
      asset_id: 'ast_01',
      solution_ref: 'promptrepo://official/image/demo@1.0.0-beta.1',
      role: 'main',
      qa: 'approved',
    })

    const created = await recordEvidence({
      output_asset_id: 'ast_01',
      solution_ref: 'promptrepo://official/image/demo@1.0.0-beta.1',
      role: 'main',
      locale: 'en',
      template_digest: 'sha256:abc',
      variables: { subject: 'hero' },
      canonical: false,
    })

    expect(created.id).toBe('ev_01')
    expect(calls[0].url).toContain('/api/v1/vault/evidence?')
    expect(calls[0].url).toContain('asset_id=ast_01')
    expect(calls[0].url).toContain('role=main')
    expect(calls[0].url).toContain('qa=approved')
    expect(calls[1].url).toBe('/api/v1/vault/evidence')
    expect(calls[1].method).toBe('POST')
  })
})
