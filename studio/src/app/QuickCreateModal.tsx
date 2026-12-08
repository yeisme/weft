import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  CheckSquare,
  FolderSearch,
  Globe,
  Hammer,
  LayoutGrid,
  Upload,
} from 'lucide-react'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { useI18n } from '../i18n'
import { useUIStore, type QuickCreateActionId } from '../state/ui'
import { executeQuickCreate, type ResearchSchedule } from './quickCreateSubmit'

const TOPIC_COLORS = ['#2563eb', '#059669', '#c27803', '#dc2626', '#475569'] as const

const FIELD_CLS =
  'h-9 w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none'

export function QuickCreateModal() {
  const { t } = useI18n()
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
  const [topicColor, setTopicColor] = useState<string>(TOPIC_COLORS[0])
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

  const actionCards: Array<{
    id: Exclude<QuickCreateActionId, 'menu'>
    title: string
    desc: string
    shortcut?: string
    icon: typeof Upload
  }> = [
    { id: 'local', title: t('quickCreate.actionLocal'), desc: t('quickCreate.actionLocalDesc'), shortcut: '⌘N', icon: Upload },
    { id: 'url', title: t('quickCreate.actionUrl'), desc: t('quickCreate.actionUrlDesc'), shortcut: '⌥⇧U', icon: Globe },
    { id: 'task', title: t('quickCreate.actionTask'), desc: t('quickCreate.actionTaskDesc'), shortcut: '⌥⇧T', icon: CheckSquare },
    { id: 'topic', title: t('quickCreate.actionTopic'), desc: t('quickCreate.actionTopicDesc'), shortcut: '⌥⇧P', icon: LayoutGrid },
    { id: 'project', title: t('quickCreate.actionProject'), desc: t('quickCreate.actionProjectDesc'), shortcut: '⌥⇧B', icon: Hammer },
    { id: 'smart_folder', title: t('quickCreate.actionSmartFolder'), desc: t('quickCreate.actionSmartFolderDesc'), icon: FolderSearch },
  ]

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
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {actionCards.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`quick-create-action-${item.id}`}
                    onClick={() => handleChooseAction(item.id)}
                    className="flex items-start gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3 text-left transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink)]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-semibold text-[var(--ink)]">
                          {item.title}
                        </span>
                        {item.shortcut && (
                          <kbd className="rounded-[5px] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-3)]">
                            {item.shortcut}
                          </kbd>
                        )}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-[var(--ink-2)]">
                        {item.desc}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="text-right font-mono text-[10px] text-[var(--ink-3)]">
              {t('quickCreate.shortcutHint')}
            </div>
          </div>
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
                <div className="flex items-center gap-1.5">
                  {TOPIC_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setTopicColor(hex)}
                      aria-label={hex}
                      className={`h-5 w-5 rounded-full border cursor-pointer ${
                        topicColor === hex ? 'ring-2 ring-[var(--focus-ring)]' : 'border-black/15'
                      }`}
                      style={{ backgroundColor: hex }}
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
