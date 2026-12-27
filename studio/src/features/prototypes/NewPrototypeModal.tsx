import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createPrototype, type DesignSystemDTO, type PrototypeDTO } from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { untitledPrototype } from './prototypeCardCopy'
import { PROTOTYPE_KINDS } from './prototypeKinds'

export function NewPrototypeModal({ systems, onClose, onMade }: { systems: readonly DesignSystemDTO[]; onClose: () => void; onMade: (made: PrototypeDTO) => void }) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const [title, setTitle] = useState('')
  const [brief, setBrief] = useState('')
  const [kind, setKind] = useState('prototype')
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop')
  const [system, setSystem] = useState('')
  const make = useMutation({
    mutationFn: () => createPrototype({
      title: title.trim() || untitledPrototype(locale), summary: brief.trim() || undefined, prompt: brief.trim() || undefined,
      artifact_kind: kind, device_type: device, design_system_id: system || systems[0]?.id || undefined, locale,
    }),
    onSuccess: (made) => { void qc.invalidateQueries({ queryKey: ['prototypes'] }); onMade(made) },
    onError: (err) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有做出来，请再试一次。' : 'That did not work. Try again.') }),
  })
  const submit = (e: FormEvent) => { e.preventDefault(); if (!make.isPending) make.mutate() }
  return (
    <Modal open onClose={onClose} title={t('proto.createModalTitle')} widthClass="max-w-md">
      <form onSubmit={submit} className="grid gap-4">
        <Field label={t('proto.fieldBrief')}>
          <Textarea rows={4} autoFocus data-testid="proto-create-brief" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder={zh ? '给谁用，要做成什么，最要紧的是哪一步。' : 'Who it is for, what they want to get done, which step matters most.'} />
        </Field>
        <Field label={t('proto.fieldTitle')}><Input data-testid="proto-create-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={zh ? '不写也行，之后能改' : 'Optional. You can change it later.'} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('proto.fieldKind')} as="div"><CustomSelect dataTestId="proto-create-kind" ariaLabel={t('proto.fieldKind')} value={kind} onChange={setKind} className="w-full" options={Object.entries(PROTOTYPE_KINDS).map(([value, { label }]) => ({ value, label: t(label) }))} /></Field>
          <Field label={t('proto.fieldDesignSystem')} as="div"><CustomSelect dataTestId="proto-create-ds" ariaLabel={t('proto.fieldDesignSystem')} value={system || systems[0]?.id || ''} onChange={setSystem} className="w-full" options={systems.map((ds) => ({ value: ds.id, label: ds.name }))} /></Field>
        </div>
        <Field label={t('proto.fieldDevice')} as="div">
          <Choice wide label={t('proto.fieldDevice')} value={device} onChange={setDevice} options={[
            { value: 'desktop', label: t('proto.deviceDesktop'), testId: 'proto-create-desktop' }, { value: 'tablet', label: t('proto.deviceTablet'), testId: 'proto-create-tablet' }, { value: 'mobile', label: t('proto.deviceMobile'), testId: 'proto-create-mobile' },
          ]} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{zh ? '取消' : 'Cancel'}</Button>
          <Button type="submit" variant="primary" data-testid="proto-create-submit" loading={make.isPending}>{t('proto.createSubmit')}</Button>
        </div>
      </form>
    </Modal>
  )
}
