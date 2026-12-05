import type {
  RecipeBindingDTO,
  RecipeDetailDTO,
  RecipeEdgeDTO,
  RecipeFindingDTO,
  RecipeStepDTO,
} from '../../api/types.gen'

export interface ParsedPromptRepoRef {
  raw: string
  repo: string
  pkg: string
  id: string
  version?: string
  role?: string
  locale?: string
  shortRef: string
}

/**
 * Parses a canonical promptrepo:// URI such as:
 *   promptrepo://official/video/ai-film-multi-profile-production@1.0.0?role=project-intent&locale=en
 */
export function parsePromptRepoRef(ref: string): ParsedPromptRepoRef | null {
  const trimmed = ref.trim()
  if (!trimmed.startsWith('promptrepo://')) {
    return null
  }
  const rest = trimmed.slice('promptrepo://'.length)
  const qIdx = rest.indexOf('?')
  const pathPart = qIdx >= 0 ? rest.slice(0, qIdx) : rest
  const queryPart = qIdx >= 0 ? rest.slice(qIdx + 1) : ''

  const segments = pathPart.split('/').filter((s) => s.length > 0)
  if (segments.length < 3) {
    return null
  }

  const [repo, pkg, idWithVersion] = segments
  const atIdx = idWithVersion.indexOf('@')
  const id = atIdx >= 0 ? idWithVersion.slice(0, atIdx) : idWithVersion
  const version = atIdx >= 0 ? idWithVersion.slice(atIdx + 1) || undefined : undefined
  if (!repo || !pkg || !id) {
    return null
  }

  const sp = new URLSearchParams(queryPart)
  const role = sp.get('role')?.trim() || undefined
  const locale = sp.get('locale')?.trim() || undefined

  return {
    raw: trimmed,
    repo,
    pkg,
    id,
    version,
    role,
    locale,
    shortRef: version ? `${pkg}/${id}@${version}` : `${pkg}/${id}`,
  }
}

export interface PipelineLayer {
  layerIndex: number
  steps: RecipeStepDTO[]
}

/**
 * Organizes recipe steps into ordered vertical topological layers.
 * Prefers server-computed `recipe.layers` when present, falling back to `step.layer`.
 */
export function computePipelineLayers(recipe: RecipeDetailDTO): PipelineLayer[] {
  const steps = recipe.steps ?? []
  const byId = new Map<string, RecipeStepDTO>()
  for (const step of steps) {
    byId.set(step.id, step)
  }

  if (Array.isArray(recipe.layers) && recipe.layers.length > 0) {
    const seen = new Set<string>()
    const layers: PipelineLayer[] = []
    recipe.layers.forEach((ids, idx) => {
      const layerSteps: RecipeStepDTO[] = []
      for (const stepId of ids) {
        const step = byId.get(stepId)
        if (step && !seen.has(stepId)) {
          seen.add(stepId)
          layerSteps.push(step)
        }
      }
      if (layerSteps.length > 0) {
        layers.push({ layerIndex: idx, steps: layerSteps })
      }
    })
    const remaining = steps.filter((s) => !seen.has(s.id))
    if (remaining.length > 0) {
      layers.push({ layerIndex: layers.length, steps: remaining })
    }
    return layers
  }

  const grouped = new Map<number, RecipeStepDTO[]>()
  for (const step of steps) {
    const idx = Number.isFinite(step.layer) ? step.layer : 0
    const bucket = grouped.get(idx) ?? []
    bucket.push(step)
    grouped.set(idx, bucket)
  }

  return Array.from(grouped.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([layerIndex, layerSteps]) => ({ layerIndex, steps: layerSteps }))
}

export interface StepOutputBindingPill {
  key: string
  input: string
  fromStep: string
  fromField: string
  implicit: boolean
}

export interface StepDependencySummary {
  explicitDeps: string[]
  stepOutputBindings: StepOutputBindingPill[]
  otherBindings: RecipeBindingDTO[]
}

/**
 * Separates explicit `depends_on` connectors from `step_output` binding pills,
 * explicitly flagging hidden implicit dependencies where `from_step` is absent
 * from `depends_on` (or marked `kind: "implicit"` in `recipe.edges`).
 */
export function classifyStepDependencies(
  step: RecipeStepDTO,
  edges: RecipeEdgeDTO[],
): StepDependencySummary {
  const incomingEdges = (edges ?? []).filter((e) => e.to === step.id)
  const explicitSet = new Set<string>(step.depends_on ?? [])
  const implicitEdgeSources = new Set<string>()

  for (const edge of incomingEdges) {
    if (edge.kind === 'explicit') {
      explicitSet.add(edge.from)
    } else if (edge.kind === 'implicit') {
      implicitEdgeSources.add(edge.from)
    }
  }

  const stepOutputBindings: StepOutputBindingPill[] = []
  const otherBindings: RecipeBindingDTO[] = []
  const coveredImplicitKeys = new Set<string>()

  for (const binding of step.bindings ?? []) {
    if (binding.source_kind === 'step_output' && binding.from_step) {
      const fromField = binding.from_field?.trim() || 'output'
      const isImplicit =
        !explicitSet.has(binding.from_step) || implicitEdgeSources.has(binding.from_step)
      const dedupeKey = `${binding.from_step}:${binding.input}`
      coveredImplicitKeys.add(dedupeKey)
      stepOutputBindings.push({
        key: `${binding.input}:${binding.from_step}:${fromField}`,
        input: binding.input,
        fromStep: binding.from_step,
        fromField,
        implicit: isImplicit,
      })
    } else {
      otherBindings.push(binding)
    }
  }

  for (const edge of incomingEdges) {
    if (edge.kind !== 'implicit') continue
    const inputName = edge.field?.trim() || 'input'
    const dedupeKey = `${edge.from}:${inputName}`
    if (!coveredImplicitKeys.has(dedupeKey)) {
      stepOutputBindings.push({
        key: `edge:${edge.from}:${inputName}`,
        input: inputName,
        fromStep: edge.from,
        fromField: 'output',
        implicit: true,
      })
    }
  }

  return {
    explicitDeps: Array.from(explicitSet),
    stepOutputBindings,
    otherBindings,
  }
}

export interface GroupedConformanceFindings {
  byStep: Record<string, RecipeFindingDTO[]>
  recipeLevel: RecipeFindingDTO[]
  errorCount: number
  warningCount: number
}

export function groupFindingsByStep(
  findings: RecipeFindingDTO[] | undefined,
): GroupedConformanceFindings {
  const byStep: Record<string, RecipeFindingDTO[]> = {}
  const recipeLevel: RecipeFindingDTO[] = []
  let errorCount = 0
  let warningCount = 0

  for (const f of findings ?? []) {
    const sev = f.severity.toLowerCase()
    if (sev === 'error') errorCount += 1
    else if (sev === 'warning') warningCount += 1

    if (f.step) {
      byStep[f.step] = [...(byStep[f.step] ?? []), f]
    } else {
      recipeLevel.push(f)
    }
  }

  return { byStep, recipeLevel, errorCount, warningCount }
}
