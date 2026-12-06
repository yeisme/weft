import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Save } from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { patchAsset } from '../../api/endpoints/vault'
import type { AssetDTO, UpdateAssetRequest } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  ASSET_RIGHTS,
  ASSET_SENSITIVITIES,
  CANONICAL_SLOTS,
  CANONICAL_VIEWS,
  QA_STATUSES,
  getQaLabel,
  getRightsLabel,
  getSensitivityLabel,
  getSlotLabel,
  getViewLabel,
} from './vaultConstants'

interface AssetMetadataFormProps {
  asset: AssetDTO
  readOnly?: boolean
  onUpdated: (asset: AssetDTO) => void
}

export function AssetMetadataForm({
  asset,
  readOnly = false,
  onUpdated,
}: AssetMetadataFormProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [title, setTitle] = useState(asset.title)
  const [note, setNote] = useState(asset.note ?? '')
  const [slot, setSlot] = useState(asset.slot ?? '')
  const [viewId, setViewId] = useState(asset.view_id ?? '')
  const [rights, setRights] = useState(asset.rights)
  const [sensitivity, setSensitivity] = useState(asset.sensitivity)
  const [qaStatus, setQaStatus] = useState(asset.qa_status)
  const [saving, setSaving] = useState(false)

  const slotOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: t('lightbox.unassigned') },
      ...CANONICAL_SLOTS.map((s) => ({
        value: s.id,
        label: getSlotLabel(s.id, locale),
        badge: locale === 'zh-CN' ? s.id : undefined,
      })),
    ],
    [locale, t],
  )

  const viewOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: t('lightbox.none') },
      ...CANONICAL_VIEWS.map((v) => ({
        value: v.id,
        label: getViewLabel(v.id, locale),
      })),
    ],
    [locale, t],
  )

  const qaOptions = useMemo<CustomSelectOption[]>(
    () => QA_STATUSES.map((q) => ({ value: q, label: getQaLabel(q, locale) })),
    [locale],
  )

  const rightsOptions = useMemo<CustomSelectOption[]>(
    () => ASSET_RIGHTS.map((r) => ({ value: r, label: getRightsLabel(r, locale) })),
    [locale],
  )

  const sensitivityOptions = useMemo<CustomSelectOption[]>(
    () => ASSET_SENSITIVITIES.map((s) => ({ value: s, label: getSensitivityLabel(s, locale) })),
    [locale],
  )

  const dirty =
    title !== asset.title ||
    note !== (asset.note ?? '') ||
    slot !== (asset.slot ?? '') ||
    viewId !== (asset.view_id ?? '') ||
    rights !== asset.rights ||
    sensitivity !== asset.sensitivity ||
    qaStatus !== asset.qa_status

  const ifMatch = asset.etag || `W/"${asset.revision}"`

  const handleSave = async () => {
    if (readOnly || !dirty) return
    setSaving(true)
    try {
      const payload: UpdateAssetRequest = {
        title: title.trim() || asset.id,
        note,
        slot,
        view_id: viewId,
        rights,
        sensitivity,
        qa_status: qaStatus,
      }
      const updated = await patchAsset(asset.id, payload, ifMatch)
      onUpdated(updated)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({
        tone: 'success',
        title: locale === 'zh-CN' ? '已保存资产属性' : 'Saved asset metadata',
        description: updated.title || updated.id,
      })
    } catch (err) {
      if (isWeftAPIError(err) && (err.status === 412 || err.code === 'REVISION_CONFLICT')) {
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
        pushToast({
          tone: 'warning',
          title: locale === 'zh-CN' ? '修订版本冲突 (412)' : 'Revision conflict (412)',
          description:
            locale === 'zh-CN'
              ? '资产已在别处更新，已自动刷新最新版本。'
              : 'Asset was updated elsewhere. Reloaded latest revision.',
        })
      } else {
        pushToast({
          tone: 'error',
          title: locale === 'zh-CN' ? '保存失败' : 'Failed to save metadata',
          description: err instanceof Error ? err.message : String(err),
        })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
          {t('lightbox.metadata', { rev: asset.revision })}
        </span>
        <Button
          size="xs"
          variant="primary"
          disabled={readOnly || !dirty || saving}
          onClick={() => void handleSave()}
        >
          <Save className="h-3 w-3" />
          {saving ? t('lightbox.saving') : t('lightbox.save')}
        </Button>
      </div>

      <label className="block space-y-1.5">
        <span className="text-[11px] text-[var(--text-muted)]">{t('lightbox.title')}</span>
        <input
          value={title}
          disabled={readOnly}
          onChange={(e) => setTitle(e.target.value)}
          className="weft-well h-9 w-full rounded-xl px-3 text-xs text-[var(--text-primary)]"
        />
      </label>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--text-muted)]">{t('lightbox.slot')}</span>
          <CustomSelect
            variant="compact"
            value={slot}
            disabled={readOnly}
            options={slotOptions}
            onChange={setSlot}
            ariaLabel={t('lightbox.slot')}
            className="w-full"
          />
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--text-muted)]">{t('lightbox.viewId')}</span>
          <CustomSelect
            variant="compact"
            value={viewId}
            disabled={readOnly}
            options={viewOptions}
            onChange={setViewId}
            ariaLabel={t('lightbox.viewId')}
            className="w-full"
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--text-muted)]">{t('lightbox.qa')}</span>
          <CustomSelect
            variant="compact"
            value={qaStatus}
            disabled={readOnly}
            options={qaOptions}
            onChange={setQaStatus}
            ariaLabel={t('lightbox.qa')}
            className="w-full"
          />
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--text-muted)]">{t('lightbox.rights')}</span>
          <CustomSelect
            variant="compact"
            value={rights}
            disabled={readOnly}
            options={rightsOptions}
            onChange={setRights}
            ariaLabel={t('lightbox.rights')}
            className="w-full"
          />
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--text-muted)]">
            {t('lightbox.sensitivity')}
          </span>
          <CustomSelect
            variant="compact"
            value={sensitivity}
            disabled={readOnly}
            options={sensitivityOptions}
            onChange={setSensitivity}
            ariaLabel={t('lightbox.sensitivity')}
            className="w-full"
          />
        </div>
      </div>

      <label className="block space-y-1.5">
        <span className="text-[11px] text-[var(--text-muted)]">{t('lightbox.note')}</span>
        <textarea
          rows={2}
          value={note}
          disabled={readOnly}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('lightbox.notePlaceholder')}
          className="weft-well w-full resize-none rounded-xl p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
        />
      </label>
    </div>
  )
}
