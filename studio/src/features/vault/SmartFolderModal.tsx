import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createCollection, listCollections, patchCollection } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { DEFAULT_SWATCH_HEX, getSwatchLabel, PAPER_SWATCHES } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type SmartFolderModalState } from '../../state/ui'
import { buildFolderPathOptions } from './folderTree'
import { SmartFolderRuleBuilder } from './SmartFolderRuleBuilder'

export function SmartFolderModal() {
  const modal = useUIStore((s) => s.smartFolderModal)
  const close = useUIStore((s) => s.closeSmartFolderModal)
  const formKey = [
    modal.open ? 'open' : 'closed',
    modal.kind,
    modal.editingId ?? 'new',
    modal.parentId ?? '',
    modal.initialName ?? '',
    modal.initialQuery ?? '',
    modal.initialColor ?? '',
  ].join('|')

  return <SmartFolderModalInner key={formKey} modal={modal} close={close} />
}

function SmartFolderModalInner({
  modal,
  close,
}: {
  modal: SmartFolderModalState
  close: () => void
}) {
  const { t, locale } = useI18n()
  const g = useGalleryT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [name, setName] = useState(modal.initialName ?? '')
  const [queryExpr, setQueryExpr] = useState(modal.initialQuery ?? '')
  const [color, setColor] = useState<string>(modal.initialColor || DEFAULT_SWATCH_HEX)
  const [parentId, setParentId] = useState<string>(modal.parentId ?? '')
  const [saving, setSaving] = useState(false)

  const isSmart = modal.kind === 'smart'
  const foldersQuery = useQuery({
    queryKey: queryKeys.vaultCollections('folder'),
    queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal),
    enabled: modal.open && !isSmart,
    staleTime: 20_000,
    retry: false,
  })

  const parentOptions = useMemo(() => {
    const nested = buildFolderPathOptions(foldersQuery.data?.items ?? [], modal.editingId)
    return [
      { value: '', label: t('folder.parentRoot') },
      ...nested.map((opt) => ({ value: opt.value, label: opt.label })),
    ]
  }, [foldersQuery.data?.items, modal.editingId, t])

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
          parent_id: isSmart ? undefined : parentId,
          query_expr: isSmart ? queryExpr.trim() : undefined,
          color,
        })
      } else {
        await createCollection({
          name: name.trim(),
          kind: modal.kind,
          parent_id: isSmart ? undefined : parentId || undefined,
          query_expr: isSmart ? queryExpr.trim() : undefined,
          color,
        })
      }
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({ tone: 'success', title: t('common.saved') })
      close()
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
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
          <Input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('folder.namePlaceholder')}
          />
        </div>

        {!isSmart && (
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
              {t('folder.parentLabel')}
            </label>
            <CustomSelect
              value={parentId}
              onChange={setParentId}
              className="w-full"
              ariaLabel={t('folder.parentLabel')}
              options={parentOptions}
            />
          </div>
        )}

        {isSmart && (
          <>
            <SmartFolderRuleBuilder queryExpr={queryExpr} onChangeQuery={setQueryExpr} />
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                {t('folder.queryLabel')}
              </label>
              <Input
                required
                mono
                value={queryExpr}
                onChange={(e) => setQueryExpr(e.target.value)}
                placeholder={t('folder.queryPlaceholder')}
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
