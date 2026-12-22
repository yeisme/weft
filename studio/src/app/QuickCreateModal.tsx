import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check } from 'lucide-react'
import { formatActionError } from '../api/errorMessage'
import { Button } from '../components/ui/Button'
import { Input, Textarea } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { Switch } from '../components/ui/Switch'
import { DEFAULT_SWATCH_HEX, PAPER_SWATCHES } from '../design/swatches'
import { useI18n } from '../i18n'
import { useUIStore, type QuickCreateActionId } from '../state/ui'
import { QuickCreateMenu } from './QuickCreateMenu'
import { executeQuickCreate, type ResearchSchedule } from './quickCreateSubmit'

export function QuickCreateModal() {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()

  const open = useUIStore((s) => s.quickCreateOpen)
  const initialAction = useUIStore((s) => s.quickCreateAction)
  const closeQuickCreate = useUIStore((s) => s.closeQuickCreate)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [step, setStep] = useState<QuickCreateActionId>(initialAction)
  const [lastInitial, setLastInitial] = useState<QuickCreateActionId>(initialAction)
  if (initialAction !== lastInitial) {
    setLastInitial(initialAction)
    setStep(initialAction)
  }

  const [submitting, setSubmitting] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [titleInput, setTitleInput] = useState('')
  const [notesInput, setNotesInput] = useState('')
  const [enableWatch, setEnableWatch] = useState(false)
  const [watchSchedule, setWatchSchedule] = useState<ResearchSchedule>('daily')
  const [watchPrompt, setWatchPrompt] = useState('')
  const [taskPriority, setTaskPriority] = useState<'p0' | 'p1' | 'p2' | 'p3'>('p1')
  const [topicColor, setTopicColor] = useState<string>(DEFAULT_SWATCH_HEX)
  const [smartQuery, setSmartQuery] = useState('stage:curated rating:>=4')

  const resetAndClose = () => {
    setSubmitting(false)
    setUrlInput('')
    setTitleInput('')
    setNotesInput('')
    setEnableWatch(false)
    setWatchPrompt('')
    closeQuickCreate()
  }

  const scheduleOptions = [
    { value: 'manual' as ResearchSchedule, label: t('quickCreate.scheduleManual') },
    { value: '6h' as ResearchSchedule, label: t('quickCreate.schedule6h') },
    { value: 'daily' as ResearchSchedule, label: t('quickCreate.scheduleDaily') },
    { value: 'weekly' as ResearchSchedule, label: t('quickCreate.scheduleWeekly') },
  ] as const

  const handleChooseAction = (id: Exclude<QuickCreateActionId, 'menu'>) => {
    if (id === 'local') {
      resetAndClose()
      openCaptureModal('local')
      return
    }
    setStep(id)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (daemonReadonly || submitting || step === 'menu' || step === 'local') return
    setSubmitting(true)
    try {
      const result = await executeQuickCreate(
        {
          step,
          urlInput,
          titleInput,
          notesInput,
          enableWatch,
          watchSchedule,
          watchPrompt,
          taskPriority,
          topicColor,
          smartQuery,
        },
        qc,
        t,
      )
      if (!result) return
      pushToast({ tone: 'success', title: result.toast })
      resetAndClose()
      if (result.navigateTo) navigate(result.navigateTo)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={resetAndClose}
      title={t('quickCreate.title')}
      subtitle={t('quickCreate.subtitle')}
      widthClass="max-w-xl"
    >
      <div data-testid="quick-create-modal" className="text-xs">
        {step === 'menu' ? (
          <QuickCreateMenu onChoose={handleChooseAction} />
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <button
              type="button"
              onClick={() => setStep('menu')}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>{t('quickCreate.back')}</span>
            </button>

            {step === 'url' && (
              <>
                <Input
                  size="lg"
                  required
                  type="url"
                  data-testid="quick-create-url-input"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={t('quickCreate.urlPlaceholder')}
                />
                <Input
                  size="lg"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.titleOptional')}
                />
                <Switch
                  layout="row"
                  dataTestId="quick-create-url-watch-toggle"
                  checked={enableWatch}
                  onCheckedChange={setEnableWatch}
                  label={t('quickCreate.enableResearch')}
                />
                {enableWatch && (
                  <div className="space-y-2.5 rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-canvas)] p-3">
                    <SegmentedPill
                      size="xs"
                      value={watchSchedule}
                      onChange={setWatchSchedule}
                      options={scheduleOptions}
                      ariaLabel={t('quickCreate.researchSchedule')}
                    />
                    <Input
                      size="md"
                      value={watchPrompt}
                      onChange={(e) => setWatchPrompt(e.target.value)}
                      placeholder={t('quickCreate.researchPromptPlaceholder')}
                    />
                  </div>
                )}
              </>
            )}

            {step === 'task' && (
              <>
                <Input
                  size="lg"
                  required
                  data-testid="quick-create-task-title"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.taskTitlePlaceholder')}
                />
                <SegmentedPill
                  size="xs"
                  value={taskPriority}
                  onChange={setTaskPriority}
                  ariaLabel={t('tasks.fieldPriority')}
                  options={[
                    { value: 'p0', label: 'P0' },
                    { value: 'p1', label: 'P1' },
                    { value: 'p2', label: 'P2' },
                    { value: 'p3', label: 'P3' },
                  ]}
                />
                <Textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder={t('quickCreate.notesOptional')}
                  className="resize-none"
                />
              </>
            )}

            {step === 'topic' && (
              <>
                <Input
                  size="lg"
                  required
                  data-testid="quick-create-topic-name"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.topicNamePlaceholder')}
                />
                <div className="flex flex-wrap items-center gap-2 py-0.5">
                  {PAPER_SWATCHES.map((swatch) => {
                    const selected = topicColor === swatch.hex
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        onClick={() => setTopicColor(swatch.hex)}
                        aria-label={locale === 'zh-CN' ? swatch.zh : swatch.en}
                        aria-pressed={selected}
                        className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border transition-transform hover:scale-105 motion-reduce:transition-none ${
                          selected
                            ? 'border-transparent ring-2 ring-[var(--focus-ring)] ring-offset-2 ring-offset-[var(--bg-surface)]'
                            : 'border-black/15'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      >
                        {selected && <Check className="h-3 w-3 text-white" strokeWidth={2.5} />}
                      </button>
                    )
                  })}
                </div>
                <Input
                  size="lg"
                  type="url"
                  data-testid="quick-create-topic-watch-url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={t('quickCreate.researchUrlOptional')}
                />
                {urlInput.trim() && (
                  <SegmentedPill
                    size="xs"
                    value={watchSchedule}
                    onChange={setWatchSchedule}
                    options={scheduleOptions}
                    ariaLabel={t('quickCreate.researchSchedule')}
                  />
                )}
              </>
            )}

            {step === 'project' && (
              <>
                <Input
                  size="lg"
                  required
                  data-testid="quick-create-project-name"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.projectNamePlaceholder')}
                />
                <Textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder={t('quickCreate.notesOptional')}
                  className="resize-none"
                />
              </>
            )}

            {step === 'smart_folder' && (
              <>
                <Input
                  size="lg"
                  required
                  data-testid="quick-create-smart-name"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.smartNamePlaceholder')}
                />
                <Input
                  size="lg"
                  mono
                  required
                  data-testid="quick-create-smart-query"
                  value={smartQuery}
                  onChange={(e) => setSmartQuery(e.target.value)}
                  placeholder={t('quickCreate.smartQueryPlaceholder')}
                />
              </>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={resetAndClose}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                data-testid="quick-create-submit"
                disabled={daemonReadonly || submitting}
              >
                {submitting ? t('common.saving') : t('common.create')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
