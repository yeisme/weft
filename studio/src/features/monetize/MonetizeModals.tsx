import { useState } from 'react'
import type { ImportPackResponse, LicenseTier } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'

interface NewPackModalProps {
  open: boolean
  onClose: () => void
  onCreate: (title: string, tier: LicenseTier, priceCents: number) => Promise<void>
}

export function NewPackModal({ open, onClose, onCreate }: NewPackModalProps) {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [tier, setTier] = useState<LicenseTier>('free')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSubmitting(true)
    try {
      await onCreate(title.trim(), tier, 0)
      setTitle('')
    } catch {
      // The owning page reports the request error. Keep this event handler settled.
    } finally {
      setSubmitting(false)
    }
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
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={submitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={submitting}>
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
  const { ct } = useCraftT()
  const [submitting, setSubmitting] = useState(false)

  const handleConfirm = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      await onConfirm()
    } catch {
      // The owning page reports the request error. Keep this event handler settled.
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open={Boolean(preview)} onClose={onClose} title={t('monetize.importPreviewTitle')} widthClass="max-w-sm">
      {preview && (
        <div className="space-y-3 text-xs">
          <div className="space-y-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg-rail)] p-3 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--ink-2)]">{ct('monetize.importAssets')}</span>
              <span className="font-mono font-medium tabular-nums text-[var(--ink)]">{preview.imported ?? 0}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--ink-2)]">{ct('monetize.importDeduped')}</span>
              <span className="font-mono font-medium tabular-nums text-[var(--ink)]">{preview.deduplicated ?? 0}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--ink-2)]">{ct('monetize.importProjects')}</span>
              <span className="font-mono font-medium tabular-nums text-[var(--ink)]">{preview.projects_imported ?? 0}</span>
            </div>
            {preview.issues && preview.issues.length > 0 ? (
              <div className="flex items-center justify-between text-[var(--star)]">
                <span>{ct('monetize.importIssues')}</span>
                <span className="font-mono font-medium tabular-nums">{preview.issues.length}</span>
              </div>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={submitting} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" loading={submitting} onClick={() => void handleConfirm()}>
              {t('monetize.confirmImport')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
