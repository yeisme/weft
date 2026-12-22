import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { Folder, Plus, RefreshCw, Sparkles, X } from 'lucide-react'
import { addProjectAsset, listProjects } from '../../api/endpoints/projects'
import { addCollectionItem, listCollections, removeCollectionItem } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import { buildLibraryUrl } from '../../app/router'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { dispatchRegisterUndo } from '../../state/undoStore'
import { buildFolderPathOptions, getFolderBreadcrumbLabel } from './folderTree'

interface AssetInspectorTagsProps {
  assetId: string
  collectionIds?: string[]
  tagLabels: string[]
  suggestedTags: string[]
  readOnly: boolean
  busyAi: boolean
  onFilterByTag?: (tag: string) => void
  onUpdateTags: (nextTags: string[]) => Promise<boolean>
  onAutoTag: () => Promise<void>
  onDismissSuggestion: (tag: string) => void
  onApplyAllSuggestions: () => Promise<void>
}

function RouterFolderButton({ folderId, color, pathLabel }: { folderId: string; color?: string; pathLabel: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(buildLibraryUrl({ folder: folderId }))} className="inline-flex min-w-0 cursor-pointer items-center gap-1 hover:text-[var(--signal)]" title={pathLabel}>
      <Folder className="h-3 w-3 shrink-0" style={color ? { color } : undefined} />
      <span className="truncate">{pathLabel}</span>
    </button>
  )
}

