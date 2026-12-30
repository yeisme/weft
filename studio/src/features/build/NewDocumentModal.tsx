import {TemplatePicker} from '../playbook/TemplatePicker'
import type {WorkspaceTemplate} from '../../api/endpoints/templates'
import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { Field, Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'

/** A document begins with a name, and with a sentence about it for whoever has one. */
export function NewDocumentModal({ onCreate, onClose }: { onCreate: (title: string, summary: string,markdown?: string) => Promise<void>; onClose: () => void }) {
  const { locale, t } = useI18n()
  const [template,setTemplate]=useState<WorkspaceTemplate>()
  const zh = locale === 'zh-CN'
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    // A failure is told by the page; the words stay here so nothing has to be typed twice.
    try { if(template)await onCreate(title.trim(),summary.trim(),template.payload.markdown_doc?.replaceAll('{{title}}',()=>title.trim()))
 else await onCreate(title.trim(), summary.trim()) } catch { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={t('build.newProject')} widthClass="max-w-md">
      <form data-testid="build-new-form" onSubmit={(e) => void submit(e)} className="grid gap-4">
        <TemplatePicker kind="document" value={template} onPick={setTemplate}/>
        <Field label={zh ? '名称' : 'Name'}><Input autoFocus required data-testid="build-new-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('build.projectTitlePlaceholder')} /></Field>
        <Field label={zh ? '一句话说明' : 'In one sentence'}><Input data-testid="build-new-summary" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={t('build.projectSummaryPlaceholder')} /></Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!title.trim()}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  )
}
