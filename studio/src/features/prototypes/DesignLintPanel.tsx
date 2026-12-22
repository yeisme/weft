import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CircleCheck, RefreshCw } from 'lucide-react'
import {
  getPrototype,
  listDesignSystems,
  prototypeQueryKeys,
  type CritiqueIssueDTO,
  type PrototypeScreenDTO,
} from '../../api/endpoints/prototypes'
import { lintPrototypeScreen, v3InteropQueryKeys, type DesignLintIssueDTO, type DesignLintSeverity } from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Button } from '../../components/ui/Button'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Skeleton } from '../../components/ui/Skeleton'
import { useV3InteropT, type V3InteropKey, type V3InteropT } from '../../i18n/v3InteropCopy'
import { FilterChips } from '../ai/V3Primitives'
import '../ai/v3InteropCraft.css'
import { LintScorecard } from './DesignLintGauge'
import { DesignLintIssueCard, type LintIssueActions } from './DesignLintIssueCard'
import {
  countLintSeverities,
  filterLintIssues,
  groupLintBySeverity,
  lintCategoryChips,
  lintCategoryLabel,
  lintIssueToCritique,
  normalizeLintScore,
  SEVERITY_TONE,
  splitLintChannels,
} from './designLintModel'

export interface DesignLintPanelProps {
  prototypeId: string
  screen: Pick<PrototypeScreenDTO, 'id' | 'revision' | 'title'>
  busy?: boolean
  onHighlightSelector?: (selector: string) => void
  onApplyEdit?: (prompt: string, applyQueuedPins: boolean) => void
  onAskAgentFixIssue?: (issue: CritiqueIssueDTO) => void
}

const GROUP_KEY: Record<DesignLintSeverity, V3InteropKey> = { error: 'lint.groupError', warn: 'lint.groupWarn', info: 'lint.groupInfo' }

/**
 * Inspector → Lint: deterministic Design Lint 2.0 (yeisme.design-lint.v1) for the active screen.
 * It runs when the tab opens and again for every new screen revision (the report is deterministic
 * per revision), so an approved AutoFix lands, re-lints, and the dial eases to the new value.
 * Clean categories stay quiet, blocking errors lead, and advisory notes sit in their own well and
 * never feed the gate.
 */
export function DesignLintPanel({
  prototypeId,
  screen,
  busy = false,
  onHighlightSelector,
  onApplyEdit,
  onAskAgentFixIssue,
}: DesignLintPanelProps) {
  const t = useV3InteropT()
  const [category, setCategory] = useState('all')
  const resolveToken = useDesignTokenResolver(prototypeId)
  const lintQuery = useQuery({
    queryKey: v3InteropQueryKeys.lint(prototypeId, screen.id, screen.revision),
    queryFn: () => lintPrototypeScreen(prototypeId, screen.id),
    // Keep the last report only across revisions of the same screen, so the dial eases instead of
    // flashing; another screen must never borrow this screen's findings.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === screen.id ? prev : undefined),
    staleTime: 60_000,
    retry: false,
  })
  const report = lintQuery.data
  const issues = report?.issues ?? []
  const { deterministic, advisory } = splitLintChannels(issues)
  const severities = countLintSeverities(deterministic)
  const score = normalizeLintScore(report?.composite_score ?? 0)
  const { chips, clean } = lintCategoryChips(issues, category)

  const actions: LintIssueActions = {
    busy,
    onHighlightSelector,
    resolveToken,
    onApproveFix: onApplyEdit
      ? (issue: DesignLintIssueDTO) =>
          onApplyEdit(
            t('lint.fixPrompt', {
              rule: issue.rule_id,
              locator: issue.locator || 'body',
              summary: issue.autofix?.summary || issue.message,
            }),
            false,
          )
      : undefined,
    onAskAgent: onAskAgentFixIssue ? (issue: DesignLintIssueDTO) => onAskAgentFixIssue(lintIssueToCritique(issue)) : undefined,
  }

  return (
    <div data-testid="design-lint-panel" className="space-y-3">
      <header className="flex items-center justify-between gap-2">
        <div className="at-kicker">{t('lint.kicker')}</div>
        <Button size="xs" data-testid="lint-run-btn" disabled={lintQuery.isFetching} onClick={() => void lintQuery.refetch()}>
          <RefreshCw className={`h-3 w-3 ${lintQuery.isFetching ? 'motion-safe:animate-spin' : ''}`} />
          <span>{report ? t('lint.rerun') : t('lint.run')}</span>
        </Button>
      </header>

      {lintQuery.isError && !report && (
        <PartialDataNotice
          testId="lint-error"
          body={formatActionError(lintQuery.error, t('lint.failed')).description ?? t('lint.failed')}
          retryLabel={t('common.retry')}
          onRetry={() => void lintQuery.refetch()}
        />
      )}
      {!report && lintQuery.isLoading && <Skeleton shape="block" h={150} radius={14} />}
      {!report && !lintQuery.isLoading && !lintQuery.isError && <p className="at-caption">{t('lint.idle')}</p>}

      {report && (
        <>
          <LintScorecard report={report} score={score} severities={severities} t={t} />

          <div className="space-y-1.5">
            <FilterChips
              value={category}
              onChange={setCategory}
              ariaLabel={t('lint.filterAria')}
              testIdPrefix="lint-filter"
              options={chips.map((c) => ({ value: c.value, label: c.value === 'all' ? t('connect.filterAll') : lintCategoryLabel(c.value, t), count: c.count }))}
            />
            {clean.length > 0 && (
              <p data-testid="lint-clean-categories" className="flex items-center gap-1 text-[10px] text-[var(--ink-3)]">
                <CircleCheck className="h-3 w-3 shrink-0 text-[var(--ok)]" aria-hidden="true" />
                {t('lint.cleanCategories', { list: clean.map((c) => lintCategoryLabel(c, t)).join(t('common.listSep')) })}
              </p>
            )}
          </div>

          <LintChannel
            testId="lint-deterministic"
            title={t('lint.gate')}
            hint={t('lint.gateHint')}
            count={deterministic.length}
            issues={filterLintIssues(deterministic, category)}
            emptyLabel={t('lint.clean')}
            actions={actions}
            t={t}
          />
          <LintChannel
            testId="lint-advisory"
            title={t('lint.advisory')}
            hint={t('lint.advisoryHint')}
            count={advisory.length}
            issues={filterLintIssues(advisory, category)}
            emptyLabel={t('lint.noAdvisory')}
            actions={actions}
            advisory
            t={t}
          />
        </>
      )}
    </div>
  )
}

