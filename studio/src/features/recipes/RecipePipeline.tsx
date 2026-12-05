import { useMemo } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Workflow,
} from 'lucide-react'
import type { RecipeConformanceDTO, RecipeDetailDTO, RecipeEdgeDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { RecipeStepCard } from './RecipeStepCard'
import { computePipelineLayers, groupFindingsByStep } from './recipeUtils'

interface RecipePipelineProps {
  repoId: string
  recipe: RecipeDetailDTO
  conformance?: RecipeConformanceDTO | null
  checking?: boolean
  checkError?: string | null
  onCheckConformance: () => void
}

function InterLayerConnector({ edges }: { edges: RecipeEdgeDTO[] }) {
  if (edges.length === 0) {
    return (
      <div className="flex items-center justify-center py-2">
        <div className="h-5 w-px bg-[var(--border-hairline)]" />
      </div>
    )
  }

  const hasImplicit = edges.some((e) => e.kind === 'implicit')
  const hasExplicit = edges.some((e) => e.kind === 'explicit')

  return (
    <div
      data-testid="pipeline-layer-connector"
      className="flex flex-col items-center gap-1.5 py-2"
    >
      <div
        className={`h-3.5 border-l-2 ${
          hasImplicit && !hasExplicit
            ? 'border-dashed border-[var(--amber-border)]'
            : 'border-solid border-[var(--border-strong)]'
        }`}
      />
      <div className="flex flex-wrap items-center justify-center gap-1.5 px-2">
        {edges.map((edge, idx) => {
          const isImplicit = edge.kind === 'implicit'
          return (
            <span
              key={`${edge.from}-${edge.to}-${edge.field ?? idx}`}
              data-edge-kind={edge.kind}
              className={
                isImplicit
                  ? 'inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--amber-border)] bg-[var(--amber-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--amber)]'
                  : 'inline-flex items-center gap-1 rounded-full border border-solid border-[var(--border-strong)] bg-[var(--bg-panel)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]'
              }
            >
              <span>{edge.from}</span>
              <ArrowDown className="h-2.5 w-2.5 shrink-0" />
              <span>{edge.to}</span>
              {isImplicit && <span className="uppercase opacity-90">· implicit</span>}
            </span>
          )
        })}
      </div>
      <div
        className={`h-3.5 border-l-2 ${
          hasImplicit && !hasExplicit
            ? 'border-dashed border-[var(--amber-border)]'
            : 'border-solid border-[var(--border-strong)]'
        }`}
      />
    </div>
  )
}

export function RecipePipeline({
  repoId,
  recipe,
  conformance,
  checking = false,
  checkError = null,
  onCheckConformance,
}: RecipePipelineProps) {
  const activeConformance = conformance ?? recipe.conformance ?? null
  const layers = useMemo(() => computePipelineLayers(recipe), [recipe])
  const groupedFindings = useMemo(
    () => groupFindingsByStep(activeConformance?.findings),
    [activeConformance?.findings],
  )

  const explicitEdgeCount = useMemo(
    () => (recipe.edges ?? []).filter((e) => e.kind === 'explicit').length,
    [recipe.edges],
  )
  const implicitEdgeCount = useMemo(
    () => (recipe.edges ?? []).filter((e) => e.kind === 'implicit').length,
    [recipe.edges],
  )

  const conformancePassed =
    activeConformance !== null &&
    activeConformance.conformant &&
    activeConformance.valid &&
    groupedFindings.errorCount === 0

  const presetEntries = useMemo(
    () => Object.entries(recipe.presets ?? {}),
    [recipe.presets],
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Pipeline header bar */}
      <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-5 py-3.5">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Workflow className="h-4 w-4 text-[var(--text-muted)]" />
            <h1 className="font-mono text-sm font-semibold text-[var(--text-primary)]">
              {recipe.title || recipe.id}
            </h1>
            {recipe.title && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">{recipe.id}</span>
            )}
            <Badge tone="neutral" title="Recipes are inspected as read-only vertical pipelines">
              <Lock className="h-2.5 w-2.5" />
              Read-only
            </Badge>
            {recipe.schema_version && (
              <Badge tone="neutral" className="font-mono">
                {recipe.schema_version}
              </Badge>
            )}
            {recipe.has_cycle && (
              <Badge tone="danger">
                <AlertCircle className="h-3 w-3" />
                Cycle Detected
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[var(--text-secondary)]">
            <span className="font-mono text-[var(--text-muted)]">{recipe.rel_path}</span>
            <span>·</span>
            <span>
              {recipe.steps.length} {recipe.steps.length === 1 ? 'step' : 'steps'} in{' '}
              {layers.length} {layers.length === 1 ? 'layer' : 'layers'}
            </span>
            <span>·</span>
            <span>{explicitEdgeCount} explicit</span>
            <span className={implicitEdgeCount > 0 ? 'font-medium text-[var(--amber)]' : ''}>
              {implicitEdgeCount} implicit
            </span>
          </div>

          {recipe.summary && (
            <p className="max-w-2xl text-xs text-[var(--text-secondary)]">{recipe.summary}</p>
          )}
        </div>

        <Button
          variant="primary"
          size="sm"
          className="shrink-0"
          disabled={checking}
          onClick={onCheckConformance}
          data-testid="check-conformance-btn"
        >
          {checking ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5" />
          )}
          {checking ? 'Checking…' : 'Check Conformance'}
        </Button>
      </div>

      {/* Legend strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-5 py-2 text-[11px] text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0 w-5 border-t-2 border-solid border-[var(--border-strong)]" />
            <span>Explicit depends_on</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--amber)]">
            <span className="inline-block h-0 w-5 border-t-2 border-dashed border-[var(--amber-border)]" />
            <span>Implicit step_output binding</span>
          </span>
        </div>
        <span className="font-mono text-[10px]">
          Click any step ref to inspect its prompt &amp; contract
        </span>
      </div>

      {/* Scrollable pipeline body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto max-w-4xl space-y-4">
          {checkError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-xs text-[var(--danger)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">Conformance check request failed</div>
                <p className="mt-0.5 text-[11px] opacity-90">{checkError}</p>
              </div>
            </div>
          )}

          {/* Conformance overlay summary bar */}
          {activeConformance && (
            <section
              data-testid="conformance-summary-bar"
              data-conformant={conformancePassed ? 'true' : 'false'}
              className={`rounded-lg border px-4 py-3 text-xs ${
                conformancePassed
                  ? 'border-[var(--emerald-border)] bg-[var(--emerald-bg)]'
                  : 'border-[var(--danger-border)] bg-[var(--danger-bg)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {conformancePassed ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--emerald)]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[var(--danger)]" />
                  )}
                  <span
                    className={`font-semibold ${
                      conformancePassed ? 'text-[var(--emerald)]' : 'text-[var(--danger)]'
                    }`}
                  >
                    {conformancePassed ? 'Conformance Passed' : 'Conformance Issues Found'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={activeConformance.valid ? 'emerald' : 'danger'}>
                    {activeConformance.valid ? 'DAG Valid' : 'DAG Invalid'}
                  </Badge>
                  <Badge tone={groupedFindings.errorCount > 0 ? 'danger' : 'neutral'}>
                    {groupedFindings.errorCount}{' '}
                    {groupedFindings.errorCount === 1 ? 'error' : 'errors'}
                  </Badge>
                  <Badge tone={groupedFindings.warningCount > 0 ? 'amber' : 'neutral'}>
                    {groupedFindings.warningCount}{' '}
                    {groupedFindings.warningCount === 1 ? 'warning' : 'warnings'}
                  </Badge>
                </div>
              </div>

              {activeConformance.order && activeConformance.order.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1 font-mono text-[11px] text-[var(--text-secondary)]">
                  <span className="text-[var(--text-muted)]">Topological order:</span>
                  {activeConformance.order.map((stepId, idx) => (
                    <span key={stepId} className="inline-flex items-center gap-1">
                      <span className="rounded bg-[var(--bg-panel)] px-1.5 py-0.5 text-[var(--text-primary)]">
                        {stepId}
                      </span>
                      {idx < activeConformance.order!.length - 1 && (
                        <span className="text-[var(--text-muted)]">→</span>
                      )}
                    </span>
                  ))}
                </div>
              )}

              {groupedFindings.recipeLevel.length > 0 && (
                <div className="mt-2.5 space-y-1">
                  {groupedFindings.recipeLevel.map((finding, idx) => (
                    <div
                      key={`${finding.code}-${idx}`}
                      className="rounded border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="font-mono font-semibold uppercase text-[var(--danger)]">
                        {finding.severity} · {finding.code}
                      </span>
                      <span className="ml-2 text-[var(--text-primary)]">{finding.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Vertical topological layers */}
          {layers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)] p-8 text-center text-xs text-[var(--text-muted)]">
              This recipe declares no pipeline steps.
            </div>
          ) : (
            <div data-testid="recipe-pipeline-layers" className="flex flex-col">
              {layers.map((layer, idx) => {
                const targetIds = new Set(layer.steps.map((s) => s.id))
                const incomingLayerEdges =
                  idx === 0 ? [] : (recipe.edges ?? []).filter((e) => targetIds.has(e.to))

                return (
                  <div key={layer.layerIndex} data-testid={`pipeline-layer-${layer.layerIndex}`}>
                    {idx > 0 && <InterLayerConnector edges={incomingLayerEdges} />}

                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/45 p-3">
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Layer {layer.layerIndex}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {layer.steps.length} {layer.steps.length === 1 ? 'step' : 'steps'}
                        </span>
                      </div>

                      <div
                        className={`grid gap-3 ${
                          layer.steps.length > 1 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                        }`}
                      >
                        {layer.steps.map((step) => (
                          <RecipeStepCard
                            key={step.id}
                            repoId={repoId}
                            step={step}
                            edges={recipe.edges ?? []}
                            findings={groupedFindings.byStep[step.id]}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Read-only presets preview if present */}
          {presetEntries.length > 0 && (
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-3.5 text-xs">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Recipe Presets ({presetEntries.length})
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {presetEntries.map(([name, values]) => (
                  <div
                    key={name}
                    className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5"
                  >
                    <div className="font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                      {name}
                    </div>
                    <pre className="mt-1 overflow-x-auto font-mono text-[10px] text-[var(--text-secondary)]">
                      {JSON.stringify(values, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
