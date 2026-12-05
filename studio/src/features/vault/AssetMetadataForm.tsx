import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Save } from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { patchAsset } from '../../api/endpoints/vault'
import type { AssetDTO, UpdateAssetRequest } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  ASSET_RIGHTS,
  ASSET_SENSITIVITIES,
  CANONICAL_SLOTS,
  CANONICAL_VIEWS,
  QA_STATUSES,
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
      pushToast({ tone: 'success', title: 'Saved asset metadata', description: updated.id })
    } catch (err) {
      if (isWeftAPIError(err) && (err.status === 412 || err.code === 'REVISION_CONFLICT')) {
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
        pushToast({
          tone: 'warning',
          title: 'Revision conflict (412)',
          description: 'Asset was updated elsewhere. Reloaded latest revision.',
        })
      } else {
        pushToast({
          tone: 'error',
          title: 'Failed to save metadata',
          description: err instanceof Error ? err.message : String(err),
        })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Metadata · rev {asset.revision}
        </span>
        <Button
          size="xs"
          variant="primary"
          disabled={readOnly || !dirty || saving}
          onClick={() => void handleSave()}
        >
          <Save className="h-3 w-3" />
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--text-muted)]">Title</span>
        <input
          value={title}
          disabled={readOnly}
          onChange={(e) => setTitle(e.target.value)}
          className="h-7 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--text-muted)]">Slot</span>
          <select
            value={slot}
            disabled={readOnly}
            onChange={(e) => setSlot(e.target.value)}
            className="h-7 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="">(unassigned)</option>
            {CANONICAL_SLOTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--text-muted)]">View ID</span>
          <select
            value={viewId}
            disabled={readOnly}
            onChange={(e) => setViewId(e.target.value)}
            className="h-7 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="">(none)</option>
            {CANONICAL_VIEWS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--text-muted)]">QA</span>
          <select
            value={qaStatus}
            disabled={readOnly}
            onChange={(e) => setQaStatus(e.target.value)}
            className="h-7 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1 text-[11px] text-[var(--text-primary)]"
          >
            {QA_STATUSES.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--text-muted)]">Rights</span>
          <select
            value={rights}
            disabled={readOnly}
            onChange={(e) => setRights(e.target.value)}
            className="h-7 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1 text-[11px] text-[var(--text-primary)]"
          >
            {ASSET_RIGHTS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--text-muted)]">Sensitivity</span>
          <select
            value={sensitivity}
            disabled={readOnly}
            onChange={(e) => setSensitivity(e.target.value)}
            className="h-7 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1 text-[11px] text-[var(--text-primary)]"
          >
            {ASSET_SENSITIVITIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--text-muted)]">Note</span>
        <textarea
          rows={2}
          value={note}
          disabled={readOnly}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Lighting, camera, or QA notes…"
          className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] p-2 text-xs text-[var(--text-primary)]"
        />
      </label>
    </div>
  )
}
