import { useState } from 'react'
import type { ImportPackResponse, LicenseTier } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'

interface NewPackModalProps {
  open: boolean
  onClose: () => void
  onCreate: (title: string, tier: LicenseTier, priceCents: number) => Promise<void>
}

export function NewPackModal({ open, onClose, onCreate }: NewPackModalProps) {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [price, setPrice] = useState('19')
  const [tier, setTier] = useState<LicenseTier>('paid')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    await onCreate(title.trim(), tier, Math.max(0, Math.round((Number(price) || 0) * 100)))
    setTitle('')
  }

  return (
    <Modal open={open} onClose={onClose} title={t('monetize.newPack')} widthClass="max-w-sm">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('build.projectTitlePlaceholder')}
          className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 focus:border-[var(--line-strong)] focus:outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <CustomSelect
            value={tier}
            onChange={(v) => setTier(v as LicenseTier)}
            ariaLabel={t('monetize.licenseTier')}
            options={[
              { value: 'free', label: t('monetize.licenseFree') },
              { value: 'paid', label: t('monetize.licensePaid') },
              { value: 'commercial', label: t('monetize.licenseCommercial') },
              { value: 'private', label: t('monetize.licensePrivate') },
            ]}
          />
          <input
            type="number"
            min={0}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="USD"
            className="h-8 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs focus:border-[var(--line-strong)] focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {t('common.create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

interface ImportPreviewModalProps {
  preview: ImportPackResponse | null
  onClose: () => void
  onConfirm: () => Promise<void>
}

export function ImportPreviewModal({ preview, onClose, onConfirm }: ImportPreviewModalProps) {
  const { t } = useI18n()
  return (
    <Modal open={Boolean(preview)} onClose={onClose} title={t('monetize.importPreviewTitle')} widthClass="max-w-sm">
      {preview && (
        <div className="space-y-3 text-xs">
          <div className="space-y-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-3 font-mono text-[11px]">
            <div>Assets: {preview.imported_assets ?? 0}</div>
            <div>Deduplicated: {preview.deduplicated_assets ?? 0}</div>
            <div>Projects: {preview.imported_projects ?? 0}</div>
            {preview.skipped_restricted ? (
              <div className="text-[var(--star)]">
                Skipped restricted: {preview.skipped_restricted}
              </div>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={() => void onConfirm()}>
              {t('monetize.confirmImport')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
