import { Link } from 'react-router-dom'
import { AlertCircle, AlertTriangle, ArrowDown, ArrowRight, ArrowUpRight } from 'lucide-react'
import type { RecipeEdgeDTO, RecipeFindingDTO } from '../../api/types.gen'
import { buildDesignerUrl } from '../../app/router'
import { parsePromptRepoRef, type PipelineLayer } from './recipeUtils'

export function InterLayerConnector({ edges }: { edges: RecipeEdgeDTO[] }) {
  if (edges.length === 0) {
    return (
      <div className="flex items-center justify-center py-2">
        <div className="h-5 w-px bg-[var(--border-hairline)]" />
      </div>
    )
  }

  const hasImplicit = edges.some((e) => e.kind === 'implicit')
  const hasExplicit = edges.some((e) => e.kind === 'explicit')
  const lineClass =
    hasImplicit && !hasExplicit
      ? 'border-dashed border-[var(--amber-border)]'
      : 'border-solid border-[var(--border-strong)]'

  return (
    <div
      data-testid="pipeline-layer-connector"
      className="flex flex-col items-center gap-1.5 py-2"
    >
      <div className={`h-3.5 border-l-2 ${lineClass}`} />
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
      <div className={`h-3.5 border-l-2 ${lineClass}`} />
    </div>
  )
}

interface RecipeCompactFlowProps {
  repoId: string
  layers: PipelineLayer[]
  edges: RecipeEdgeDTO[]
  findingsByStep: Record<string, RecipeFindingDTO[]>
}

export function RecipeCompactFlow({
  repoId,
  layers,
  edges,
  findingsByStep,
}: RecipeCompactFlowProps) {
  const implicitTargets = new Set(
    edges.filter((e) => e.kind === 'implicit').map((e) => e.to),
  )

  return (
    <div
      data-testid="recipe-compact-flow"
      className="flex flex-wrap items-stretch gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4"
    >
      {layers.map((layer, idx) => (
        <div key={layer.layerIndex} className="flex items-center gap-2.5">
          <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
            <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              L{layer.layerIndex}
            </span>
            <div className="flex flex-col gap-1.5">
              {layer.steps.map((step) => {
                const parsed = parsePromptRepoRef(step.ref)
                const effectiveRole = step.role || parsed?.role || 'main'
                const effectiveLocale = step.locale || parsed?.locale
                const href = parsed
                  ? buildDesignerUrl({
                      repo: parsed.repo || repoId,
                      pkg: parsed.pkg,
                      id: parsed.id,
                      role: effectiveRole,
                      locale: effectiveLocale && effectiveLocale !== 'en' ? effectiveLocale : undefined,
                    })
                  : null
                const stepFindings = findingsByStep[step.id] ?? []
                const hasError = stepFindings.some((f) => f.severity.toLowerCase() === 'error')
                const hasWarn = stepFindings.some((f) => f.severity.toLowerCase() === 'warning')
                const isImplicit = implicitTargets.has(step.id)

                const cardClasses = `group flex min-w-[140px] max-w-[190px] flex-col gap-0.5 rounded-md border px-2.5 py-1.5 text-left transition-colors ${
                  hasError
                    ? 'border-[var(--danger-border)] bg-[var(--danger-bg)]'
                    : hasWarn
                      ? 'border-[var(--amber-border)] bg-[var(--amber-bg)]'
                      : isImplicit
                        ? 'border-dashed border-[var(--amber-border)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-panel)] hover:border-[var(--info-border)]'
                }`

                const inner = (
                  <>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                        {step.id}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {hasError && <AlertCircle className="h-3 w-3 text-[var(--danger)]" />}
                        {!hasError && hasWarn && (
                          <AlertTriangle className="h-3 w-3 text-[var(--amber)]" />
                        )}
                        {href && (
                          <ArrowUpRight className="h-3 w-3 text-[var(--text-muted)] group-hover:text-[var(--info)]" />
                        )}
                      </div>
                    </div>
                    <span className="truncate font-mono text-[9px] text-[var(--text-muted)]">
                      {parsed ? `${parsed.pkg}/${parsed.id}` : step.ref}
                    </span>
                  </>
                )

                return href ? (
                  <Link key={step.id} to={href} title={step.ref} className={cardClasses}>
                    {inner}
                  </Link>
                ) : (
                  <div key={step.id} title={step.ref} className={cardClasses}>
                    {inner}
                  </div>
                )
              })}
            </div>
          </div>

          {idx < layers.length - 1 && (
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          )}
        </div>
      ))}
    </div>
  )
}
