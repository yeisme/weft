import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { createTasteRule, updateTasteRule, type TasteRuleDTO } from '../../api/endpoints/playbook'
import { Choice } from '../../components/page/PageBar'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { TASTE_KINDS } from './tasteKinds'

export type CreateTasteKind = 'prefer' | 'avoid' | 'craft'

/** A rule of taste, new or as it is. */
export function RuleModal({ rule, onClose, onSaved }: { rule?: TasteRuleDTO; onClose: () => void; onSaved: () => void }) {
  const t = useDeskCopy()
  const zh = useI18nStore((s) => s.locale === 'zh-CN')
  const [kind, setKind] = useState((rule?.kind ?? 'prefer') as CreateTasteKind)
  const [title, setTitle] = useState(rule?.title ?? '')
  const [text, setText] = useState(rule?.rule_text ?? '')
  const [why, setWhy] = useState(rule?.rationale ?? '')
  const [scope, setScope] = useState(!rule || rule.scope === 'global' ? '' : rule.scope)
  const save = useMutation({
    mutationFn: () => {
      const body = { kind, title: title.trim(), rule_text: text.trim(), rationale: why.trim(), scope: scope.trim() || 'global' }
      return rule ? updateTasteRule(rule.id, body) : createTasteRule({ ...body, private_only: true })
    },
    onSuccess: onSaved,
  })
  const ready = Boolean(title.trim() && text.trim())
  const submit = (e: FormEvent) => { e.preventDefault(); if (ready && !save.isPending) save.mutate() }
  return (
    <Modal open onClose={onClose} title={t(rule ? 'editRule' : 'newRule')} widthClass="max-w-md">
      <form className="grid gap-4" onSubmit={submit} data-testid="pb-rule-form">
        <Choice wide label={t('ruleKind')} value={kind} onChange={setKind} options={TASTE_KINDS.map(({ id, ...name }) => ({ value: id, label: zh ? name.zh : name.en, testId: `pb-rule-${id}` }))} />
        <Field label={t('title')}><Input autoFocus data-testid="pb-taste-title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={zh ? '比如：数字用等宽字' : 'Such as: figures of equal width'} /></Field>
        <Field label={t('ruleText')}><Textarea rows={3} data-testid="pb-taste-text-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={zh ? '说清楚要什么，或者不要什么。' : 'Say plainly what you want, or what you do not.'} /></Field>
        <Field label={t('ruleWhy')}><Input value={why} onChange={(e) => setWhy(e.target.value)} placeholder={t('optional')} /></Field>
        <Field label={t('ruleScope')} hint={t('ruleScopeHelp')}><Input value={scope} onChange={(e) => setScope(e.target.value)} placeholder={t('everywhere')} /></Field>
        {save.isError && <Say tone="bad" role="alert">{t('writeError')}</Say>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" data-testid="pb-taste-save-btn" disabled={!ready} loading={save.isPending}>{t('save')}</Button>
        </div>
      </form>
    </Modal>
  )
}
