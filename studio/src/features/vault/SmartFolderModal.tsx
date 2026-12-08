import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createCollection, patchCollection } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

const MUTED_DOT_COLORS = ['#5a5a56', '#2563eb', '#059669', '#d97706', '#dc2626', '#0d9488'] as const

export function SmartFolderModal() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const modal = useUIStore((s) => s.smartFolderModal)
  const close = useUIStore((s) => s.closeSmartFolderModal)
  const pushToast = useUIStore((s) => s.pushToast)

  const [name, setName] = useState(modal.initialName ?? '')
  const [queryExpr, setQueryExpr] = useState(modal.initialQuery ?? '')
  const [color, setColor] = useState<string>(modal.initialColor || MUTED_DOT_COLORS[0])
  const [saving, setSaving] = useState(false)

  const isSmart = modal.kind === 'smart'
  const title = modal.editingId
    ? isSmart
      ? t('folder.editSmartTitle')
      : t('folder.editFolderTitle')
    : isSmart
      ? t('folder.createSmartTitle')
      : t('folder.createFolderTitle')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      if (modal.editingId) {
        await patchCollection(modal.editingId, {
          name: name.trim(),
          query_expr: isSmart ? queryExpr.trim() : undefined,
          color,
        })
      } else {
        await createCollection({
          name: name.trim(),
          kind: modal.kind,
          query_expr: isSmart ? queryExpr.trim() : undefined,
          color,
        })
      }
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({ tone: 'success', title: t('common.saved') })
      close()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={modal.open} onClose={close} title={title} widthClass="max-w-md">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('folder.nameLabel')}
          </label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('folder.namePlaceholder')}
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
        </div>

        {isSmart && (
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
              {t('folder.queryLabel')}
            </label>
            <input
              required
              value={queryExpr}
              onChange={(e) => setQueryExpr(e.target.value)}
              placeholder={t('folder.queryPlaceholder')}
              className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('folder.colorLabel')}
          </label>
          <div className="flex items-center gap-2">
            {MUTED_DOT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color ${hex}`}
                onClick={() => setColor(hex)}
                style={{ backgroundColor: hex }}
                className={`h-5 w-5 rounded-full border cursor-pointer ${
                  color === hex ? 'border-[var(--ink)] ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-surface)]' : 'border-black/15'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
