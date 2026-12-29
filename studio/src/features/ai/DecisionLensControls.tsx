import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createTask, tasksQueryKeys } from '../../api/endpoints/tasks'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { decisionOverrideKey, useDecisionStore } from '../../state/decisionStore'
import { useUIStore } from '../../state/ui'
import { Fold } from '../vault/place/Fold'
import { splitEntityText, type AttachedEntity } from './agentEntities'
import { saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { DecisionEvalPanel, type ExecutedDecisionPayload } from './DecisionEvalPanel'
import {
  buildDevilsAdvocatePrompt,
  evaluateAssetDecision,
  evaluateWithOverrides,
  setActiveDecisionLens,
  useDecisionModelSync,
} from './decisionModels'

interface AssetDecisionSectionProps {
  asset: AssetDTO
  readOnly?: boolean
  onApplySuggestions: (tags: string[], stage: AssetStage) => Promise<void>
  onApplyDecision?: (payload: ExecutedDecisionPayload) => Promise<void>
}

/** The judgement of one asset, folded into its panel. */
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
        undoLabel: (noteTitle) => (isZh ? `放到画布：${noteTitle}` : `Placed on the canvas: ${noteTitle}`),
      })
      flashFlag(setSavedCanvas)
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
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setCreatingTask(false)
    }
  }

  return (
    <Fold id="decision" title={isZh ? '判断' : 'Decision'} testId="inspector-decision-toggle" hint={(
      <span className="tabular-nums" data-tuned={evaluation.isOverridden || undefined}>{evaluation.totalScore} · {evaluation.verdictLabel}</span>
    )}>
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
    </Fold>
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
