import { useMemo, useState } from 'react'
import { AlertCircle, BookOpen, FlaskConical, Play } from 'lucide-react'
import { createJob } from '../../api/endpoints/jobs'
import type {
  FixtureCaseDTO,
  FixtureSummaryDTO,
  SolutionKeyDTO,
  TutorialRefDTO,
} from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useUIStore } from '../../state/ui'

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
  const upsertJob = useUIStore((s) => s.upsertJob)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const pushToast = useUIStore((s) => s.pushToast)
  const [running, setRunning] = useState<'fixture' | 'tutorial' | null>(null)

  const matchingCases = useMemo(() => {
    const all = fixtures.cases ?? []
    return all.filter(
      (c) => (!c.role || c.role === roleName) && (!c.locale || c.locale === locale),
    )
  }, [fixtures.cases, locale, roleName])

  const matchingTutorials = useMemo(
    () => tutorials.filter((t) => !t.locale || t.locale === locale),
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
          solution_id: solutionKey.id,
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

  return (
    <div className="flex min-h-0 flex-1 flex-col p-3.5 text-xs space-y-3 overflow-y-auto">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <FlaskConical className="h-3.5 w-3.5" />
          Fixtures &amp; Tutorials
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="xs"
            disabled={running !== null}
            onClick={() => void handleRunValidation('fixture_validate')}
          >
            <Play className="h-3 w-3" />
            {running === 'fixture' ? 'Running…' : 'Run Validation'}
          </Button>
        </div>
      </div>

      {/* Fixtures List */}
      <div className="space-y-1.5">
        <div className="text-[11px] text-[var(--text-muted)]">
          Fixtures for <span className="font-mono">{roleName}.{locale}</span> ({matchingCases.length})
        </div>

        {matchingCases.length === 0 ? (
          <div className="rounded border border-dashed border-[var(--border-hairline)] p-3 text-[11px] text-[var(--text-muted)]">
            No fixture cases bound to this role &amp; locale.
          </div>
        ) : (
          <div className="space-y-1.5">
            {matchingCases.map((fc) => (
              <button
                key={`${fc.rel_path}:${fc.name}`}
                type="button"
                onClick={() => handleSelectCase(fc)}
                className="flex w-full flex-col gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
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
                      valid case
                    </Badge>
                  )}
                </div>
                <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                  {fc.rel_path} · {Object.keys(fc.variables ?? {}).length} vars (click to populate preview)
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Tutorials List */}
      <div className="space-y-1.5 pt-1">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <BookOpen className="h-3 w-3" />
            Tutorials ({matchingTutorials.length})
          </span>
          {matchingTutorials.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              disabled={running !== null}
              onClick={() => void handleRunValidation('tutorial_validate')}
            >
              Validate Tutorials
            </Button>
          )}
        </div>

        {matchingTutorials.length === 0 ? (
          <div className="text-[11px] text-[var(--text-muted)]">No tutorial cases linked.</div>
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
                  {tut.stale ? 'Stale' : 'Fresh'}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
