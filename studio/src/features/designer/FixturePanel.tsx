import { useMemo, useState } from 'react'
import { AlertCircle, BookOpen, FlaskConical, Globe, Play, TableProperties } from 'lucide-react'
import { createJob } from '../../api/endpoints/jobs'
import type {
  FixtureCaseDTO,
  FixtureSummaryDTO,
  SolutionKeyDTO,
  TutorialRefDTO,
} from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { BatchEvalModal } from './BatchEvalModal'

interface FixturePanelProps {
  solutionKey: SolutionKeyDTO
  roleName: string
  locale: string
  fixtures: FixtureSummaryDTO
  tutorials?: TutorialRefDTO[]
  onLoadCaseVars: (vars: Record<string, string>, caseName: string) => void
}

export function FixturePanel({
  solutionKey,
  roleName,
  locale,
  fixtures,
  tutorials = [],
  onLoadCaseVars,
}: FixturePanelProps) {
  const { t } = useI18n()
  const upsertJob = useUIStore((s) => s.upsertJob)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const pushToast = useUIStore((s) => s.pushToast)
  const [running, setRunning] = useState<'fixture' | 'tutorial' | null>(null)
  const [evalModalOpen, setEvalModalOpen] = useState(false)

  const roleCases = useMemo(() => {
    const all = fixtures.cases ?? []
    return all.filter((c) => !c.role || c.role === roleName)
  }, [fixtures.cases, roleName])

  const matchingCases = useMemo(
    () => roleCases.filter((c) => !c.locale || c.locale === locale),
    [locale, roleCases],
  )

  const siblingLocaleGroups = useMemo(() => {
    const map = new Map<string, FixtureCaseDTO[]>()
    for (const c of roleCases) {
      if (c.locale && c.locale !== locale) {
        const list = map.get(c.locale) ?? []
        list.push(c)
        map.set(c.locale, list)
      }
    }
    return Array.from(map.entries())
  }, [locale, roleCases])

  const matchingTutorials = useMemo(
    () => tutorials.filter((tut) => !tut.locale || tut.locale === locale),
    [locale, tutorials],
  )

  const handleSelectCase = (fc: FixtureCaseDTO) => {
    const stringified: Record<string, string> = {}
    for (const [k, v] of Object.entries(fc.variables ?? {})) {
      stringified[k] = typeof v === 'string' ? v : JSON.stringify(v)
    }
    onLoadCaseVars(stringified, fc.name)
  }

  const handleRunValidation = async (kind: 'fixture_validate' | 'tutorial_validate') => {
    setRunning(kind === 'fixture_validate' ? 'fixture' : 'tutorial')
    try {
      const job = await createJob(solutionKey.repo, {
        kind,
        params: {
          package: solutionKey.package,
          id: solutionKey.id,
          role: roleName,
          locale,
        },
      })
      upsertJob(job)
      setJobsDrawerOpen(true)
      pushToast({
        tone: 'info',
        title: `Started ${kind}`,
        description: `${solutionKey.package}/${solutionKey.id} (${roleName}.${locale})`,
      })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: `Failed to start ${kind}`,
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setRunning(null)
    }
  }

  const renderCaseButton = (fc: FixtureCaseDTO) => (
    <button
      key={`${fc.rel_path}:${fc.name}`}
      type="button"
      onClick={() => handleSelectCase(fc)}
      className="flex w-full flex-col gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="min-w-0 truncate font-mono text-[11px] font-medium text-[var(--text-primary)]">
          {fc.name}
        </span>
        {fc.expected_error ? (
          <Badge tone="danger" className="shrink-0 whitespace-nowrap">
            <AlertCircle className="h-2.5 w-2.5 shrink-0" />
            {fc.expected_error}
          </Badge>
        ) : (
          <Badge tone="emerald" className="shrink-0 whitespace-nowrap">
            {t('designer.validCase')}
          </Badge>
        )}
      </div>
      <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
        {fc.rel_path} · {Object.keys(fc.variables ?? {}).length} vars ({t('designer.clickPopulate')})
      </div>
    </button>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-3 overflow-y-auto p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <FlaskConical className="h-3.5 w-3.5" />
          {t('designer.fixturesTitle')}
        </span>
        <div className="flex items-center gap-1">
          {roleCases.length > 0 && (
            <Button
              variant="secondary"
              size="xs"
              data-testid="open-batch-eval-btn"
              onClick={() => setEvalModalOpen(true)}
            >
              <TableProperties className="h-3 w-3" />
              {t('designer.batchEval')}
            </Button>
          )}
          <Button
            variant="secondary"
            size="xs"
            disabled={running !== null}
            onClick={() => void handleRunValidation('fixture_validate')}
          >
            <Play className="h-3 w-3" />
            {running === 'fixture' ? t('designer.running') : t('designer.runValidation')}
          </Button>
        </div>
      </div>

      {/* Exact (role, locale) Fixtures List */}
      <div className="space-y-1.5">
        <div className="text-[11px] text-[var(--text-muted)]">
          {t('designer.fixturesFor')} <span className="font-mono">{roleName}.{locale}</span> ({matchingCases.length})
        </div>

        {matchingCases.length === 0 ? (
          <div className="rounded border border-dashed border-[var(--border-hairline)] p-3 text-[11px] text-[var(--text-muted)]">
            {t('designer.noFixturesBound')}
          </div>
        ) : (
          <div className="space-y-1.5">{matchingCases.map(renderCaseButton)}</div>
        )}
      </div>

      {/* Cross-Locale Sibling Fixtures on Same Role */}
      {siblingLocaleGroups.map(([sibLocale, list]) => (
        <div
          key={sibLocale}
          data-testid={`sibling-fixtures-${sibLocale}`}
          className="space-y-1.5 rounded-lg border border-[var(--info-border)]/50 bg-[var(--info-bg)]/30 p-2.5"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--info)]">
            <span className="flex items-center gap-1.5">
              <Globe className="h-3 w-3 shrink-0" />
              {t('designer.siblingFixtures', { locale: sibLocale, count: list.length })}
            </span>
          </div>
          <div className="space-y-1.5">{list.map(renderCaseButton)}</div>
        </div>
      ))}

      {/* Tutorials List */}
      <div className="space-y-1.5 pt-1">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <BookOpen className="h-3 w-3" />
            {t('designer.tutorials', { count: matchingTutorials.length })}
          </span>
          {matchingTutorials.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              disabled={running !== null}
              onClick={() => void handleRunValidation('tutorial_validate')}
            >
              {t('designer.validateTutorials')}
            </Button>
          )}
        </div>

        {matchingTutorials.length === 0 ? (
          <div className="text-[11px] text-[var(--text-muted)]">{t('designer.noTutorials')}</div>
        ) : (
          <div className="space-y-1">
            {matchingTutorials.map((tut) => (
              <div
                key={tut.id}
                className="flex items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-[11px] text-[var(--text-primary)]">
                    {tut.id}
                  </div>
                  <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                    {tut.rel_path}
                  </div>
                </div>
                <Badge tone={tut.stale ? 'amber' : 'emerald'}>
                  {tut.stale ? t('designer.stale') : t('designer.fresh')}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>

      <BatchEvalModal
        open={evalModalOpen}
        onClose={() => setEvalModalOpen(false)}
        solutionKey={solutionKey}
        roleName={roleName}
        defaultLocale={locale}
        cases={roleCases}
        onLoadCaseVars={onLoadCaseVars}
      />
    </div>
  )
}
