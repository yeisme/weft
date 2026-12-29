import { useMemo, useState, type CSSProperties } from 'react'
import { Check, CheckSquare, LayoutGrid, MessageSquareWarning, Radar, SlidersHorizontal } from 'lucide-react'
import type { AssetStage } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Checkbox } from '../../components/ui/Checkbox'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import {
  computeQuadrantCoords, DECISION_MODEL_IDS, DECISION_WEIGHT_PRESET_IDS,
  deriveRatingFromScore, getWeightPresetLabel, modelLooksAt, modelTitle,
  type DecisionEvaluation, type DecisionModelId, type DecisionWeightPreset,
} from './decisionModels'
import { DecisionRadarChart } from './DecisionRadarChart'
import './decision.css'

export interface ExecutedDecisionPayload {
  tags: string[]
  stage: AssetStage
  rating: number
  summaryMarkdown: string
}

export interface DecisionEvalPanelProps {
  evaluation: DecisionEvaluation
  modelId: DecisionModelId
  onSelectModel: (id: DecisionModelId) => void
  /** Without the sentence that explains each measure. */
  compact?: boolean
  testIdPrefix?: string
  preset?: DecisionWeightPreset
  onSelectPreset?: (preset: DecisionWeightPreset) => void
  onChangeScore?: (criterionKey: string, score: number) => void
  rationale?: string
  onChangeRationale?: (value: string) => void
  onResetBaseline?: () => void
  attachChecked?: boolean
  onToggleAttach?: (checked: boolean) => void
  onApplySuggestions?: (tags: string[], stage: AssetStage) => void
  onExecuteDecision?: (payload: ExecutedDecisionPayload) => void
  applying?: boolean
  applied?: boolean
  onSendToAgent?: () => void
  onSaveToCanvas?: () => void
  savingCanvas?: boolean
  savedCanvas?: boolean
  onCreateTask?: () => void
  creatingTask?: boolean
  createdTask?: boolean
  disabled?: boolean
}

