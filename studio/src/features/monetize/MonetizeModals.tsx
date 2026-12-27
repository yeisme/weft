import { useState } from 'react'
import type { ImportPackResponse, LicenseTier } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import '../../components/page/page.css'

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
      <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
        <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('build.projectTitlePlaceholder')} />
        <CustomSelect value={tier} onChange={(v) => setTier(v as LicenseTier)} ariaLabel={t('monetize.licenseTier')} className="w-full"
          options={[
            { value: 'free', label: t('monetize.licenseFree') },
            { value: 'paid', label: t('monetize.licensePaid') },
            { value: 'commercial', label: t('monetize.licenseCommercial') },
            { value: 'private', label: t('monetize.licensePrivate') },
          ]} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={submitting} onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={submitting}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  )
}

interface ImportPreviewProps {
  preview: ImportPackResponse
  /** Says why nothing can be taken in here. */
  blocked?: string
  onCancel: () => void
  onConfirm: () => Promise<void>
  onError?: (error: unknown) => void
}

/** What an import would add, and the button that adds it. */
export function ImportPreview({ preview, blocked, onCancel, onConfirm, onError }: ImportPreviewProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const [submitting, setSubmitting] = useState(false)

  const confirm = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      await onConfirm()
    } catch (error) {
      onError?.(error)
    } finally {
      setSubmitting(false)
    }
  }

  const counts: [string, number][] = [
    [ct('monetize.importAssets'), preview.imported ?? 0],
    [ct('monetize.importDeduped'), preview.deduplicated ?? 0],
    [ct('monetize.importProjects'), preview.projects_imported ?? 0],
  ]
  if (preview.issues?.length) counts.push([ct('monetize.importIssues'), preview.issues.length])
  return (
    <div className="grid gap-3" data-testid="import-preview">
      <div>
        <p className="text-[12px] leading-[18px] text-[var(--ink-3)]">{t('monetize.importPreviewTitle')}</p>
        <dl className="weft-pairs">
          {counts.map(([name, n]) => <div key={name}><dt>{name}</dt><dd className="tabular-nums">{n}</dd></div>)}
        </dl>
      </div>
      {blocked && <p className="text-[12px] leading-[18px] text-[var(--ink-3)]">{blocked}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={submitting} onClick={onCancel}>{t('common.cancel')}</Button>
        <Button variant="primary" loading={submitting} disabled={Boolean(blocked)} onClick={() => void confirm()}>{t('monetize.confirmImport')}</Button>
      </div>
    </div>
  )
}
