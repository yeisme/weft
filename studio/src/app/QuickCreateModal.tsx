import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { formatActionError } from '../api/errorMessage'
import { NEW_THINGS, useMakeNew, type NewThingId } from '../components/page/newThings'
import { Choice } from '../components/page/PageBar'
import { Button } from '../components/ui/Button'
import { Field, Input, Textarea } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Switch } from '../components/ui/Switch'
import { DEFAULT_SWATCH_HEX } from '../design/swatches'
import { TagPalettePicker } from '../features/tags/TagPalettePicker'
import { useI18n } from '../i18n'
import { useUIStore, type QuickCreateActionId } from '../state/ui'
import { QuickCreateMenu } from './QuickCreateMenu'
import { executeQuickCreate, type QuickCreatePayload, type ResearchSchedule } from './quickCreateSubmit'

type Step = Exclude<QuickCreateActionId, 'menu'>

const EMPTY: Omit<QuickCreatePayload, 'step'> = {
  urlInput: '', titleInput: '', notesInput: '', enableWatch: false, watchSchedule: 'daily', watchPrompt: '', taskPriority: 'p2', topicColor: DEFAULT_SWATCH_HEX,
}

/** The few things one has to say about it. The rest can be said where it lives. */
function QuickForm({ step, onBack, onClose }: { step: Step; onBack?: () => void; onClose: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const navigate = useNavigate()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const set = (change: Partial<typeof EMPTY>) => setForm((now) => ({ ...now, ...change }))
  const ready = Boolean((step === 'url' ? form.urlInput : form.titleInput).trim())

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (readOnly || busy || !ready) return
    setBusy(true)
    try {
      const made = await executeQuickCreate({ step, ...form }, qc, t)
      if (!made) return setBusy(false)
      if (made.say) pushToast(made.say)
      onClose()
      if (made.navigateTo) navigate(made.navigateTo)
    } catch (err) {
      // The words stay for another try.
      setBusy(false)
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const often = (
    <Field as="div" label={zh ? '多久看一次' : 'How often'}>
      <Choice<ResearchSchedule> label={zh ? '多久看一次' : 'How often'} value={form.watchSchedule} onChange={(watchSchedule) => set({ watchSchedule })}
        options={[
          { value: 'manual', label: t('quickCreate.scheduleManual') }, { value: '6h', label: t('quickCreate.schedule6h') },
          { value: 'daily', label: t('quickCreate.scheduleDaily') }, { value: 'weekly', label: t('quickCreate.scheduleWeekly') },
        ]} />
    </Field>
  )
  const name = (testId: string, placeholder: string) => (
    <Field label={zh ? '名称' : 'Name'}><Input required autoFocus data-testid={testId} value={form.titleInput} onChange={(e) => set({ titleInput: e.target.value })} placeholder={placeholder} /></Field>
  )
  const notes = (label: string) => (
    <Field label={label}><Textarea rows={2} value={form.notesInput} onChange={(e) => set({ notesInput: e.target.value })} className="resize-none" /></Field>
  )

  return (
    <form onSubmit={(e) => void submit(e)} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {step === 'url' && (
        <>
          <Field label={zh ? '网址' : 'Address'}><Input required autoFocus type="url" data-testid="quick-create-url-input" value={form.urlInput} onChange={(e) => set({ urlInput: e.target.value })} placeholder={t('quickCreate.urlPlaceholder')} /></Field>
          <Field label={zh ? '名称（不填就用网页的标题）' : 'Name (the page’s own title if left empty)'}><Input value={form.titleInput} onChange={(e) => set({ titleInput: e.target.value })} /></Field>
          <Switch layout="row" dataTestId="quick-create-url-watch-toggle" checked={form.enableWatch} onCheckedChange={(enableWatch) => set({ enableWatch })} label={zh ? '定期回去看有没有更新' : 'Look at it again from time to time'} />
          {form.enableWatch && often}
          {form.enableWatch && <Field label={zh ? '留意什么（可不填）' : 'What to look out for (optional)'}><Input value={form.watchPrompt} onChange={(e) => set({ watchPrompt: e.target.value })} placeholder={t('quickCreate.researchPromptPlaceholder')} /></Field>}
        </>
      )}
      {step === 'task' && (
        <>
          <Field label={zh ? '要做什么' : 'What is to be done'}><Input required autoFocus data-testid="quick-create-task-title" value={form.titleInput} onChange={(e) => set({ titleInput: e.target.value })} placeholder={t('quickCreate.taskTitlePlaceholder')} /></Field>
          <Field as="div" label={zh ? '多急' : 'How urgent'}>
            <Choice label={zh ? '多急' : 'How urgent'} value={form.taskPriority} onChange={(taskPriority) => set({ taskPriority })}
              options={[{ value: 'p0', label: t('tasks.priorityP0') }, { value: 'p1', label: t('tasks.priorityP1') }, { value: 'p2', label: t('tasks.priorityP2') }, { value: 'p3', label: t('tasks.priorityP3') }]} />
          </Field>
          {notes(zh ? '补充（可不填）' : 'Notes (optional)')}
        </>
      )}
      {step === 'topic' && (
        <>
          {name('quick-create-topic-name', t('quickCreate.topicNamePlaceholder'))}
          <Field as="div" label={zh ? '颜色' : 'Colour'}><TagPalettePicker value={form.topicColor} none={false} onChange={(topicColor) => set({ topicColor })} testIdPrefix="quick-create-color" /></Field>
          <Field label={zh ? '跟着哪个网页（可不填）' : 'A web page to follow (optional)'}><Input type="url" data-testid="quick-create-topic-watch-url" value={form.urlInput} onChange={(e) => set({ urlInput: e.target.value })} placeholder={t('quickCreate.urlPlaceholder')} /></Field>
          {form.urlInput.trim() && often}
        </>
      )}
      {step === 'project' && (
        <>
          {name('quick-create-project-name', t('quickCreate.projectNamePlaceholder'))}
          {notes(zh ? '一句话说明（可不填）' : 'In one sentence (optional)')}
        </>
      )}
      <div className="flex items-center gap-2 pt-1">
        {onBack && <Button variant="ghost" className="-ml-2 mr-auto" onClick={onBack}><ArrowLeft className="h-3.5 w-3.5" />{t('quickCreate.back')}</Button>}
        <Button className={onBack ? '' : 'ml-auto'} onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" data-testid="quick-create-submit" loading={busy} disabled={readOnly || !ready}>{t(step === 'url' ? 'common.save' : 'common.create')}</Button>
      </div>
    </form>
  )
}

/** ⌥N: what to make, and then the few words it needs. Keys that name the thing go straight to its form. */
export function QuickCreateModal() {
  const { t, locale } = useI18n()
  const open = useUIStore((s) => s.quickCreateOpen)
  const asked = useUIStore((s) => s.quickCreateAction)
  const close = useUIStore((s) => s.closeQuickCreate)
  const make = useMakeNew()
  const [picked, setPicked] = useState<Step | null>(null)
  const step = asked === 'menu' ? picked : asked
  const thing = NEW_THINGS.find(({ id }) => id === step)
  const done = () => { setPicked(null); close() }
  const choose = (id: NewThingId) => {
    if (id === 'local' || id === 'smart_folder') { done(); make(id) } else setPicked(id)
  }
  return (
    <Modal open={open} onClose={done} title={thing ? (locale === 'zh-CN' ? thing.name.zh : thing.name.en) : t('quickCreate.title')} widthClass="max-w-md">
      <div data-testid="quick-create-modal">
        {step ? <QuickForm key={step} step={step} onBack={asked === 'menu' ? () => setPicked(null) : undefined} onClose={done} /> : <QuickCreateMenu onChoose={choose} />}
      </div>
    </Modal>
  )
}
