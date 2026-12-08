import { useMemo, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, Circle } from 'lucide-react'
import type { CreatorProjectDTO, PackAuditResponse } from '../../api/types.gen'
import { useCraftT, type CraftCopyKey } from '../../i18n/craftCopy'
import { isValidHttpsUrl } from './monetizeCopy'

export type PackReadinessCheckId = 'cover' | 'summary' | 'blueprint' | 'license' | 'checkout'

export interface PackReadinessCheck {
  id: PackReadinessCheckId
  labelKey: CraftCopyKey
  passed: boolean
  fixTarget: 'build' | 'license' | 'checkout'
}

export function evaluatePackReadiness(
  project: CreatorProjectDTO,
  audit?: PackAuditResponse,
): PackReadinessCheck[] {
  const hasCover = Boolean(audit?.has_cover ?? (project.cover_url || project.cover_asset_id))
  const hasSummary = Boolean(audit?.has_summary ?? project.summary?.trim())
  const hasBlueprint = Boolean(project.markdown_doc && project.markdown_doc.trim().length >= 16)
  const hasLicense = project.license_tier !== 'private'
  const rawUrl = (project.showcase_url ?? '').trim()
  const hasCheckout = Boolean(audit?.has_checkout_url || (rawUrl.length > 0 && isValidHttpsUrl(rawUrl)))

  return [
    { id: 'cover', labelKey: 'monetize.checkCover', passed: hasCover, fixTarget: 'build' },
    { id: 'summary', labelKey: 'monetize.checkSummary', passed: hasSummary, fixTarget: 'build' },
    { id: 'blueprint', labelKey: 'monetize.checkBlueprint', passed: hasBlueprint, fixTarget: 'build' },
    { id: 'license', labelKey: 'monetize.checkLicense', passed: hasLicense, fixTarget: 'license' },
    { id: 'checkout', labelKey: 'monetize.checkCheckout', passed: hasCheckout, fixTarget: 'checkout' },
  ]
}

export interface PackAuditRingProps {
  project: CreatorProjectDTO
  audit?: PackAuditResponse
  readOnly?: boolean
  defaultExpanded?: boolean
  onOpenBuild: () => void
  onFocusCheckout: () => void
  onFixLicense?: () => void
}

export function PackAuditRing({
  project,
  audit,
  readOnly = false,
  defaultExpanded = false,
  onOpenBuild,
  onFocusCheckout,
  onFixLicense,
}: PackAuditRingProps) {
  const { ct } = useCraftT()
  const [expanded, setExpanded] = useState(defaultExpanded)

  const checks = useMemo(() => evaluatePackReadiness(project, audit), [project, audit])
  const doneCount = checks.filter((c) => c.passed).length
  const total = checks.length
  const ratio = total > 0 ? doneCount / total : 0
  const firstMissing = checks.find((c) => !c.passed)

  const size = 28
  const strokeWidth = 3
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - ratio)
  const ringStroke =
    doneCount === total
      ? 'var(--ok)'
      : doneCount >= 3
        ? 'var(--signal)'
        : 'var(--star)'

  const handleFix = (target: PackReadinessCheck['fixTarget']) => {
    if (target === 'checkout') {
      onFocusCheckout()
      return
    }
    if (target === 'license' && onFixLicense) {
      onFixLicense()
      return
    }
    onOpenBuild()
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          data-testid={`pack-audit-ring-${project.id}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] py-1 pr-2.5 pl-1.5 text-[11px] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            role="img"
            aria-label={ct('monetize.readyRatio', { done: doneCount, total })}
            className="shrink-0 -rotate-90"
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--line-strong)"
              strokeWidth={strokeWidth}
              strokeOpacity="0.45"
            />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={ringStroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-300"
            />
          </svg>
          <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--ink)]">
            {ct('monetize.readyRatio', { done: doneCount, total })}
          </span>
          {firstMissing ? (
            <span className="hidden text-[10px] text-[var(--ink-3)] sm:inline">
              · {ct('monetize.missingHint', { item: ct(firstMissing.labelKey) })}
            </span>
          ) : (
            <span className="text-[10px] font-medium text-[var(--ok)]">
              · {ct('monetize.readyAllDone')}
            </span>
          )}
          <ChevronDown
            className={`h-3 w-3 text-[var(--ink-3)] transition-transform duration-150 ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        {!readOnly && firstMissing && !expanded && (
          <button
            type="button"
            data-testid={`pack-audit-quickfix-${project.id}`}
            onClick={() => handleFix(firstMissing.fixTarget)}
            className="inline-flex items-center gap-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--signal)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--signal-bg)] cursor-pointer"
          >
            <span>{ct('monetize.fixAction')}</span>
            <ArrowUpRight className="h-2.5 w-2.5" />
          </button>
        )}
      </div>

      {expanded && (
        <div
          data-testid={`pack-audit-checklist-${project.id}`}
          className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5"
        >
          <div className="mb-2 flex items-center justify-between text-[10px] font-medium text-[var(--ink-3)]">
            <span>{ct('monetize.readyChecklist')}</span>
            <span className="font-mono tabular-nums">
              {doneCount}/{total}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {checks.map((item) => (
              <div
                key={item.id}
                data-testid={`pack-audit-item-${item.id}-${project.id}`}
                data-passed={item.passed ? 'true' : 'false'}
                className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px]"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {item.passed ? (
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--ok-bg)] text-[var(--ok)]">
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  ) : (
                    <Circle className="h-3.5 w-3.5 shrink-0 text-[var(--star)]" />
                  )}
                  <span
                    className={`truncate ${
                      item.passed ? 'text-[var(--ink-2)]' : 'font-medium text-[var(--ink)]'
                    }`}
                  >
                    {ct(item.labelKey)}
                  </span>
                </span>
                {!item.passed && !readOnly && (
                  <button
                    type="button"
                    data-testid={`pack-audit-fix-${item.id}-${project.id}`}
                    onClick={() => handleFix(item.fixTarget)}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)] cursor-pointer"
                  >
                    <span>{ct('monetize.fixAction')}</span>
                    <ArrowUpRight className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
