import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  CheckCircle2,
  Database,
  ExternalLink,
  FileDiff,
  GitBranch,
  Plus,
  Wrench,
  XCircle,
} from 'lucide-react'
import { getRepoStatus, listDependencies, listRepos } from '../../api/endpoints/repos'
import type { RepoDTO } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { NewRepoModal } from './NewRepoModal'
import { SyncPanel } from './SyncPanel'

function RepoCard({
  repo,
  readOnly,
  onOpenLibrary,
  onInspectDiff,
  onDeleted,
}: {
  repo: RepoDTO
  readOnly: boolean
  onOpenLibrary: () => void
  onInspectDiff: () => void
  onDeleted: () => void
}) {
  const { t } = useI18n()
  const statusQuery = useQuery({
    queryKey: queryKeys.repoStatus(repo.id),
    queryFn: ({ signal }) => getRepoStatus(repo.id, signal),
    staleTime: 20_000,
  })
  const status = statusQuery.data

  return (
    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4 text-xs space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {repo.display_label}
            </h2>
            <Badge tone="neutral" className="font-mono">
              {repo.id}
            </Badge>
            {(status?.git_branch || repo.git_branch) && (
              <Badge tone="neutral">
                <GitBranch className="h-3 w-3" />
                {status?.git_branch || repo.git_branch}
              </Badge>
            )}
            {repo.remote_host && (
              <Badge tone="info" className="font-mono">
                remote: {repo.remote_host}
              </Badge>
            )}
          </div>
          {repo.description && (
            <p className="text-[var(--text-secondary)]">{repo.description}</p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="xs" onClick={onInspectDiff}>
            <FileDiff className="h-3 w-3" />
            {t('repos.inspectDiff')}
          </Button>
          <Button variant="primary" size="xs" onClick={onOpenLibrary}>
            <ExternalLink className="h-3 w-3" />
            {t('repos.openLibrary')}
          </Button>
        </div>
      </div>

      {/* Cached Repository Status (strictly path-free: repo-relative files only) */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2">
        {statusQuery.isLoading ? (
          <span className="text-[var(--text-muted)]">Checking cached status…</span>
        ) : status ? (
          <>
            <Badge tone={status.validation_ok ? 'emerald' : 'amber'}>
              {status.validation_ok ? 'Validation OK' : 'Validation Needed'}
            </Badge>
            <Badge tone="neutral">{status.solution_count} solutions</Badge>
            <Badge tone={status.git_dirty ? 'amber' : 'emerald'}>
              {status.git_dirty
                ? `${status.changed_files?.length ?? 0} changed`
                : 'Working tree clean'}
            </Badge>
            {status.git_head && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                HEAD {status.git_head.slice(0, 8)}
              </span>
            )}
            {status.catalog_digest && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                catalog {status.catalog_digest.slice(0, 12)}
              </span>
            )}
          </>
        ) : (
          <span className="text-[var(--text-muted)]">Status unavailable</span>
        )}
      </div>

      {status?.changed_files && status.changed_files.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] text-[var(--text-muted)]">
            Changed files (repo-relative):
          </div>
          <div className="flex flex-wrap gap-1">
            {status.changed_files.slice(0, 12).map((rel) => (
              <span
                key={rel}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
              >
                {rel}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-[var(--border-hairline)] pt-2.5">
        <SyncPanel repo={repo} readOnly={readOnly} onDeleted={onDeleted} />
      </div>
    </div>
  )
}

export function ReposPage() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const openGitDiffDrawer = useUIStore((s) => s.openGitDiffDrawer)
  const writeDisabled = daemonReadonly || authLocked
  const [newRepoOpen, setNewRepoOpen] = useState(false)

  const reposQuery = useQuery({
    queryKey: queryKeys.repos,
    queryFn: ({ signal }) => listRepos(signal),
  })

  const depsQuery = useQuery({
    queryKey: queryKeys.dependencies,
    queryFn: ({ signal }) => listDependencies(signal),
    staleTime: 60_000,
  })

  const repos = reposQuery.data?.items ?? []
  const deps = depsQuery.data?.items ?? []

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)] p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
              <Database className="h-4 w-4" />
              {t('repos.title')}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t('repos.subtitle')}</p>
          </div>
          <Button
            variant="primary"
            size="md"
            disabled={writeDisabled}
            onClick={() => setNewRepoOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            {t('repos.register')}
          </Button>
        </div>

        {/* Repositories List */}
        {reposQuery.isLoading ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            Loading repositories…
          </div>
        ) : repos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-10 text-center text-xs text-[var(--text-muted)]">
            No repositories registered yet. Click &ldquo;Register Repository&rdquo; to begin.
          </div>
        ) : (
          <div className="space-y-4">
            {repos.map((repo) => (
              <RepoCard
                key={repo.id}
                repo={repo}
                readOnly={writeDisabled}
                onOpenLibrary={() => navigate(buildLibraryUrl({ repo: repo.id }))}
                onInspectDiff={() => openGitDiffDrawer(repo.id)}
                onDeleted={() => void qc.invalidateQueries({ queryKey: queryKeys.repos })}
              />
            ))}
          </div>
        )}

        {/* Sanitized Toolchain Dependencies (ZERO host binary paths!) */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4 text-xs">
          <div className="mb-3 flex items-center gap-2 font-semibold text-[var(--text-primary)]">
            <Wrench className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            {t('repos.toolchain')}
          </div>
          {deps.length === 0 ? (
            <div className="text-[var(--text-muted)]">No dependency report available.</div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-3">
              {deps.map((dep) => (
                <div
                  key={dep.name}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono font-medium text-[var(--text-primary)]">
                      <span>{dep.name}</span>
                      {dep.source && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 text-[9px] text-[var(--text-muted)]">
                          {dep.source}
                        </span>
                      )}
                    </div>
                    {(dep.version || dep.detail) && (
                      <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                        {[dep.version, dep.detail].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  {dep.found ? (
                    <Badge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" />
                      Ready
                    </Badge>
                  ) : (
                    <Badge tone="danger">
                      <XCircle className="h-3 w-3" />
                      Missing
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <NewRepoModal
        open={newRepoOpen}
        onClose={() => setNewRepoOpen(false)}
        onCreated={() => {
          setNewRepoOpen(false)
          void qc.invalidateQueries({ queryKey: queryKeys.repos })
        }}
      />
    </div>
  )
}