export function AssetInspectorTags({
  assetId,
  collectionIds,
  tagLabels,
  suggestedTags,
  readOnly,
  busyAi,
  onFilterByTag,
  onUpdateTags,
  onAutoTag,
  onDismissSuggestion,
  onApplyAllSuggestions,
}: AssetInspectorTagsProps) {
  const { t } = useI18n()
  const g = useGalleryT()
  const qc = useQueryClient()
  const inRouter = useInRouterContext()
  const pushToast = useUIStore((s) => s.pushToast)
  const [tagInput, setTagInput] = useState('')

  const foldersQuery = useQuery({
    queryKey: queryKeys.vaultCollections('folder'),
    queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal),
    staleTime: 30_000,
    retry: false,
  })

  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
    staleTime: 30_000,
    retry: false,
  })

  const allFolders = useMemo(() => foldersQuery.data?.items ?? [], [foldersQuery.data?.items])
  const memberFolderIds = useMemo(() => {
    const ids = new Set<string>(collectionIds ?? [])
    for (const col of allFolders) {
      if (col.items?.some((it) => it.asset_id === assetId)) ids.add(col.id)
    }
    return ids
  }, [allFolders, assetId, collectionIds])

  const memberFolders = useMemo(
    () => allFolders.filter((f) => memberFolderIds.has(f.id)),
    [allFolders, memberFolderIds],
  )
  const addableFolderOptions = useMemo(
    () =>
      buildFolderPathOptions(allFolders)
        .filter((opt) => !memberFolderIds.has(opt.value))
        .map((opt) => ({ value: opt.value, label: opt.label })),
    [allFolders, memberFolderIds],
  )

  const invalidateFolderMembership = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(assetId) })
  }

  const handleAddTag = async (raw: string) => {
    const clean = raw.trim().replace(/^#/, '')
    if (!clean || readOnly || tagLabels.includes(clean)) return false
    const applied = await onUpdateTags([...tagLabels, clean])
    if (applied) setTagInput('')
    return applied
  }

  const handleRemoveFolder = async (folderId: string, folderName: string) => {
    if (readOnly) return
    try {
      await removeCollectionItem(folderId, assetId)
      invalidateFolderMembership()
      dispatchRegisterUndo({
        label: t('folder.removedAssetToast', { name: folderName }),
        undo: async () => {
          await addCollectionItem(folderId, assetId)
          invalidateFolderMembership()
        },
        redo: async () => {
          await removeCollectionItem(folderId, assetId)
          invalidateFolderMembership()
        },
      })
      pushToast({ tone: 'success', title: t('folder.removedAssetToast', { name: folderName }) })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  return (
    <>
      <section className="border-b border-[var(--line)] py-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--ink-2)]">
            {t('inspector.tags')}
          </span>
          {!readOnly && (
            <button
              type="button"
              disabled={busyAi}
              onClick={() => void onAutoTag()}
              className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--signal-bg)] cursor-pointer disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3" />
              <span>{t('inspector.autoTag')}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {tagLabels.map((label) => (
            <span
              key={label}
              className="inline-flex max-w-full items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]"
            >
              <button
                type="button"
                onClick={() => onFilterByTag?.(label)}
                title={label} className="truncate hover:text-[var(--signal)] cursor-pointer"
              >
                #{label}
              </button>
              {!readOnly && (
                <button
                  type="button"
                  aria-label={`Remove ${label}`}
                  onClick={() => void onUpdateTags(tagLabels.filter((tg) => tg !== label))}
                  className="text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </span>
          ))}
        </div>

        {!readOnly && (
          <div className="mt-1.5 flex items-center gap-1">
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleAddTag(tagInput)
                }
              }}
              placeholder={t('inspector.addTagPlaceholder')}
              className="h-7 min-w-0 flex-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
            <button
              type="button"
              aria-label={g('sheet.addTag')}
              onClick={() => void handleAddTag(tagInput)}
              className="flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {suggestedTags.length > 0 && (
          <div className="mt-2 rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-bg)] p-2">
            <div className="mb-1 flex items-center justify-between text-[10px]">
              <span className="font-medium text-[var(--signal)]">{t('inspector.suggestedTags')}</span>
              <button
                type="button"
                onClick={() => void onApplyAllSuggestions()}
                className="font-medium text-[var(--signal)] underline cursor-pointer"
              >
                {t('inspector.applyAll')}
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {suggestedTags.map((tg) => (
                <button
                  key={tg}
                  type="button"
                  onClick={() => {
                    void handleAddTag(tg).then((applied) => {
                      if (applied) onDismissSuggestion(tg)
                    })
                  }}
                  className="rounded-[4px] border border-[var(--signal-border)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--ink)] hover:border-[var(--signal)] cursor-pointer"
                >
                  + #{tg}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="space-y-1.5 border-b border-[var(--line)] py-3">
        <span className="block text-xs font-medium text-[var(--ink-2)]">
          {t('inspector.foldersAndProjects')}
        </span>

        {memberFolders.length > 0 && (
          <div className="flex flex-wrap gap-1 pb-0.5" data-testid="inspector-folder-chips">
            {memberFolders.map((folder) => {
              const pathLabel = getFolderBreadcrumbLabel(allFolders, folder.id) || folder.name
              return (
                <span
                  key={folder.id}
                  data-testid={`inspector-folder-chip-${folder.id}`}
                  className="inline-flex max-w-full items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]"
                >
                  {inRouter ? (
                    <RouterFolderButton folderId={folder.id} color={folder.color} pathLabel={pathLabel} />
                  ) : (
                    <span className="inline-flex min-w-0 items-center gap-1" title={pathLabel}>
                      <Folder className="h-3 w-3 shrink-0" style={folder.color ? { color: folder.color } : undefined} />
                      <span className="truncate">{pathLabel}</span>
                    </span>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      data-testid={`inspector-folder-remove-${folder.id}`}
                      aria-label={`${t('folder.removeAsset')}: ${folder.name}`}
                      onClick={() => void handleRemoveFolder(folder.id, folder.name)}
                      className="shrink-0 cursor-pointer text-[var(--ink-3)] hover:text-[var(--ink)]"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </span>
              )
            })}
          </div>
        )}

        {!readOnly && (
          <>
            <CustomSelect
              value=""
              placeholder={t('inspector.addToFolder')}
              variant="compact"
              className="w-full"
              ariaLabel={t('inspector.addToFolder')}
              disabled={foldersQuery.isPending || foldersQuery.isError}
              options={addableFolderOptions}
              onChange={async (folderId) => {
                if (!folderId) return
                try {
                  await addCollectionItem(folderId, assetId)
                  invalidateFolderMembership()
                  pushToast({ tone: 'success', title: t('common.saved') })
                } catch (err) {
                  pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
                }
              }}
            />
            {foldersQuery.isError && (
              <div className="flex items-center justify-between gap-2 px-1 text-[10px] text-[var(--ink-3)]">
                <span>{t('inspector.foldersUnavailable')}</span>
                <button
                  type="button"
                  data-testid="inspector-folders-retry"
                  onClick={() => void foldersQuery.refetch()}
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--signal)] hover:underline cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t('common.refresh')}
                </button>
              </div>
            )}
            <CustomSelect
              value=""
              placeholder={t('inspector.attachToProject')}
              variant="compact"
              className="w-full"
              ariaLabel={t('inspector.attachToProject')}
              disabled={projectsQuery.isPending || projectsQuery.isError}
              options={(projectsQuery.data?.items ?? []).map((p) => ({ value: p.id, label: p.title }))}
              onChange={async (projectId) => {
                if (!projectId) return
                try {
                  await addProjectAsset(projectId, { asset_id: assetId, role: 'inspiration' })
                  void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
                  pushToast({ tone: 'success', title: t('common.saved') })
                } catch (err) {
                  pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
                }
              }}
            />
            {projectsQuery.isError && (
              <div className="flex items-center justify-between gap-2 px-1 text-[10px] text-[var(--ink-3)]">
                <span>{t('inspector.projectsUnavailable')}</span>
                <button
                  type="button"
                  data-testid="inspector-projects-retry"
                  onClick={() => void projectsQuery.refetch()}
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--signal)] hover:underline cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t('common.refresh')}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  )
}
