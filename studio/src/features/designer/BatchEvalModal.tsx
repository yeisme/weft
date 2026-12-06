import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react'
import { previewRender } from '../../api/endpoints/solutions'
import type { FixtureCaseDTO, PreviewResponse, SolutionKeyDTO } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'

interface BatchEvalModalProps {
  open: boolean
  onClose: () => void
  solutionKey: SolutionKeyDTO
  roleName: string
  defaultLocale: string
  cases: FixtureCaseDTO[]
  onLoadCaseVars: (vars: Record<string, string>, caseName: string) => void
}

type EvalStatus = 'running' | 'pass' | 'expected_error' | 'missing' | 'fail'

interface EvalResultRow {
  fixture: FixtureCaseDTO
  effectiveLocale: string
  status: EvalStatus
  response?: PreviewResponse
  error?: string
}

const CONCURRENCY = 4

function classifyEval(fc: FixtureCaseDTO, res?: PreviewResponse, errMsg?: string): EvalStatus {
  if (fc.expected_error) {
    if (errMsg) return 'expected_error'
    if (res && (!res.ready || (res.issues && res.issues.length > 0))) {
      return 'expected_error'
    }
    return 'fail'
  }
  if (errMsg) return 'fail'
  if (!res) return 'fail'
  if (res.ready) return 'pass'
  if (res.missing && res.missing.length > 0) return 'missing'
  return 'fail'
}

function statusTone(status: EvalStatus): BadgeTone {
  switch (status) {
    case 'pass':
      return 'emerald'
    case 'expected_error':
      return 'info'
    case 'missing':
      return 'amber'
    case 'fail':
      return 'danger'
    default:
      return 'neutral'
  }
}

function makeInitialRows(cases: FixtureCaseDTO[], defaultLocale: string): EvalResultRow[] {
  return cases.map((fc) => ({
    fixture: fc,
    effectiveLocale: fc.locale || defaultLocale,
    status: 'running',
  }))
}

