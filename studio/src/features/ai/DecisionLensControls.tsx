import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Compass } from 'lucide-react'
import { createTask, tasksQueryKeys } from '../../api/endpoints/tasks'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { decisionOverrideKey, useDecisionStore } from '../../state/decisionStore'
import { useUIStore } from '../../state/ui'
import { mergeEntities, splitEntityText, type AttachedEntity } from './agentEntities'
import { saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { DecisionEvalPanel, type ExecutedDecisionPayload } from './DecisionEvalPanel'
import {
  buildDevilsAdvocatePrompt,
  evaluateAssetDecision,
  evaluateWithOverrides,
  setActiveDecisionLens,
  useDecisionModelSync,
  type ActiveDecisionLens,
} from './decisionModels'

const LENS_OPTIONS: ReadonlyArray<{ id: ActiveDecisionLens; labelZh: string; labelEn: string }> = [
  { id: 'none', labelZh: '默认', labelEn: 'Default' },
  { id: 'jev', labelZh: 'JEV', labelEn: 'JEV' },
  { id: 'google', labelZh: 'Google', labelEn: 'Google' },
  { id: 'ice', labelZh: 'ICE', labelEn: 'ICE' },
]

/** Compact decision lens strip inside AgentSessionBar (Default / JEV / Google / ICE). */
export function DecisionLensStrip({ disabled = false }: { disabled?: boolean }) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const { lens, setLens } = useDecisionModelSync()

  const label = isZh ? '决策视角' : 'Decision lens'
  const current = LENS_OPTIONS.find((option) => option.id === lens)
  return (
    <details
      className="relative shrink-0"
      data-testid="agent-decision-lens-bar"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !e.currentTarget.open) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.open = false
        e.currentTarget.querySelector('summary')?.focus()
      }}
    >
      <summary
        title={label}
        aria-label={label}
        className="inline-flex h-7 min-w-7 cursor-pointer list-none items-center justify-center gap-1 rounded-lg text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
      >
        <Compass size={14} className={lens === 'none' ? '' : 'text-[var(--signal)]'} />
        {lens !== 'none' && (isZh ? current?.labelZh : current?.labelEn)}
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-48 rounded-xl border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)]">
        <p className="px-2 pb-1 pt-1 text-[11px] text-[var(--ink-3)]">{label}</p>
        {LENS_OPTIONS.map((opt) => {
          const active = lens === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`agent-lens-${opt.id}`}
              onClick={(e) => {
                setLens(opt.id)
                const panel = e.currentTarget.closest('details')
                if (panel) {
                  panel.open = false
                  panel.querySelector('summary')?.focus()
                }
              }}
              className={`block w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-xs font-medium disabled:opacity-45 ${
                active
                  ? 'bg-[var(--bg-well)] text-[var(--ink)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {isZh ? opt.labelZh : opt.labelEn}
            </button>
          )
        })}
      </div>
    </details>
  )
}

interface AssetDecisionSectionProps {
  asset: AssetDTO
  readOnly?: boolean
  onApplySuggestions: (tags: string[], stage: AssetStage) => Promise<void>
  onApplyDecision?: (payload: ExecutedDecisionPayload) => Promise<void>
}

/** Interactive tactile Decision Instrument inside AssetInspector. */
export function AssetDecisionSection({
  asset,
  readOnly = false,
  onApplySuggestions,
  onApplyDecision,
}: AssetDecisionSectionProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const { evalModel, setEvalModel } = useDecisionModelSync()

  const override = useDecisionStore((s) => s.overrides[decisionOverrideKey(asset.id, evalModel)])
  const setCriterionScore = useDecisionStore((s) => s.setCriterionScore)
  const setWeightPreset = useDecisionStore((s) => s.setWeightPreset)
  const setRationale = useDecisionStore((s) => s.setRationale)
  const resetOverride = useDecisionStore((s) => s.resetOverride)

  const [expanded, setExpanded] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applied, setApplied] = useState(false)
  const [savingCanvas, setSavingCanvas] = useState(false)
  const [savedCanvas, setSavedCanvas] = useState(false)
  const [creatingTask, setCreatingTask] = useState(false)
  const [createdTask, setCreatedTask] = useState(false)
  const timersRef = useRef<number[]>([])

  useEffect(
    () => () => {
      for (const id of timersRef.current) window.clearTimeout(id)
      timersRef.current = []
    },
    [],
  )

  const flashFlag = (setter: (val: boolean) => void) => {
    setter(true)
    const tid = window.setTimeout(() => setter(false), 1800)
    timersRef.current.push(tid)
  }

  const baseEvaluation = useMemo(
    () => evaluateAssetDecision(asset, evalModel, locale),
    [asset, evalModel, locale],
  )
  const evaluation = useMemo(
    () => evaluateWithOverrides(baseEvaluation, override, locale),
    [baseEvaluation, override, locale],
  )

  const handleDevilsAdvocate = () => {
    setActiveDecisionLens(evalModel)
    const prompt = buildDevilsAdvocatePrompt(asset, evaluation, override?.rationale ?? '', locale)
    const ui = useUIStore.getState()
    ui.setSelectedAssetId(asset.id)
    ui.setAgentContextPrompt(prompt)
    ui.revealAiDrawer('thread')
  }

  const handleSaveToCanvas = async () => {
    if (readOnly || savingCanvas) return
    setSavingCanvas(true)
    try {
      const title = asset.title || asset.id
      const md = `# ${title}\n\n${evaluation.summaryMarkdown}`
      await saveMarkdownNoteToCanvas({
        qc,
        markdown: md,
        fallbackTitle: title,
        undoLabel: (noteTitle) => (isZh ? `画布决策卡：${noteTitle}` : `Canvas decision: ${noteTitle}`),
      })
      flashFlag(setSavedCanvas)
      pushToast({ tone: 'success', title: isZh ? '决策卡已存入空间画布' : 'Decision card saved to canvas' })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setSavingCanvas(false)
    }
  }

  const handleCreateTask = async () => {
    if (readOnly || creatingTask) return
    setCreatingTask(true)
    try {
      const titlePrefix = isZh ? '推进' : 'Act on'
      await createTask({
        title: `${titlePrefix} · ${asset.title || asset.id}`,
        description_md: evaluation.summaryMarkdown,
        status: 'todo',
        priority: evaluation.verdict === 'go' ? 'p0' : evaluation.verdict === 'incubate' ? 'p1' : 'p2',
        asset_ids: [asset.id],
        tags: evaluation.suggestedTags,
      })
      void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
      flashFlag(setCreatedTask)
      pushToast({ tone: 'success', title: isZh ? '已创建关联创作任务' : 'Task created from decision' })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setCreatingTask(false)
    }
  }

  return (
    <section data-testid="inspector-decision-section" className="border-b border-[var(--line)] py-3">
      <button
        type="button"
        data-testid="inspector-decision-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
      >
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          <Compass className="h-3 w-3 text-[var(--signal)]" />
          <span>{isZh ? '决策评估' : 'Decision Model'}</span>
          {evaluation.isOverridden && (
            <span
              data-testid="inspector-decision-tuned-dot"
              className="h-1.5 w-1.5 rounded-full bg-[var(--signal)]"
              aria-label={isZh ? '已手调' : 'Customized'}
            />
          )}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[11px]">
          <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">
            {evaluation.totalScore}
          </span>
          <span className="rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)]">
            {evaluation.modelId.toUpperCase()} · {evaluation.verdictLabel}
          </span>
        </span>
      </button>

      {expanded && (
        <div className="mt-2.5">
          <DecisionEvalPanel
            evaluation={evaluation}
            modelId={evalModel}
            onSelectModel={setEvalModel}
            preset={override?.preset ?? 'balanced'}
            onSelectPreset={(nextPreset) => setWeightPreset(asset.id, evalModel, nextPreset)}
            onChangeScore={(criterionKey, score) =>
              setCriterionScore(asset.id, evalModel, criterionKey, score)
            }
            rationale={override?.rationale ?? ''}
            onChangeRationale={(text) => setRationale(asset.id, evalModel, text)}
            onResetBaseline={() => resetOverride(asset.id, evalModel)}
            compact
            testIdPrefix="inspector-decision"
            applying={applying}
            applied={applied}
            disabled={readOnly}
            onExecuteDecision={async (payload) => {
              setApplying(true)
              try {
                if (onApplyDecision) {
                  await onApplyDecision(payload)
                } else {
                  await onApplySuggestions(payload.tags, payload.stage)
                }
                flashFlag(setApplied)
              } finally {
                setApplying(false)
              }
            }}
            onSendToAgent={handleDevilsAdvocate}
            onSaveToCanvas={() => void handleSaveToCanvas()}
            savingCanvas={savingCanvas}
            savedCanvas={savedCanvas}
            onCreateTask={() => void handleCreateTask()}
            creatingTask={creatingTask}
            createdTask={createdTask}
          />
        </div>
      )}
    </section>
  )
}

/** Consumes `useUIStore.agentContextPrompt` into a mounted Agent composer without cascading effect renders. */
export function useConsumeAgentContextPrompt(
  composerRef: RefObject<HTMLTextAreaElement | null>,
  onApply: (readable: string, refs: AttachedEntity[]) => void,
) {
  const apply = useCallback(
    (rawPrompt: string) => {
      const parts = splitEntityText(rawPrompt)
      const refs = parts.filter((p): p is AttachedEntity => typeof p !== 'string')
      const readable = parts.map((p) => (typeof p === 'string' ? p : `@${p.title}`)).join('')
      onApply(readable, refs)
      useUIStore.getState().setAgentContextPrompt(null)
      composerRef.current?.focus()
    },
    [composerRef, onApply],
  )

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const pending = useUIStore.getState().agentContextPrompt
      if (pending) apply(pending)
    })
    const unsub = useUIStore.subscribe((s, prev) => {
      if (s.agentContextPrompt && s.agentContextPrompt !== prev.agentContextPrompt) {
        apply(s.agentContextPrompt)
      }
    })
    return () => {
      cancelAnimationFrame(raf)
      unsub()
    }
  }, [apply])
}

export { mergeEntities }
