import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, FileText, Plus, Search, Star, X } from 'lucide-react'
import { addProjectAsset, removeProjectAsset, updateProject } from '../../api/endpoints/projects'
import { listAssets } from '../../api/endpoints/vault'
import type { AssetDTO, CreatorProjectDTO, ProjectAssetRole } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n, type TranslationKey } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { pictureUrl } from '../vault/media/mediaKind'

const ROLES: readonly { value: ProjectAssetRole; label: TranslationKey }[] = [
  { value: 'inspiration', label: 'build.roleInspiration' },
  { value: 'prototype', label: 'build.rolePrototype' },
  { value: 'deliverable', label: 'build.roleDeliverable' },
  { value: 'pack_item', label: 'build.rolePackItem' },
]

/** The file as it looks; a file without a picture shows a page. */
function Thumb({ asset }: { asset?: AssetDTO }) {
  const url = asset && pictureUrl(asset)
  const [broken, setBroken] = useState<string>()
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-[var(--bg-tile)] text-[var(--ink-3)]">
      {url && broken !== url ? <img src={url} alt="" loading="lazy" onError={() => setBroken(url)} className="h-full w-full object-cover" /> : <FileText size={16} />}
    </span>
  )
}

export function ProjectAssetAttachModal({ open, onClose, project, onUpdated }: { open: boolean; onClose: () => void; project: CreatorProjectDTO; onUpdated: () => void }) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<ProjectAssetRole>('inspiration')
  const [added, setAdded] = useState<ReadonlySet<string>>(() => new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const close = () => { setAdded(new Set()); onClose() }
  const found = useQuery({
    queryKey: queryKeys.vaultAssets({ q: search || undefined, limit: 24 }),
    queryFn: ({ signal }) => listAssets({ q: search || undefined, limit: 24 }, signal),
    enabled: open,
    retry: false,
  })
  const linked = project.assets ?? []
  const attach = async (id: string) => {
    setBusy(id)
    try {
      await addProjectAsset(project.id, { asset_id: id, role })
      setAdded((prev) => new Set(prev).add(id))
      onUpdated()
    } finally {
      setBusy((cur) => (cur === id ? null : cur))
    }
  }

  return (
    <Modal open={open} onClose={close} title={t('build.assetPickerTitle')} widthClass="max-w-lg">
      <div className="mb-3 flex items-center gap-2">
        <label className="weft-search min-w-0 flex-1">
          <Search size={15} aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('build.assetPickerSearch')} className="weft-bare-input" />
        </label>
        <CustomSelect value={role} onChange={(v) => setRole(v as ProjectAssetRole)} className="w-32" ariaLabel={t('build.attachAsset')} options={ROLES.map((r) => ({ value: r.value, label: t(r.label) }))} />
      </div>
      <div className="max-h-80 overflow-y-auto" aria-busy={found.isPending}>
        {found.isError ? (
          <div data-testid="project-asset-picker-query-error" role="status" className="flex items-center gap-2 px-2 py-6 text-[13px] text-[var(--ink-2)]">
            <span className="min-w-0 flex-1">{t('build.dataUnavailable')}</span>
            <Button size="sm" onClick={() => void found.refetch()}>{t('build.retryData')}</Button>
          </div>
        ) : (found.data?.items ?? []).map((asset) => {
          const already = added.has(asset.id) || linked.some((l) => l.asset_id === asset.id)
          return (
            <button key={asset.id} type="button" disabled={already || busy === asset.id} onClick={() => void attach(asset.id)} className="weft-menu-row !py-1.5 disabled:!opacity-100">
              <Thumb asset={asset} />
              <span className="min-w-0 flex-1 truncate">{asset.title || asset.id}</span>
              {already ? <Check size={16} className="!text-[var(--ok)]" /> : <Plus size={16} />}
            </button>
          )
        })}
      </div>
    </Modal>
  )
}

/** The files a document leans on: put one into the text, make one its cover, or let it go. */
export function ProjectAssetStrip({ project, readOnly, onInsertRef, onUpdated, onOpenAttachModal }: {
  project: CreatorProjectDTO
  readOnly: boolean
  onInsertRef: (assetId: string, title?: string) => void
  onUpdated: () => void
  onOpenAttachModal: () => void
}) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { mbt } = useMdBuildT()
  const pushToast = useUIStore((s) => s.pushToast)
  const linked = project.assets ?? []
  const roleLabel = (role: ProjectAssetRole) => t((ROLES.find((r) => r.value === role) ?? ROLES[0]).label)

  return (
    <div data-testid="project-asset-strip">
      <div className="flex items-center justify-between gap-2 pb-1 pl-1">
        <h3 className="text-[13px] font-semibold text-[var(--ink)]">{t('build.linkedAssets')}</h3>
        {!readOnly && <button type="button" className="weft-tool !px-2.5" onClick={onOpenAttachModal}><Plus size={15} />{t('build.attachAsset')}</button>}
      </div>
      {linked.length === 0 && <p className="px-1 pb-2 text-[13px] leading-5 text-[var(--ink-2)]">{mbt('build.linkedAssetsEmpty')}</p>}
      <ul className="max-h-[320px] overflow-y-auto">
        {linked.map((link) => {
          const title = link.asset?.title || link.asset_id
          const isCover = project.cover_asset_id === link.asset_id
          return (
            <li key={link.asset_id} className="flex items-center gap-2.5 rounded-[10px] p-1 pr-0">
              <Thumb asset={link.asset} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] leading-5 text-[var(--ink)]" title={title}>{title}</div>
                <div className="text-[12px] leading-[18px] text-[var(--ink-3)]">{isCover ? t('build.currentCover') : roleLabel(link.role)}</div>
              </div>
              {!readOnly && (
                <span className="flex shrink-0 items-center">
                  <button type="button" data-testid={`project-asset-insert-${link.asset_id}`} title={t('build.insertRef')} onClick={() => onInsertRef(link.asset_id, link.asset?.title)} className="weft-tool !h-[26px] !px-2 !text-[12px]">{ct('build.insertRefShort')}</button>
                  {link.asset && pictureUrl(link.asset) && (
                    <button type="button" className="weft-icon-btn" data-size="sm" title={isCover ? t('build.currentCover') : t('build.setCover')} aria-label={t('build.setCover')} disabled={isCover}
                      onClick={async () => { await updateProject(project.id, { cover_asset_id: link.asset_id }); onUpdated(); pushToast({ tone: 'success', title: t('build.coverUpdatedToast') }) }}>
                      <Star size={14} className={isCover ? 'fill-current' : ''} />
                    </button>
                  )}
                  <button type="button" className="weft-icon-btn" data-size="sm" aria-label={ct('build.detachAsset')} title={ct('build.detachAsset')} onClick={async () => { await removeProjectAsset(project.id, link.asset_id); onUpdated() }}><X size={14} /></button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
