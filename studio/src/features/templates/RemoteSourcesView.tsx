import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { GitBranch, Globe, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  deleteRemoteSource,
  getRemoteCatalog,
  installRemoteItem,
  listRemoteSources,
  syncRemoteSource,
} from '../../api/endpoints/remotes'
import type { RemoteCatalogItemDTO, RemoteSourceDTO } from '../../api/types.gen'
import { buildDramaUrl } from '../../app/router'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AddRemoteSourceModal } from './AddRemoteSourceModal'
import { RemotePackCard, renderRemoteTierBadge } from './RemotePackCard'

interface RemoteSourcesViewProps {
  activeRepoId?: string
  writeDisabled: boolean
  addModalOpen: boolean
  onSetAddModalOpen: (open: boolean) => void
}

export function RemoteSourcesView({
  activeRepoId,
  writeDisabled,
  addModalOpen,
  onSetAddModalOpen,
}: RemoteSourcesViewProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [selectedSourceId, setSelectedSourceId] = useState<string>('')
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [installingKey, setInstallingKey] = useState<string | null>(null)
  const [expandedPromptId, setExpandedPromptId] = useState<string | null>(null)

  const sourcesQuery = useQuery({
    queryKey: queryKeys.remoteSources,
    queryFn: ({ signal }) => listRemoteSources(signal),
  })

  const sources = useMemo(() => sourcesQuery.data?.items ?? [], [sourcesQuery.data?.items])
  const activeSource: RemoteSourceDTO | null = useMemo(() => {
    if (selectedSourceId) {
      const exact = sources.find((s) => s.id === selectedSourceId)
      if (exact) return exact
    }
    return sources[0] ?? null
  }, [selectedSourceId, sources])

  const catalogQuery = useQuery({
    queryKey: queryKeys.remoteCatalog(activeSource?.id ?? ''),
    queryFn: ({ signal }) => getRemoteCatalog(activeSource!.id, signal),
    enabled: Boolean(activeSource?.id),
  })

  const catalogItems = catalogQuery.data?.items ?? []

  const handleSync = async (source: RemoteSourceDTO) => {
    if (writeDisabled || syncingId) return
    setSyncingId(source.id)
    try {
      const res = await syncRemoteSource(source.id)
      void qc.invalidateQueries({ queryKey: queryKeys.remoteSources })
      void qc.invalidateQueries({ queryKey: queryKeys.remoteCatalog(source.id) })
      pushToast({
        tone: 'success',
        title: t('templates.remoteSyncedToast', { name: source.name }),
        description: res.message,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSyncingId(null)
    }
  }

  const handleDeleteSource = async (source: RemoteSourceDTO) => {
    if (writeDisabled || source.builtin) return
    try {
      await deleteRemoteSource(source.id)
      void qc.invalidateQueries({ queryKey: queryKeys.remoteSources })
      if (selectedSourceId === source.id) setSelectedSourceId('')
      pushToast({ tone: 'info', title: t('templates.remoteDeletedToast', { name: source.name }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleInstall = async (item: RemoteCatalogItemDTO, createDramaProject: boolean) => {
    if (!activeSource || writeDisabled || installingKey) return
    const opKey = `${item.id}:${createDramaProject ? 'drama' : 'fork'}`
    setInstallingKey(opKey)
    try {
      const res = await installRemoteItem(activeSource.id, {
        item_id: item.id,
        target_repo_id: activeRepoId || undefined,
        create_drama_project: createDramaProject,
      })
      void qc.invalidateQueries({ queryKey: queryKeys.remoteCatalog(activeSource.id) })
      if (activeRepoId) {
        void qc.invalidateQueries({ queryKey: queryKeys.solutionsForRepo(activeRepoId) })
      }
      if (res.drama_project_id) {
        void qc.invalidateQueries({ queryKey: queryKeys.dramaProjects })
        pushToast({
          tone: 'success',
          title: t('templates.installedDramaToast'),
          description: item.title || item.name,
        })
        navigate(buildDramaUrl({ project: res.drama_project_id }))
      } else {
        pushToast({
          tone: 'success',
          title: t('templates.installedLocalToast'),
          description: res.solution_ref || item.title,
        })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setInstallingKey(null)
    }
  }

  return (
    <div data-testid="remote-sources-view" className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            {t('templates.remoteSourcesTitle', { count: sources.length })}
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={writeDisabled}
            data-testid="add-remote-source-btn"
            onClick={() => onSetAddModalOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('templates.addRemoteBtn')}</span>
          </Button>
        </div>

        {sourcesQuery.isLoading ? (
          <div className="py-6 text-xs text-[var(--text-muted)]">
            {t('templates.loadingRemotes')}
          </div>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {sources.map((src) => {
              const selected = activeSource?.id === src.id
              const syncing = syncingId === src.id
              return (
                <div
                  key={src.id}
                  role="button"
                  tabIndex={0}
                  data-testid={`remote-source-card-${src.id}`}
                  onClick={() => setSelectedSourceId(src.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedSourceId(src.id)
                    }
                  }}
                  className={`flex min-w-[290px] max-w-[340px] shrink-0 flex-col justify-between gap-3 rounded-2xl p-4 text-left transition-all cursor-pointer ${
                    selected
                      ? 'weft-card ring-1 ring-[var(--accent)]/55'
                      : 'bg-[var(--bg-panel)]/60 hover:bg-[var(--bg-panel)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CreativeIconBadge
                        icon={
                          src.kind === 'builtin_market'
                            ? 'crown'
                            : src.kind === 'git'
                              ? 'git-fork'
                              : 'globe'
                        }
                        accent={src.tier === 'pro' ? 'amber' : 'sky'}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {src.name}
                          </span>
                          {src.tier && renderRemoteTierBadge(src.tier, isZh)}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                          {src.kind === 'git' ? (
                            <GitBranch className="h-3 w-3 shrink-0" />
                          ) : (
                            <Globe className="h-3 w-3 shrink-0" />
                          )}
                          <span className="truncate">{src.url}</span>
                        </div>
                      </div>
                    </div>

                    {!src.builtin && !writeDisabled && (
                      <button
                        type="button"
                        aria-label={isZh ? `删除源 ${src.name}` : `Delete ${src.name}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDeleteSource(src)
                        }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        {src.item_count} {isZh ? '套包' : 'packs'}
                      </span>
                      {src.updates_available > 0 && (
                        <Badge tone="amber">
                          {t('templates.updatesAvailable', { count: src.updates_available })}
                        </Badge>
                      )}
                    </div>

                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={writeDisabled || syncing}
                      data-testid={`sync-remote-btn-${src.id}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        void handleSync(src)
                      }}
                    >
                      <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                      <span>{t('templates.syncRemote')}</span>
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        {catalogQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t('templates.loadingCatalog')}</span>
          </div>
        ) : catalogItems.length === 0 ? (
          <div className="weft-card rounded-3xl p-12 text-center text-xs text-[var(--text-muted)]">
            {t('templates.emptyCatalog')}
          </div>
        ) : (
          <div
            data-testid="remote-catalog-grid"
            className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
          >
            {catalogItems.map((item) => (
              <RemotePackCard
                key={item.id}
                item={item}
                expanded={expandedPromptId === item.id}
                writeDisabled={writeDisabled}
                busyDrama={installingKey === `${item.id}:drama`}
                busyFork={installingKey === `${item.id}:fork`}
                anyBusy={Boolean(installingKey)}
                onToggleExpand={() =>
                  setExpandedPromptId(expandedPromptId === item.id ? null : item.id)
                }
                onInstallAsDrama={() => void handleInstall(item, true)}
                onForkToLocal={() => void handleInstall(item, false)}
              />
            ))}
          </div>
        )}
      </section>

      <AddRemoteSourceModal
        open={addModalOpen}
        onClose={() => onSetAddModalOpen(false)}
        onCreated={(src) => {
          onSetAddModalOpen(false)
          setSelectedSourceId(src.id)
          void qc.invalidateQueries({ queryKey: queryKeys.remoteSources })
        }}
      />
    </div>
  )
}
