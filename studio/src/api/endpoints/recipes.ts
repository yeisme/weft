import { encodePathSegment, request } from '../client'
import type {
  CheckRecipeResponse,
  ListRecipesResponse,
  RecipeConformanceDTO,
  RecipeDetailDTO,
  RecipeSummaryDTO,
} from '../types.gen'

const BASE = '/api/v1'

type RawRecipeListItem = Partial<RecipeSummaryDTO> & {
  id: string
  rel_path: string
  steps?: unknown[]
  edges?: unknown[]
}

function normalizeSummary(item: RawRecipeListItem): RecipeSummaryDTO {
  return {
    id: item.id,
    schema_version: item.schema_version,
    rel_path: item.rel_path,
    title: item.title,
    summary: item.summary,
    step_count: item.step_count ?? (Array.isArray(item.steps) ? item.steps.length : 0),
    edge_count: item.edge_count ?? (Array.isArray(item.edges) ? item.edges.length : 0),
    has_cycle: Boolean(item.has_cycle),
  }
}

export async function listRecipes(
  repoId: string,
  signal?: AbortSignal,
): Promise<ListRecipesResponse> {
  const res = await request<{ items?: RawRecipeListItem[] | null }>(
    `${BASE}/repos/${encodePathSegment(repoId)}/recipes`,
    { signal },
  )
  const rawItems = Array.isArray(res?.items) ? res.items : []
  return { items: rawItems.map(normalizeSummary) }
}

export async function getRecipe(
  repoId: string,
  recipeId: string,
  signal?: AbortSignal,
): Promise<RecipeDetailDTO> {
  const res = await request<RecipeDetailDTO>(
    `${BASE}/repos/${encodePathSegment(repoId)}/recipes/${encodePathSegment(recipeId)}`,
    { signal },
  )
  return {
    ...res,
    steps: Array.isArray(res.steps) ? res.steps : [],
    edges: Array.isArray(res.edges) ? res.edges : [],
    layers: Array.isArray(res.layers) ? res.layers : undefined,
    has_cycle: Boolean(res.has_cycle),
  }
}

function isCheckRecipeEnvelope(
  raw: CheckRecipeResponse | RecipeConformanceDTO,
): raw is CheckRecipeResponse {
  return 'conformance' in raw && Boolean(raw.conformance) && typeof raw.conformance === 'object'
}

export async function checkRecipe(
  repoId: string,
  recipeId: string,
  signal?: AbortSignal,
): Promise<CheckRecipeResponse> {
  const res = await request<CheckRecipeResponse | RecipeConformanceDTO>(
    `${BASE}/repos/${encodePathSegment(repoId)}/recipes/${encodePathSegment(recipeId)}:check`,
    {
      method: 'POST',
      signal,
    },
  )

  if (isCheckRecipeEnvelope(res)) {
    return {
      recipe_id: res.recipe_id || recipeId,
      conformance: {
        ...res.conformance,
        order: Array.isArray(res.conformance.order) ? res.conformance.order : [],
        findings: Array.isArray(res.conformance.findings) ? res.conformance.findings : [],
      },
    }
  }

  return {
    recipe_id: recipeId,
    conformance: {
      ...res,
      order: Array.isArray(res.order) ? res.order : [],
      findings: Array.isArray(res.findings) ? res.findings : [],
    },
  }
}