/** A judgement: the number and what it says, the measures behind it, a reason in one sentence, and what can be done with it. */
export function DecisionEvalPanel({
  evaluation, modelId, onSelectModel, compact = false, testIdPrefix = 'decision-eval',
  preset = evaluation.preset ?? 'balanced', onSelectPreset, onChangeScore,
  rationale = evaluation.rationale ?? '', onChangeRationale, onResetBaseline,
  attachChecked, onToggleAttach, onApplySuggestions, onExecuteDecision,
  applying = false, applied = false, onSendToAgent, onSaveToCanvas,
  savingCanvas = false, savedCanvas = false, onCreateTask,
  creatingTask = false, createdTask = false, disabled = false,
}: DecisionEvalPanelProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const [radar, setRadar] = useState(false)
  const id = (name: string) => `${testIdPrefix}-${name}`
  const still = disabled || !onChangeScore
  const delta = typeof evaluation.baselineTotalScore === 'number' ? evaluation.totalScore - evaluation.baselineTotalScore : 0
  const acts = Boolean(onExecuteDecision || onApplySuggestions || onSendToAgent || onSaveToCanvas || onCreateTask)

  const shape = useMemo(() => ({
    axes: evaluation.criteria.map((c) => ({ key: c.key, label: c.label })),
    scores: evaluation.criteria.map((c) => c.score),
    before: evaluation.criteria.map((c) => c.baselineScore ?? c.score),
    now: computeQuadrantCoords(evaluation),
    then: computeQuadrantCoords({ ...evaluation, criteria: evaluation.criteria.map((c) => ({ ...c, score: c.baselineScore ?? c.score })) }),
  }), [evaluation])

  const apply = () => {
    const { suggestedTags: tags, recommendedStage: stage, totalScore, summaryMarkdown } = evaluation
    if (onExecuteDecision) onExecuteDecision({ tags, stage, rating: deriveRatingFromScore(totalScore), summaryMarkdown })
    else onApplySuggestions?.(tags, stage)
  }
  const stage = t(`stage.${evaluation.recommendedStage}` as const)
  const View = radar ? SlidersHorizontal : Radar
  return (
    <div data-testid={id('panel')} data-model={modelId} className="weft-judge">
      <header>
        <b data-testid={id('score')}>{evaluation.totalScore}</b>
        <div>
          <strong data-testid={id('verdict')}>{evaluation.verdictLabel}</strong>
          <small>{evaluation.priorityBadge}{delta !== 0 && <span data-testid={id('delta')}>{zh ? `比原来${delta > 0 ? '高' : '低'} ${Math.abs(delta)}` : `${Math.abs(delta)} ${delta > 0 ? 'above' : 'below'} the first guess`}</span>}</small>
        </div>
        {evaluation.isOverridden && onResetBaseline && <button type="button" className="weft-judge-back" disabled={disabled} data-testid={id('reset-baseline')} onClick={onResetBaseline}>{zh ? '还原' : 'Reset'}</button>}
        <button type="button" className="weft-icon-btn" data-size="sm" data-testid={id(radar ? 'view-sliders' : 'view-radar')} aria-label={radar ? (zh ? '看成分数' : 'Show the scores') : zh ? '看成图' : 'Show as a chart'} title={radar ? (zh ? '看成分数' : 'Show the scores') : zh ? '看成图' : 'Show as a chart'} onClick={() => setRadar(!radar)}><View size={15} strokeWidth={1.8} aria-hidden="true" /></button>
      </header>

      <div className="weft-judge-way">
        <CustomSelect size="sm" value={modelId} dataTestId={id('model')} ariaLabel={zh ? '看什么' : 'What to look at'} onChange={(next) => onSelectModel(next as DecisionModelId)}
          options={DECISION_MODEL_IDS.map((model) => ({ value: model, label: modelTitle(model, locale), description: modelLooksAt(model, locale) }))} />
        {onSelectPreset && (
          <CustomSelect size="sm" value={preset} disabled={disabled} dataTestId={id('preset')} ariaLabel={zh ? '更看重什么' : 'What counts more'} onChange={(next) => onSelectPreset(next as DecisionWeightPreset)}
            options={DECISION_WEIGHT_PRESET_IDS.map((value) => ({ value, label: getWeightPresetLabel(value, locale) }))} />
        )}
      </div>

      {radar ? (
        <DecisionRadarChart axes={shape.axes} series={[{ id: 'current', label: evaluation.modelName, scores: shape.scores, quadrant: shape.now }]} baselineScores={shape.before} baselineQuadrant={shape.then} compact={compact} testIdPrefix={id('radar')} />
      ) : evaluation.criteria.map((c) => (
        <label key={c.key} className="weft-judge-line" style={{ '--share': `${c.score}%`, '--first': c.baselineScore ?? c.score } as CSSProperties}>
          <span title={compact ? c.hint : undefined}>{c.label}<small>{Math.round(c.weight * 100)}%</small></span>
          <output>{c.score}</output>
          <span className="weft-judge-track" data-moved={(c.baselineScore ?? c.score) !== c.score || undefined}>
            <input type="range" min={0} max={100} step={1} className="weft-range" disabled={still} value={c.score} data-testid={id(`slider-${c.key}`)} aria-label={c.label} onChange={(e) => onChangeScore?.(c.key, Number(e.target.value))} />
          </span>
          {!compact && <small>{c.hint}</small>}
        </label>
      ))}

      <p data-testid={id('category')}>{zh ? `像是${evaluation.categoryLabel}，建议放到「${stage}」` : `Looks like ${evaluation.categoryLabel}. Best kept as “${stage}”`}{evaluation.suggestedTags.length > 0 && (zh ? `，标签 ${evaluation.suggestedTags.join('、')}` : `, tagged ${evaluation.suggestedTags.join(', ')}`)}{zh ? '。' : '.'}</p>
      {onChangeRationale && <Input disabled={disabled} value={rationale} data-testid={id('rationale')} aria-label={zh ? '理由' : 'Reason'} onChange={(e) => onChangeRationale(e.target.value)} placeholder={zh ? '用一句话写下理由' : 'The reason, in one sentence'} />}
      {onToggleAttach && <Checkbox checked={Boolean(attachChecked)} onCheckedChange={onToggleAttach} label={zh ? '把这份判断写进备注' : 'Write this into the note'} disabled={disabled} />}
      {acts && (
        <footer>
          {(onExecuteDecision || onApplySuggestions) && <Button size="sm" variant="secondary" disabled={disabled} loading={applying} data-testid={id('apply-suggestions')} onClick={apply}>{applied && <Check size={14} />}{applied ? (zh ? '好了' : 'Done') : zh ? '照这个办' : 'Do that'}</Button>}
          {(onSendToAgent || onSaveToCanvas || onCreateTask) && (
            <p>
              {onSendToAgent && <button type="button" className="weft-tool" disabled={disabled} data-testid={id('send-agent')} onClick={onSendToAgent}><MessageSquareWarning size={15} strokeWidth={1.8} aria-hidden="true" />{zh ? '问问哪里没想到' : 'Ask what is missing'}</button>}
              {onSaveToCanvas && <button type="button" className="weft-tool" disabled={disabled || savingCanvas} data-testid={id('save-canvas')} onClick={onSaveToCanvas}>{savedCanvas ? <Check size={15} /> : <LayoutGrid size={15} strokeWidth={1.8} aria-hidden="true" />}{savedCanvas ? (zh ? '放好了' : 'Placed') : zh ? '放到画布上' : 'Place on the canvas'}</button>}
              {onCreateTask && <button type="button" className="weft-tool" disabled={disabled || creatingTask} data-testid={id('create-task')} onClick={onCreateTask}>{createdTask ? <Check size={15} /> : <CheckSquare size={15} strokeWidth={1.8} aria-hidden="true" />}{createdTask ? (zh ? '记下了' : 'Noted') : zh ? '变成任务' : 'Make it a task'}</button>}
            </p>
          )}
        </footer>
      )}
    </div>
  )
}
