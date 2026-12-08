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
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface ProjectAssetStripProps {
  project: CreatorProjectDTO
  readOnly: boolean
  onInsertRef: (assetId: string) => void
  onUpdated: () => void
}

export function ProjectAssetStrip({
  project,
  readOnly,
  onInsertRef,
  onUpdated,
}: ProjectAssetStripProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerRole, setPickerRole] = useState<ProjectAssetRole>('inspiration')

  const pickerAssetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ q: pickerSearch || undefined, limit: 24 }),
    queryFn: ({ signal }) => listAssets({ q: pickerSearch || undefined, limit: 24 }, signal),
    enabled: pickerOpen,
  })

  const linked = project.assets ?? []

  const roleLabel = (role: ProjectAssetRole) =>
    role === 'prototype'
      ? t('build.rolePrototype')
      : role === 'deliverable'
        ? t('build.roleDeliverable')
        : role === 'pack_item'
          ? t('build.rolePackItem')
          : t('build.roleInspiration')

  return (
    <>
      <div className="border-b border-[var(--line)] bg-[var(--bg-rail)]/45 px-5 py-2">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">
            {t('build.linkedAssets')} ({linked.length})
          </span>
          {!readOnly && (
            <Button size="xs" variant="ghost" onClick={() => setPickerOpen(true)}>
              <Plus className="h-3 w-3" />
              <span>{t('build.attachAsset')}</span>
            </Button>
          )}
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {linked.map((link) => (
            <div
              key={link.asset_id}
              className="flex w-48 shrink-0 items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 text-[11px] shadow-2xs transition-colors hover:border-[var(--line-strong)]"
            >
              <img
                src={link.asset?.thumb_url || resolveAssetMediaUrl(link.asset_id, 'thumb256')}
                alt={link.asset?.title || link.asset_id}
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
                className="h-8 w-8 shrink-0 rounded-[7px] bg-[var(--bg-rail)] object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-[var(--ink)]">
                  {link.asset?.title || link.asset_id}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                  <span className="truncate">{roleLabel(link.role)}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      title={t('build.insertRef')}
                      onClick={() => onInsertRef(link.asset_id)}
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
          ))}
        </div>
      </div>

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={t('build.assetPickerTitle')}
        widthClass="max-w-lg"
      >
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
          {(pickerAssetsQuery.data?.items ?? []).map((asset) => {
            const already = linked.some((l) => l.asset_id === asset.id)
            return (
              <button
                key={asset.id}
                type="button"
                disabled={already}
                onClick={async () => {
                  await addProjectAsset(project.id, { asset_id: asset.id, role: pickerRole })
                  onUpdated()
                  setPickerOpen(false)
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
      </Modal>
    </>
  )
}
