import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Plus, Search, Star, X } from 'lucide-react'
import { addProjectAsset, removeProjectAsset, updateProject } from '../../api/endpoints/projects'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CreatorProjectDTO, ProjectAssetRole } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface ProjectAssetStripProps {
  project: CreatorProjectDTO
  readOnly: boolean
  variant?: 'strip' | 'popover'
  onInsertRef: (assetId: string, title?: string) => void
  onUpdated: () => void
  onOpenAttachModal?: () => void
}

export function ProjectAssetAttachModal({
  open,
  onClose,
  project,
  onUpdated,
}: {
  open: boolean
  onClose: () => void
  project: CreatorProjectDTO
  onUpdated: () => void
}) {
  const { t } = useI18n()
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerRole, setPickerRole] = useState<ProjectAssetRole>('inspiration')
  const [optimisticLinkedIds, setOptimisticLinkedIds] = useState<Set<string>>(() => new Set())
  const [attachingId, setAttachingId] = useState<string | null>(null)
  const handleClose = () => {
    setOptimisticLinkedIds(new Set())
    onClose()
  }

  const pickerAssetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ q: pickerSearch || undefined, limit: 24 }),
    queryFn: ({ signal }) => listAssets({ q: pickerSearch || undefined, limit: 24 }, signal),
    enabled: open,
    retry: false,
  })

  const linked = project.assets ?? []

  return (
    <Modal open={open} onClose={handleClose} title={t('build.assetPickerTitle')} widthClass="max-w-lg">
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-8 flex-1 items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5">
          <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
          <input
            value={pickerSearch}
            onChange={(e) => setPickerSearch(e.target.value)}
            placeholder={t('build.assetPickerSearch')}
            className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
          />
        </div>
        <CustomSelect
          value={pickerRole}
          onChange={(v) => setPickerRole(v as ProjectAssetRole)}
          className="w-32"
          ariaLabel="Asset role"
          options={[
            { value: 'inspiration', label: t('build.roleInspiration') },
            { value: 'prototype', label: t('build.rolePrototype') },
            { value: 'deliverable', label: t('build.roleDeliverable') },
            { value: 'pack_item', label: t('build.rolePackItem') },
          ]}
        />
      </div>
      <div className="max-h-72 divide-y divide-[var(--line)] overflow-y-auto rounded-[6px] border border-[var(--line)]">
        {pickerAssetsQuery.isError ? (
          <div
            data-testid="project-asset-picker-query-error"
            role="status"
            className="flex items-center gap-2 px-3 py-6 text-[11px] text-[var(--danger)]"
          >
            <span className="min-w-0 flex-1">{t('build.dataUnavailable')}</span>
            <button
              type="button"
              className="cursor-pointer font-medium underline underline-offset-2"
              onClick={() => void pickerAssetsQuery.refetch()}
            >
              {t('build.retryData')}
            </button>
          </div>
        ) : (pickerAssetsQuery.data?.items ?? []).map((asset) => {
          const already =
            linked.some((l) => l.asset_id === asset.id) || optimisticLinkedIds.has(asset.id)
          const busy = attachingId === asset.id
          return (
            <button
              key={asset.id}
              type="button"
              disabled={already || busy}
              onClick={async () => {
                setAttachingId(asset.id)
                try {
                  await addProjectAsset(project.id, { asset_id: asset.id, role: pickerRole })
                  setOptimisticLinkedIds((prev) => new Set(prev).add(asset.id))
                  onUpdated()
                } finally {
                  setAttachingId((cur) => (cur === asset.id ? null : cur))
                }
              }}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
            >
              <span className="truncate font-medium text-[var(--ink)]">{asset.title || asset.id}</span>
              {already ? (
                <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
              ) : (
                <span className="text-[10px] text-[var(--ink-3)]">
                  {t(`stage.${asset.stage}` as const)}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" variant="secondary" onClick={handleClose}>
          {t('common.close')}
        </Button>
      </div>
    </Modal>
  )
}

export function ProjectAssetStrip({
  project,
  readOnly,
  variant = 'strip',
  onInsertRef,
  onUpdated,
  onOpenAttachModal,
}: ProjectAssetStripProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { mbt } = useMdBuildT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [internalPickerOpen, setInternalPickerOpen] = useState(false)

  const linked = project.assets ?? []
  const isPopover = variant === 'popover'

  const roleLabel = (role: ProjectAssetRole) =>
    role === 'prototype'
      ? t('build.rolePrototype')
      : role === 'deliverable'
        ? t('build.roleDeliverable')
        : role === 'pack_item'
          ? t('build.rolePackItem')
          : t('build.roleInspiration')

  const handleOpenPicker = () => {
    if (onOpenAttachModal) {
      onOpenAttachModal()
      return
    }
    setInternalPickerOpen(true)
  }

  return (
    <>
      <div
        data-testid="project-asset-strip"
        className={
          isPopover
            ? 'p-1'
            : 'border-b border-[var(--line)] bg-[var(--bg-rail)]/45 px-5 py-2'
        }
      >
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-semibold text-[var(--ink-2)]">
            {t('build.linkedAssets')} ({linked.length})
          </span>
          {!readOnly && (
            <Button size="xs" variant="ghost" onClick={handleOpenPicker}>
              <Plus className="h-3 w-3" />
              <span>{t('build.attachAsset')}</span>
            </Button>
          )}
        </div>

        {linked.length === 0 ? (
          <div className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-4 text-center text-[11px] text-[var(--ink-3)]">
            {mbt('build.linkedAssetsEmpty')}
          </div>
        ) : (
          <div
            className={
              isPopover
                ? 'max-h-72 space-y-1.5 overflow-y-auto pr-0.5'
                : 'flex gap-2 overflow-x-auto pb-1'
            }
          >
            {linked.map((link) => {
              const title = link.asset?.title || link.asset_id
              return (
                <div
                  key={link.asset_id}
                  className={`flex items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 text-[11px] shadow-2xs transition-colors hover:border-[var(--line-strong)] ${
                    isPopover ? 'w-full' : 'w-48 shrink-0'
                  }`}
                >
                  <img
                    src={link.asset?.thumb_url || resolveAssetMediaUrl(link.asset_id, 'thumb256')}
                    alt={title}
                    onError={(e) => {
                      e.currentTarget.style.display = 'none'
                    }}
                    className="h-8 w-8 shrink-0 rounded-[7px] bg-[var(--bg-rail)] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[var(--ink)]">{title}</div>
                    <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                      <span className="truncate">{roleLabel(link.role)}</span>
                      {!readOnly && (
                        <button
                          type="button"
                          data-testid={`project-asset-insert-${link.asset_id}`}
                          title={t('build.insertRef')}
                          onClick={() => onInsertRef(link.asset_id, link.asset?.title)}
                          className="shrink-0 font-medium text-[var(--signal)] hover:underline cursor-pointer"
                        >
                          {ct('build.insertRefShort')}
                        </button>
                      )}
                      {!readOnly && link.asset?.blob?.media_kind === 'image' && (
                        <button
                          type="button"
                          title={
                            project.cover_asset_id === link.asset_id
                              ? t('build.currentCover')
                              : t('build.setCover')
                          }
                          aria-label={t('build.setCover')}
                          onClick={async () => {
                            await updateProject(project.id, { cover_asset_id: link.asset_id })
                            onUpdated()
                            pushToast({ tone: 'success', title: t('build.coverUpdatedToast') })
                          }}
                          className={`inline-flex items-center cursor-pointer ${
                            project.cover_asset_id === link.asset_id
                              ? 'text-[var(--star)]'
                              : 'text-[var(--ink-3)] hover:text-[var(--star)]'
                          }`}
                        >
                          <Star
                            className={`h-2.5 w-2.5 ${
                              project.cover_asset_id === link.asset_id ? 'fill-current' : ''
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={ct('build.detachAsset')}
                      onClick={async () => {
                        await removeProjectAsset(project.id, link.asset_id)
                        onUpdated()
                      }}
                      className="rounded-[6px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {!onOpenAttachModal && (
        <ProjectAssetAttachModal
          open={internalPickerOpen}
          onClose={() => setInternalPickerOpen(false)}
          project={project}
          onUpdated={onUpdated}
        />
      )}
    </>
  )
}
