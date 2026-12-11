import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createCollection, patchCollection } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { DEFAULT_SWATCH_HEX, getSwatchLabel, PAPER_SWATCHES } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SmartFolderRuleBuilder } from './SmartFolderRuleBuilder'

export function SmartFolderModal() {
  const { t, locale } = useI18n()
  const g = useGalleryT()
  const qc = useQueryClient()
  const modal = useUIStore((s) => s.smartFolderModal)
  const close = useUIStore((s) => s.closeSmartFolderModal)
  const pushToast = useUIStore((s) => s.pushToast)

  const [name, setName] = useState(modal.initialName ?? '')
  const [queryExpr, setQueryExpr] = useState(modal.initialQuery ?? '')
  const [color, setColor] = useState<string>(modal.initialColor || DEFAULT_SWATCH_HEX)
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
          <>
            <SmartFolderRuleBuilder queryExpr={queryExpr} onChangeQuery={setQueryExpr} />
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
          </>
        )}

        <div>
          <label className="mb-1.5 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('folder.colorLabel')}
          </label>
          <div role="group" aria-label={t('folder.colorLabel')} className="flex flex-wrap items-center gap-1">
            {PAPER_SWATCHES.map((swatch) => (
              <button
                key={swatch.id}
                type="button"
                aria-pressed={color === swatch.hex}
                aria-label={g('folder.swatchAria', { name: getSwatchLabel(swatch.hex, locale) })}
                title={getSwatchLabel(swatch.hex, locale)}
                onClick={() => setColor(swatch.hex)}
                style={{ backgroundColor: swatch.hex }}
                className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full md:h-6 md:w-6 ${
                  color === swatch.hex ? 'ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-surface)]' : ''
                }`}
              >
                <span className="block h-5 w-5 rounded-full md:h-4 md:w-4" style={{ backgroundColor: swatch.hex }} />
              </button>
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