function LintChannel({
  testId,
  title,
  hint,
  count,
  issues,
  emptyLabel,
  actions,
  advisory = false,
  t,
}: {
  testId: string
  title: string
  hint: string
  count: number
  issues: DesignLintIssueDTO[]
  emptyLabel: string
  actions: LintIssueActions
  advisory?: boolean
  t: V3InteropT
}) {
  const groups = advisory ? [] : groupLintBySeverity(issues)
  const starts = groups.map((_, i) => groups.slice(0, i).reduce((n, g) => n + g.issues.length, 0))
  return (
    <section data-testid={testId} aria-label={title} className={advisory ? 'at-well space-y-2 rounded-[12px] p-2.5' : 'space-y-2'}>
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <h4 className={`text-[11px] font-semibold ${advisory ? 'text-[var(--ink-2)]' : 'text-[var(--ink)]'}`}>{title}</h4>
          <span className="at-folio">{count}</span>
          {!advisory && <span aria-hidden="true" className="at-rule flex-1" />}
        </div>
        <p className="at-caption">{hint}</p>
      </div>
      {issues.length === 0 ? (
        <p className="text-[11px] text-[var(--ink-3)]">{emptyLabel}</p>
      ) : advisory ? (
        <ul className="space-y-1.5">
          {issues.map((issue, idx) => (
            <DesignLintIssueCard key={issue.issue_id} issue={issue} index={idx} t={t} {...actions} />
          ))}
        </ul>
      ) : (
        groups.map((group, gi) => (
          <div key={group.severity} data-testid={`lint-group-${group.severity}`} className="space-y-1.5">
            <div className="flex items-center gap-1.5 pt-0.5">
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full bg-current ${SEVERITY_TONE[group.severity].text}`} />
              <span className={`text-[10px] font-semibold uppercase tracking-[0.08em] ${group.severity === 'error' ? 'text-[var(--danger)]' : 'text-[var(--ink-2)]'}`}>
                {t(GROUP_KEY[group.severity])}
              </span>
              <span className="at-folio">{group.issues.length}</span>
            </div>
            <ul className="space-y-1.5">
              {group.issues.map((issue, idx) => (
                <DesignLintIssueCard key={issue.issue_id} issue={issue} index={starts[gi] + idx} t={t} {...actions} />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  )
}

/**
 * Maps `--ds-accent` / `--ds-ink-muted` to the prototype's design-system colours. Both queries only read
 * what the workbench already cached (`enabled: false`), so the lint tab never adds a request.
 */
function useDesignTokenResolver(prototypeId: string) {
  const proto = useQuery({ queryKey: prototypeQueryKeys.prototype(prototypeId), queryFn: ({ signal }) => getPrototype(prototypeId, signal), enabled: false })
  const systems = useQuery({ queryKey: prototypeQueryKeys.designSystems, queryFn: ({ signal }) => listDesignSystems(signal), enabled: false })
  const dsId = proto.data?.design_system_id
  const colors = systems.data?.items.find((d) => d.id === dsId)?.tokens?.colors
  if (!colors) return undefined
  return (name: string) => {
    const key = name.replace(/^--ds-/, '').replace(/-/g, '_')
    const hex = colors[key]
    return typeof hex === 'string' && /^#[0-9a-f]{3,8}$/i.test(hex.trim()) ? hex.trim() : undefined
  }
}
