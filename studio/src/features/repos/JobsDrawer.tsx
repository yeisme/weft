import { useMemo } from 'react'
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  StopCircle,
  XCircle,
} from 'lucide-react'
import { cancelJob } from '../../api/endpoints/jobs'
import type { JobDTO } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Drawer } from '../../components/ui/Drawer'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

function stateTone(state: string): BadgeTone {
  switch (state) {
    case 'succeeded':
      return 'emerald'
    case 'failed':
      return 'danger'
    case 'running':
    case 'queued':
      return 'info'
    case 'cancelled':
      return 'amber'
    default:
      return 'neutral'
  }
}

function StateIcon({ state }: { state: string }) {
  switch (state) {
    case 'succeeded':
      return <CheckCircle2 className="h-3.5 w-3.5 text-[var(--emerald)]" />
    case 'failed':
      return <AlertCircle className="h-3.5 w-3.5 text-[var(--danger)]" />
    case 'cancelled':
      return <XCircle className="h-3.5 w-3.5 text-[var(--amber)]" />
    default:
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--info)]" />
  }
}

export function JobsDrawer() {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const open = useUIStore((s) => s.jobsDrawerOpen)
  const setOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const jobsMap = useUIStore((s) => s.jobs)
  const patchJob = useUIStore((s) => s.patchJob)
  const pushToast = useUIStore((s) => s.pushToast)

  const jobs = useMemo<JobDTO[]>(
    () =>
      Object.values(jobsMap).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      ),
    [jobsMap],
  )

  const handleCancel = async (job: JobDTO) => {
    try {
      await cancelJob(job.id)
      patchJob(job.id, { state: 'cancelled', message: isZh ? '已手动取消' : 'Cancelled by user' })
      pushToast({ tone: 'info', title: isZh ? `已取消任务 ${job.id}` : `Cancelled job ${job.id}` })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <Drawer
      open={open}
      onClose={() => setOpen(false)}
      title={
        <span className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[var(--text-muted)]" />
          {t('nav.jobs')}
        </span>
      }
      subtitle={
        isZh
          ? '按仓库串行执行的目录校验、构建、测试用例与 Git 同步任务'
          : 'Serialized per-repository validate, build, fixture, and Git sync jobs'
      }
    >
      {jobs.length === 0 ? (
        <div className="py-12 text-center text-xs text-[var(--text-muted)]">
          {isZh ? '本次会话暂未触发后台任务。' : 'No jobs dispatched during this session.'}
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => {
            const active = job.state === 'queued' || job.state === 'running'
            const pct = Math.max(0, Math.min(100, Math.round((job.progress || 0) * 100)))
            return (
              <div key={job.id} className="weft-card space-y-2 rounded-2xl p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <StateIcon state={job.state} />
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      {job.kind}
                    </span>
                    {job.repo_id && (
                      <Badge tone="neutral" className="font-mono">
                        {job.repo_id}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={stateTone(job.state)}>{job.state}</Badge>
                    {active && (
                      <Button variant="ghost" size="xs" onClick={() => void handleCancel(job)}>
                        <StopCircle className="h-3 w-3 text-[var(--danger)]" />
                        {t('library.cancel')}
                      </Button>
                    )}
                  </div>
                </div>

                {active && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
                    <div
                      className="h-full bg-[var(--info)] transition-[width] duration-200"
                      style={{ width: `${Math.max(8, pct)}%` }}
                    />
                  </div>
                )}

                <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
                  <span>{job.id}</span>
                  <span>{new Date(job.created_at).toLocaleTimeString()}</span>
                </div>

                {job.message && (
                  <p
                    className={`text-[11px] ${
                      job.state === 'failed'
                        ? 'text-[var(--danger)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {job.error_code && <span className="mr-1 font-mono">[{job.error_code}]</span>}
                    {job.message}
                  </p>
                )}

                {job.result && Object.keys(job.result).length > 0 && (
                  <details className="rounded-xl bg-[var(--bg-well)] p-2.5">
                    <summary className="cursor-pointer font-mono text-[10px] text-[var(--text-muted)]">
                      {isZh ? '查看任务输出 JSON' : 'Job Result JSON'}
                    </summary>
                    <pre className="mt-1.5 max-h-48 overflow-auto font-mono text-[10px] text-[var(--text-secondary)]">
                      {JSON.stringify(job.result, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Drawer>
  )
}
