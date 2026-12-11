import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { DEFAULT_SWATCH_HEX, PAPER_SWATCHES } from '../design/swatches'
import { useI18n } from '../i18n'
import { useUIStore, type QuickCreateActionId } from '../state/ui'
import { QuickCreateMenu } from './QuickCreateMenu'
import { executeQuickCreate, type ResearchSchedule } from './quickCreateSubmit'

const FIELD_CLS =
  'h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none'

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
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
                <input
                  required
                  type="url"
                  data-testid="quick-create-url-input"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={t('quickCreate.urlPlaceholder')}
                  className={FIELD_CLS}
                />
                <input
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.titleOptional')}
                  className={FIELD_CLS}
                />
                <label className="flex items-center gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="quick-create-url-watch-toggle"
                    checked={enableWatch}
                    onChange={(e) => setEnableWatch(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span className="font-medium text-[var(--ink)]">
                    {t('quickCreate.enableResearch')}
                  </span>
                </label>
                {enableWatch && (
                  <div className="space-y-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5">
                    <SegmentedPill
                      size="xs"
                      value={watchSchedule}
                      onChange={setWatchSchedule}
                      options={scheduleOptions}
                      ariaLabel={t('quickCreate.researchSchedule')}
                    />
                    <input
                      value={watchPrompt}
                      onChange={(e) => setWatchPrompt(e.target.value)}
                      placeholder={t('quickCreate.researchPromptPlaceholder')}
                      className={FIELD_CLS}
                    />
                  </div>
                )}
              </>
            )}

            {step === 'task' && (
              <>
                <input
                  required
                  data-testid="quick-create-task-title"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.taskTitlePlaceholder')}
                  className={FIELD_CLS}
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
                <textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder={t('quickCreate.notesOptional')}
                  className="w-full resize-none rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
                />
              </>
            )}

            {step === 'topic' && (
              <>
                <input
                  required
                  data-testid="quick-create-topic-name"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.topicNamePlaceholder')}
                  className={FIELD_CLS}
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {PAPER_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => setTopicColor(swatch.hex)}
                      aria-label={locale === 'zh-CN' ? swatch.zh : swatch.en}
                      className={`h-5 w-5 rounded-full border cursor-pointer ${
                        topicColor === swatch.hex ? 'ring-2 ring-[var(--focus-ring)]' : 'border-black/15'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  ))}
                </div>
                <input
                  type="url"
                  data-testid="quick-create-topic-watch-url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={t('quickCreate.researchUrlOptional')}
                  className={FIELD_CLS}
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
                <input
                  required
                  data-testid="quick-create-project-name"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.projectNamePlaceholder')}
                  className={FIELD_CLS}
                />
                <textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder={t('quickCreate.notesOptional')}
                  className="w-full resize-none rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
                />
              </>
            )}

            {step === 'smart_folder' && (
              <>
                <input
                  required
                  data-testid="quick-create-smart-name"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={t('quickCreate.smartNamePlaceholder')}
                  className={FIELD_CLS}
                />
                <input
                  required
                  data-testid="quick-create-smart-query"
                  value={smartQuery}
                  onChange={(e) => setSmartQuery(e.target.value)}
                  placeholder={t('quickCreate.smartQueryPlaceholder')}
                  className={`${FIELD_CLS} font-mono`}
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