function BatchEvalContent({
  onClose,
  solutionKey,
  roleName,
  defaultLocale,
  cases,
  onLoadCaseVars,
}: Omit<BatchEvalModalProps, 'open'>) {
  const { t } = useI18n()
  const [rows, setRows] = useState<EvalResultRow[]>(() => makeInitialRows(cases, defaultLocale))
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [runSeq, setRunSeq] = useState(0)
  const runIdRef = useRef(0)

  const executeWorkers = useCallback(
    async (runId: number) => {
      let cursor = 0
      const worker = async () => {
        while (cursor < cases.length) {
          const idx = cursor++
          const fc = cases[idx]
          const effLocale = fc.locale || defaultLocale
          try {
            const res = await previewRender(solutionKey.repo, {
              package: solutionKey.package,
              solution_id: solutionKey.id,
              role: fc.role || roleName,
              locale: effLocale,
              variables: fc.variables ?? {},
            })
            if (runId !== runIdRef.current) return
            const status = classifyEval(fc, res)
            setRows((prev) =>
              prev.map((row, i) => (i === idx ? { ...row, status, response: res } : row)),
            )
          } catch (err) {
            if (runId !== runIdRef.current) return
            const msg = err instanceof Error ? err.message : String(err)
            const status = classifyEval(fc, undefined, msg)
            setRows((prev) =>
              prev.map((row, i) => (i === idx ? { ...row, status, error: msg } : row)),
            )
          }
        }
      }

      const pool = Array.from({ length: Math.min(CONCURRENCY, Math.max(1, cases.length)) }, () =>
        worker(),
      )
      await Promise.all(pool)
    },
    [cases, defaultLocale, roleName, solutionKey.id, solutionKey.package, solutionKey.repo],
  )

  useEffect(() => {
    if (cases.length === 0) return
    const runId = ++runIdRef.current
    void executeWorkers(runId)
    return () => {
      runIdRef.current += 1
    }
  }, [cases.length, executeWorkers, runSeq])

  const handleRerun = () => {
    setRows(makeInitialRows(cases, defaultLocale))
    setRunSeq((n) => n + 1)
  }

  const passCount = rows.filter((r) => r.status === 'pass').length
  const expectedErrCount = rows.filter((r) => r.status === 'expected_error').length
  const failCount = rows.filter((r) => r.status === 'fail' || r.status === 'missing').length
  const doneCount = rows.filter((r) => r.status !== 'running').length
  const running = doneCount < rows.length

  const statusLabel = (s: EvalStatus) => {
    switch (s) {
      case 'pass':
        return t('eval.statusPass')
      case 'expected_error':
        return t('eval.statusExpectedMatched')
      case 'missing':
        return t('eval.statusMissing')
      case 'fail':
        return t('eval.statusFail')
      default:
        return t('eval.statusRunning')
    }
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="emerald">{t('eval.summaryPass', { count: passCount })}</Badge>
          {expectedErrCount > 0 && (
            <Badge tone="info">{t('eval.summaryExpectedErr', { count: expectedErrCount })}</Badge>
          )}
          {failCount > 0 && (
            <Badge tone="danger">{t('eval.summaryFail', { count: failCount })}</Badge>
          )}
          {running && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <Loader2 className="h-3 w-3 animate-spin" />
              {t('eval.running', { done: doneCount, total: cases.length })}
            </span>
          )}
        </div>

        <Button size="xs" variant="secondary" disabled={running} onClick={handleRerun}>
          <RefreshCw className={`h-3 w-3 ${running ? 'animate-spin' : ''}`} />
          {t('eval.rerun')}
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
        <div className="grid grid-cols-[1fr_76px_130px_145px_64px] items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <span>{t('eval.colCase')}</span>
          <span>{t('eval.colLocale')}</span>
          <span>{t('eval.colExpected')}</span>
          <span>{t('eval.colActual')}</span>
          <span className="text-right" />
        </div>

        <div className="divide-y divide-[var(--border-hairline)]">
          {rows.map((row) => {
            const rowKey = `${row.fixture.rel_path}:${row.fixture.name}`
            const isExpanded = expandedKey === rowKey
            return (
              <div key={rowKey} data-testid={`eval-row-${row.fixture.name}`}>
                <div className="grid grid-cols-[1fr_76px_130px_145px_64px] items-center gap-2 px-3 py-2 hover:bg-[var(--bg-hover)]/50">
                  <button
                    type="button"
                    onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                    className="flex min-w-0 items-center gap-1.5 text-left font-mono text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                    )}
                    <span className="truncate">{row.fixture.name}</span>
                  </button>

                  <Badge tone="neutral" className="w-fit font-mono">
                    {row.effectiveLocale}
                  </Badge>

                  <span className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                    {row.fixture.expected_error || t('designer.validCase')}
                  </span>

                  <Badge tone={statusTone(row.status)} className="w-fit">
                    {row.status === 'running' ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : row.status === 'pass' ? (
                      <CheckCircle2 className="h-2.5 w-2.5" />
                    ) : row.status === 'fail' || row.status === 'missing' ? (
                      <AlertCircle className="h-2.5 w-2.5" />
                    ) : null}
                    {statusLabel(row.status)}
                  </Badge>

                  <div className="text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        const stringified: Record<string, string> = {}
                        for (const [k, v] of Object.entries(row.fixture.variables ?? {})) {
                          stringified[k] = typeof v === 'string' ? v : JSON.stringify(v)
                        }
                        onLoadCaseVars(stringified, row.fixture.name)
                        onClose()
                      }}
                    >
                      <Play className="h-2.5 w-2.5" />
                      {t('eval.loadIntoPreview')}
                    </Button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="space-y-2 border-t border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2.5">
                    {row.error && (
                      <div className="rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--danger)]">
                        {row.error}
                      </div>
                    )}
                    {row.response?.missing && row.response.missing.length > 0 && (
                      <div className="text-[11px] text-[var(--amber)]">
                        Missing:{' '}
                        <span className="font-mono">{row.response.missing.join(', ')}</span>
                      </div>
                    )}
                    {row.response?.rendered && (
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                        {row.response.rendered}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function BatchEvalModal(props: BatchEvalModalProps) {
  const { t } = useI18n()
  const { open, onClose, cases, ...rest } = props

  return (
    <Modal
      open={open}
      onClose={onClose}
      widthClass="max-w-4xl"
      title={
        <span className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-[var(--info)]" />
          {t('eval.title')}
        </span>
      }
      subtitle={t('eval.subtitle', { count: cases.length })}
    >
      {open && <BatchEvalContent onClose={onClose} cases={cases} {...rest} />}
    </Modal>
  )
}
