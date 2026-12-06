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
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const statusQuery = useQuery({
    queryKey: queryKeys.repoStatus(repo.id),
    queryFn: ({ signal }) => getRepoStatus(repo.id, signal),
    staleTime: 20_000,
  })
  const status = statusQuery.data

  return (
    <div className="weft-card space-y-4 rounded-3xl p-6 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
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
                {repo.remote_host}
              </Badge>
            )}
          </div>
          {repo.description && (
            <p className="text-[var(--text-secondary)]">{repo.description}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onInspectDiff}>
            <FileDiff className="h-3.5 w-3.5" />
            {t('repos.inspectDiff')}
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenLibrary}>
            <ExternalLink className="h-3.5 w-3.5" />
            {t('repos.openLibrary')}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--bg-well)] px-4 py-3">
        {statusQuery.isLoading ? (
          <span className="text-[var(--text-muted)]">
            {isZh ? '正在检测仓库状态…' : 'Checking status…'}
          </span>
        ) : status ? (
          <>
            <Badge tone={status.validation_ok ? 'emerald' : 'amber'}>
              {status.validation_ok ? t('repos.validationOk') : t('repos.validationNeeded')}
            </Badge>
            <Badge tone="neutral">
              {status.solution_count} {t('library.solutionPlural')}
            </Badge>
            <Badge tone={status.git_dirty ? 'amber' : 'emerald'}>
              {status.git_dirty
                ? t('repos.treeChanged', { count: status.changed_files?.length ?? 0 })
                : t('repos.treeClean')}
            </Badge>
            {status.git_head && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                HEAD {status.git_head.slice(0, 8)}
              </span>
            )}
          </>
        ) : (
          <span className="text-[var(--text-muted)]">
            {isZh ? '状态暂不可用' : 'Status unavailable'}
          </span>
        )}
      </div>

      {status?.changed_files && status.changed_files.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {status.changed_files.slice(0, 12).map((rel) => (
            <span
              key={rel}
              className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
            >
              {rel}
            </span>
          ))}
        </div>
      )}

      <div className="pt-1">
        <SyncPanel repo={repo} readOnly={readOnly} onDeleted={onDeleted} />
      </div>
    </div>
  )
}

export function ReposPage() {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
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
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto max-w-5xl space-y-6 px-6 pb-20 pt-22 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
              <Database className="h-5 w-5 text-[var(--text-muted)]" />
              {t('repos.title')}
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{t('repos.subtitle')}</p>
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

        {reposQuery.isLoading ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            {t('repos.loading')}
          </div>
        ) : repos.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--border-strong)] p-12 text-center text-xs text-[var(--text-muted)]">
            {t('repos.empty')}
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

        <div className="weft-card rounded-3xl p-6 text-xs">
          <div className="mb-3.5 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Wrench className="h-4 w-4 text-[var(--text-muted)]" />
            {t('repos.toolchain')}
          </div>
          {deps.length === 0 ? (
            <div className="text-[var(--text-muted)]">
              {isZh ? '暂无依赖工具链报告。' : 'No dependency report available.'}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              {deps.map((dep) => (
                <div
                  key={dep.name}
                  className="flex items-center justify-between rounded-2xl bg-[var(--bg-well)] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono font-medium text-[var(--text-primary)]">
                      <span>{dep.name}</span>
                      {dep.source && (
                        <span className="rounded-full bg-[var(--bg-elevated)] px-1.5 text-[9px] text-[var(--text-muted)]">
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
                      {t('repos.ready')}
                    </Badge>
                  ) : (
                    <Badge tone="danger">
                      <XCircle className="h-3 w-3" />
                      {t('repos.missing')}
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
