import { Link } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  GitCommitHorizontal,
  Info,
  Link2,
} from 'lucide-react'
import type { RecipeEdgeDTO, RecipeFindingDTO, RecipeStepDTO } from '../../api/types.gen'
import { buildDesignerUrl } from '../../app/router'
import { Badge } from '../../components/ui/Badge'
import { classifyStepDependencies, parsePromptRepoRef } from './recipeUtils'

interface RecipeStepCardProps {
  repoId: string
  step: RecipeStepDTO
  edges: RecipeEdgeDTO[]
  findings?: RecipeFindingDTO[]
}

function formatOtherBindingValue(binding: {
  source_kind: string
  from_step?: string
  from_field?: string
  literal?: unknown
}): string {
  if (binding.from_field) {
    return `${binding.source_kind}:${binding.from_field}`
  }
  if (binding.from_step) {
    return `${binding.source_kind}:${binding.from_step}`
  }
  if (binding.literal !== undefined) {
    const str = typeof binding.literal === 'string' ? binding.literal : JSON.stringify(binding.literal)
    return `literal:${str.length > 28 ? `${str.slice(0, 28)}…` : str}`
  }
  return binding.source_kind
}

export function RecipeStepCard({ repoId, step, edges, findings = [] }: RecipeStepCardProps) {
  const parsed = parsePromptRepoRef(step.ref)
  const effectiveRole = step.role || parsed?.role || 'main'
  const effectiveLocale = step.locale || parsed?.locale
  const deps = classifyStepDependencies(step, edges)

  const errorCount = findings.filter((f) => f.severity.toLowerCase() === 'error').length
  const warningCount = findings.filter((f) => f.severity.toLowerCase() === 'warning').length

  const designerHref = parsed
    ? buildDesignerUrl({
        repo: parsed.repo || repoId,
        pkg: parsed.pkg,
        id: parsed.id,
        role: effectiveRole,
        locale: effectiveLocale && effectiveLocale !== 'en' ? effectiveLocale : undefined,
      })
    : null

  const borderClass =
    errorCount > 0
      ? 'border-[var(--danger-border)]'
      : warningCount > 0
        ? 'border-[var(--amber-border)]'
        : 'border-[var(--border-strong)]'

  return (
    <article
      data-testid={`recipe-step-${step.id}`}
      className={`flex flex-col rounded-lg border bg-[var(--bg-panel)] p-3.5 text-xs transition-colors ${borderClass}`}
    >
      {/* Header row: step id, role/locale badges, per-step finding summary */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-5 items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 font-mono text-[10px] font-semibold text-[var(--text-muted)]">
            L{step.layer}
          </span>
          <h3 className="truncate font-mono text-sm font-semibold text-[var(--text-primary)]">
            {step.id}
          </h3>
          <Badge tone="info" className="font-mono" title="Target template role">
            {effectiveRole}
          </Badge>
          {effectiveLocale && (
            <Badge tone="neutral" className="font-mono" title="Template locale">
              {effectiveLocale}
            </Badge>
          )}
        </div>

        {(errorCount > 0 || warningCount > 0) && (
          <div className="flex items-center gap-1" data-testid={`step-finding-badges-${step.id}`}>
            {errorCount > 0 && (
              <Badge tone="danger">
                <AlertCircle className="h-3 w-3" />
                {errorCount} {errorCount === 1 ? 'error' : 'errors'}
              </Badge>
            )}
            {warningCount > 0 && (
              <Badge tone="amber">
                <AlertTriangle className="h-3 w-3" />
                {warningCount} {warningCount === 1 ? 'warning' : 'warnings'}
              </Badge>
            )}
          </div>
        )}
      </div>

      {/* Short promptrepo:// ref jumping directly to Designer */}
      <div className="mt-2 flex items-center gap-1.5">
        {designerHref && parsed ? (
          <Link
            to={designerHref}
            title={step.ref}
            data-testid={`step-ref-link-${step.id}`}
            className="group inline-flex min-w-0 items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Link2 className="h-3 w-3 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--info)]" />
            <span className="truncate">{parsed.shortRef}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--text-primary)]" />
          </Link>
        ) : (
          <span
            title={step.ref}
            className="inline-flex min-w-0 items-center gap-1 rounded border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2 py-1 font-mono text-[11px] text-[var(--amber)]"
          >
            <Link2 className="h-3 w-3 shrink-0" />
            <span className="truncate">{step.ref}</span>
          </span>
        )}
      </div>

      {/* Explicit depends_on connectors vs implicit step_output binding pills */}
      {(deps.explicitDeps.length > 0 ||
        deps.stepOutputBindings.length > 0 ||
        deps.otherBindings.length > 0) && (
        <div className="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
          {deps.explicitDeps.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                depends_on
              </span>
              {deps.explicitDeps.map((upstream) => (
                <span
                  key={upstream}
                  data-testid={`explicit-dep-${step.id}-${upstream}`}
                  data-dependency-kind="explicit"
                  className="inline-flex items-center gap-1 rounded-full border border-solid border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
                >
                  <GitCommitHorizontal className="h-3 w-3 text-[var(--emerald)]" />
                  <span>{upstream}</span>
                  <span className="text-[9px] uppercase tracking-wide text-[var(--text-muted)]">
                    explicit
                  </span>
                </span>
              ))}
            </div>
          )}

          {(deps.stepOutputBindings.length > 0 || deps.otherBindings.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                bindings
              </span>
              {deps.stepOutputBindings.map((pill) => (
                <span
                  key={pill.key}
                  data-testid={`step-binding-${step.id}-${pill.input}`}
                  data-dependency-kind={pill.implicit ? 'implicit' : 'explicit'}
                  title={
                    pill.implicit
                      ? `Implicit step_output dependency on "${pill.fromStep}" (not declared in depends_on)`
                      : `Step output binding from "${pill.fromStep}"`
                  }
                  className={
                    pill.implicit
                      ? 'inline-flex items-center gap-1.5 rounded-full border border-dashed border-[var(--amber-border)] bg-[var(--amber-bg)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--amber)]'
                      : 'inline-flex items-center gap-1.5 rounded-full border border-solid border-[var(--info-border)] bg-[var(--info-bg)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--info)]'
                  }
                >
                  <span className="font-semibold">{pill.input}</span>
                  <span className="opacity-85">
                    ← {pill.fromStep}.{pill.fromField}
                  </span>
                  {pill.implicit && (
                    <span className="rounded border border-dashed border-[var(--amber-border)] px-1 text-[9px] font-semibold uppercase tracking-wider">
                      implicit
                    </span>
                  )}
                </span>
              ))}

              {deps.otherBindings.map((binding) => (
                <span
                  key={`${binding.input}-${binding.source_kind}`}
                  className="inline-flex items-center gap-1 rounded-full border border-solid border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                >
                  <span className="text-[var(--text-primary)]">{binding.input}</span>
                  <span className="text-[var(--text-muted)]">
                    ← {formatOtherBindingValue(binding)}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Per-step conformance findings overlay */}
      {findings.length > 0 && (
        <div
          data-testid={`step-findings-list-${step.id}`}
          className="mt-3 space-y-1.5 border-t border-[var(--border-hairline)] pt-2.5"
        >
          {findings.map((finding, idx) => {
            const sev = finding.severity.toLowerCase()
            const isErr = sev === 'error'
            const isWarn = sev === 'warning'
            return (
              <div
                key={`${finding.code}-${finding.field ?? idx}`}
                className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[11px] ${
                  isErr
                    ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
                    : isWarn
                      ? 'border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber)]'
                      : 'border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--info)]'
                }`}
              >
                {isErr ? (
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : isWarn ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-semibold">
                    <span className="uppercase">{finding.severity}</span>
                    <span>·</span>
                    <span>{finding.code}</span>
                    {finding.field && <span className="opacity-85">({finding.field})</span>}
                  </div>
                  <p className="mt-0.5 leading-snug text-[var(--text-primary)]">
                    {finding.message}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </article>
  )
}
