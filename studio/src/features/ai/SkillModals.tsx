import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createSkill, runSkill } from '../../api/endpoints/ai'
import type { CreatorSkillDTO, SkillRunDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

/** Runs a skill on what somebody writes for it. */
export function SkillRunModal({ skill, onClose, onRan }: { skill: CreatorSkillDTO; onClose: () => void; onRan: (run: SkillRunDTO) => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const meta = localizeSkillMeta(skill, t)
  const label = zh ? '让它处理什么' : 'What should it work on'

  const run = async (e: FormEvent) => {
    e.preventDefault()
    if (running) return
    setRunning(true)
    try {
      const result = await runSkill(skill.slug, { prompt: prompt.trim() || undefined, locale })
      void qc.invalidateQueries({ queryKey: queryKeys.skillRunsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      pushToast({ tone: 'success', title: meta.name })
      onRan(result)
      onClose()
    } catch {
      setRunning(false)
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <Modal open onClose={onClose} title={meta.name} subtitle={meta.description || undefined} widthClass="max-w-md">
      <form onSubmit={(e) => void run(e)} className="grid gap-4" data-testid="skill-run-form">
        <Field label={label} hint={zh ? '可以不填。' : 'You can leave this empty.'}>
          <Textarea autoFocus rows={3} aria-label={label} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={t('ai.promptPlaceholder')} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={running} data-testid="skill-run-submit">{running ? t('ai.running') : t('ai.runSkill')}</Button>
        </div>
      </form>
    </Modal>
  )
}

export function SkillCreateModal({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [name, setName] = useState('')
  const [instructions, setInstructions] = useState('')
  const [saving, setSaving] = useState(false)
  const how = zh ? '做法' : 'Instructions'

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !instructions.trim() || saving) return
    setSaving(true)
    try {
      await createSkill({ name: name.trim(), system_prompt: instructions.trim(), enabled: true })
      void qc.invalidateQueries({ queryKey: queryKeys.skills })
      onClose()
    } catch {
      setSaving(false)
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <Modal open onClose={onClose} title={t('ai.newSkill')} widthClass="max-w-md">
      <form onSubmit={(e) => void save(e)} className="grid gap-4" data-testid="skill-create-form">
        <Field label={t('ai.providerName')}><Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={how} hint={zh ? '像交代一个人那样，写清楚要它做什么。' : 'Say what it should do, as you would tell a person.'}>
          <Textarea required rows={5} aria-label={how} value={instructions} onChange={(e) => setInstructions(e.target.value)}
            placeholder={zh ? '比如：把选中的素材按颜色分组，给每组起个名字。' : 'Such as: group the chosen items by colour and name each group.'} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={saving} disabled={!name.trim() || !instructions.trim()}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  )
}
