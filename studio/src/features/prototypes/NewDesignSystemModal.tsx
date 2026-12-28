import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { extractDesignSystem, prototypeQueryKeys, type DesignSystemDTO } from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { Button } from '../../components/ui/Button'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

/** From the colours of what is in the library, or from a DESIGN.md somebody has. */
export function NewDesignSystemModal({ onClose, onMade }: { onClose: () => void; onMade: (made: DesignSystemDTO) => void }) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [name, setName] = useState('')
  const [from, setFrom] = useState('')
  const [md, setMd] = useState('')
  const make = useMutation({
    mutationFn: () => extractDesignSystem({ name: name.trim() || undefined, query: from.trim() || undefined, design_md: md.trim() || undefined, locale }),
    onSuccess: (made) => { void qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems }); pushToast({ tone: 'success', title: made.name }); onMade(made) },
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有做出来，请再试一次。' : 'That did not work. Try again.') }),
  })
  const submit = (e: FormEvent) => { e.preventDefault(); if (!make.isPending) make.mutate() }
  return (
    <Modal open onClose={onClose} title={t('ds.extractModalTitle')} widthClass="max-w-md">
      <form onSubmit={submit} className="grid gap-4">
        <Field label={t('proto.fieldTitle')}><Input autoFocus data-testid="ds-extract-name-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={zh ? '比如：秋季品牌' : 'Such as: autumn brand'} /></Field>
        <Field label={t('ds.extractQuery')} hint={zh ? '和素材库的搜索写法一样，比如 tag:海报。' : 'Written like a search in the library, such as tag:poster.'}><Input mono data-testid="ds-extract-query-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label={t('ds.importBtn')}><Textarea mono rows={6} data-testid="ds-import-md-input" value={md} onChange={(e) => setMd(e.target.value)} placeholder={t('ds.importMdPlaceholder')} /></Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{zh ? '取消' : 'Cancel'}</Button>
          <Button type="submit" variant="primary" data-testid="ds-extract-submit-btn" loading={make.isPending}>{t('ds.extractSubmit')}</Button>
        </div>
      </form>
    </Modal>
  )
}
