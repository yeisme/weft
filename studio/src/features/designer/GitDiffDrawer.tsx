import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  History,
  RefreshCw,
} from 'lucide-react'
import { commitRepo, getRepoDiff, getRepoHistory } from '../../api/endpoints/repos'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Drawer } from '../../components/ui/Drawer'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface GitDiffDrawerProps {
  open: boolean
  repoId?: string
  path?: string
  onClose: () => void
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return iso
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 30) return `${diffDay}d ago`
  return new Date(ts).toISOString().slice(0, 10)
}

function diffLineClass(line: string): string {
  if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git')) {
    return 'text-[var(--text-muted)] font-semibold'
  }
  if (line.startsWith('@@')) {
    return 'bg-[var(--info-bg)] text-[var(--info)]'
  }
  if (line.startsWith('+')) {
    return 'bg-[var(--emerald-bg)] text-[var(--emerald)]'
  }
  if (line.startsWith('-')) {
    return 'bg-[var(--danger-bg)] text-[var(--danger)]'
  }
  return 'text-[var(--text-secondary)]'
}

export function GitDiffDrawer({ open, repoId, path, onClose }: GitDiffDrawerProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const [tab, setTab] = useState<'diff' | 'history'>('diff')
  const [message, setMessage] = useState('')
  const [validateBeforeCommit, setValidateBeforeCommit] = useState(true)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState('')

  const diffQuery = useQuery({
    queryKey: queryKeys.repoDiff(repoId ?? '', path),
    queryFn: ({ signal }) => getRepoDiff(repoId!, path ? { path } : undefined, signal),
    enabled: open && Boolean(repoId) && tab === 'diff',
  })

  const historyQuery = useQuery({
    queryKey: queryKeys.repoHistory(repoId ?? '', path),
    queryFn: ({ signal }) =>
      getRepoHistory(repoId!, { path: path || undefined, limit: 20 }, signal),
    enabled: open && Boolean(repoId) && tab === 'history',
  })

  const diffLines = useMemo(() => {
    const raw = diffQuery.data?.diff ?? ''
    return raw ? raw.split('\n') : []
  }, [diffQuery.data?.diff])

  const handleRefresh = () => {
    if (!repoId) return
    void qc.invalidateQueries({ queryKey: queryKeys.repoDiff(repoId, path) })
    void qc.invalidateQueries({ queryKey: queryKeys.repoHistory(repoId, path) })
    void qc.invalidateQueries({ queryKey: queryKeys.repoStatus(repoId) })
  }

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!repoId || writeDisabled || !message.trim()) return
    setCommitting(true)
    setCommitError('')
    try {
      const res = await commitRepo(repoId, {
        message: message.trim(),
        paths: path ? [path] : undefined,
        validate: validateBeforeCommit,
      })
      setMessage('')
      pushToast({
        tone: 'success',
        title: t('git.commitSuccess', { hash: res.short_hash }),
        description: `${res.committed_files.length} file(s)`,
      })
      handleRefresh()
      setTab('history')
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setCommitError(msg)
      pushToast({ tone: 'error', title: 'Commit failed', description: msg })
    } finally {
      setCommitting(false)
    }
  }

  const files = diffQuery.data?.files ?? []
  const commits = historyQuery.data?.commits ?? []

  return (
    <Drawer
      open={open}
      onClose={onClose}
      widthClass="max-w-2xl"
      title={
        <span className="flex items-center gap-2">
          <FileDiff className="h-4 w-4 text-[var(--text-muted)]" />
          {t('git.title')}
        </span>
      }
      subtitle={
        <span className="font-mono text-[11px]">
          {path
            ? t('git.scopePath', { path })
            : t('git.scopeRepo', { repo: repoId ?? '—' })}
        </span>
      }
      headerActions={
        <Button size="xs" variant="ghost" onClick={handleRefresh}>
          <RefreshCw className="h-3 w-3" />
          {t('git.refresh')}
        </Button>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('diff')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                tab === 'diff'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FileDiff className="h-3.5 w-3.5" />
              {t('git.tabChanges')}
              {files.length > 0 && <Badge tone="amber">{files.length}</Badge>}
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                tab === 'history'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              {t('git.tabHistory')}
            </button>
          </div>

          {diffQuery.data?.branch && (
            <Badge tone="neutral" className="font-mono">
              <GitBranch className="h-3 w-3" />
              {diffQuery.data.branch}
            </Badge>
          )}
        </div>

        {tab === 'diff' ? (
          diffQuery.isLoading ? (
            <div className="py-10 text-center text-[var(--text-muted)]">{t('git.loadingDiff')}</div>
          ) : diffQuery.isError ? (
            <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-[var(--danger)]">
              {diffQuery.error instanceof Error ? diffQuery.error.message : 'Failed to load diff'}
            </div>
          ) : (
            <div className="space-y-4">
              {files.length === 0 && diffLines.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-bg)] px-3.5 py-3 text-[var(--emerald)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{t('git.cleanTree')}</span>
                </div>
              ) : (
                <>
                  {files.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        {t('git.changedFiles', { count: files.length })}
                      </div>
                      <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                        {files.map((f) => (
                          <div
                            key={f.rel_path}
                            className="flex items-center justify-between gap-2 px-3 py-1.5 font-mono text-[11px]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <Badge tone="neutral">{f.status}</Badge>
                              <span className="truncate text-[var(--text-primary)]">
                                {f.rel_path}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5 tabular-nums text-[10px]">
                              <span className="text-[var(--emerald)]">+{f.additions}</span>
                              <span className="text-[var(--danger)]">-{f.deletions}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {diffQuery.data?.truncated && (
                    <div className="flex items-center gap-2 rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-3 py-2 text-[11px] text-[var(--amber)]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('git.truncatedNotice')}</span>
                    </div>
                  )}

                  {diffLines.length > 0 && (
                    <div
                      data-testid="git-diff-viewer"
                      className="max-h-[42vh] overflow-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] font-mono text-[11px] leading-relaxed"
                    >
                      {diffLines.map((line, i) => (
                        <div
                          key={i}
                          className={`whitespace-pre px-3 py-0.5 ${diffLineClass(line)}`}
                        >
                          {line || ' '}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Safe Local Commit Form */}
                  <form
                    onSubmit={(e) => void handleCommit(e)}
                    className="space-y-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                        <GitCommitHorizontal className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {t('git.commitSection')}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {t('git.commitNote')}
                      </span>
                    </div>

                    <input
                      value={message}
                      disabled={writeDisabled || committing}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder={t('git.commitPlaceholder')}
                      className="h-8 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={validateBeforeCommit}
                          disabled={writeDisabled || committing}
                          onChange={(e) => setValidateBeforeCommit(e.target.checked)}
                          className="accent-[var(--info)]"
                        />
                        {t('git.validateBeforeCommit')}
                      </label>

                      <Button
                        type="submit"
                        size="sm"
                        variant="primary"
                        disabled={writeDisabled || committing || !message.trim()}
                      >
                        <GitCommitHorizontal className="h-3.5 w-3.5" />
                        {committing ? t('git.committing') : t('git.commitBtn')}
                      </Button>
                    </div>

                    {commitError && (
                      <div className="rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
                        {commitError}
                      </div>
                    )}
                  </form>
                </>
              )}
            </div>
          )
        ) : historyQuery.isLoading ? (
          <div className="py-10 text-center text-[var(--text-muted)]">{t('git.loadingHistory')}</div>
        ) : historyQuery.isError ? (
          <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-[var(--danger)]">
            {historyQuery.error instanceof Error
              ? historyQuery.error.message
              : 'Failed to load history'}
          </div>
        ) : commits.length === 0 ? (
          <div className="py-10 text-center text-[var(--text-muted)]">{t('git.noHistory')}</div>
        ) : (
          <div data-testid="git-history-list" className="space-y-2">
            {commits.map((c) => (
              <div
                key={c.hash}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-[var(--text-primary)]">{c.subject}</span>
                  <Badge tone="info" className="shrink-0 font-mono">
                    {c.short_hash}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>{c.author}</span>
                  <span className="font-mono" title={c.authored_at}>
                    {formatRelativeTime(c.authored_at)}
                  </span>
                </div>
                {c.files && c.files.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {c.files.slice(0, 6).map((f) => (
                      <span
                        key={f}
                        className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                      >
                        {f}
                      </span>
                    ))}
                    {c.files.length > 6 && (
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        +{c.files.length - 6}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  )
}
