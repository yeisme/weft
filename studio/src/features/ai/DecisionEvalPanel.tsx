import { useMemo, useState } from 'react'
import {
  Check, CheckSquare, Compass, LayoutGrid, MessageSquareWarning, Radar, RotateCcw, SlidersHorizontal,
} from 'lucide-react'
import type { AssetStage } from '../../api/types.gen'
import { Checkbox } from '../../components/ui/Checkbox'
import { Tooltip } from '../../components/ui/Tooltip'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import {
  computeQuadrantCoords, DECISION_MODEL_IDS, DECISION_WEIGHT_PRESET_IDS,
  deriveRatingFromScore, getWeightPresetLabel,
  type DecisionEvaluation, type DecisionModelId, type DecisionWeightPreset,
} from './decisionModels'
import { DecisionRadarChart } from './DecisionRadarChart'

const MODEL_LABELS: Record<DecisionModelId, string> = { jev: 'JEV', google: 'Google', ice: 'ICE' }
const SNAP_PRESETS = [
  { id: 'low', score: 30, zh: '弱', en: 'Low' },
  { id: 'mid', score: 62, zh: '中', en: 'Mid' },
  { id: 'high', score: 88, zh: '强', en: 'High' },
] as const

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
  const isZh = locale === 'zh-CN'
  const [viewMode, setViewMode] = useState<'sliders' | 'radar'>('sliders')

  const verdictTone =
    evaluation.verdict === 'go'
      ? 'bg-[var(--ok-bg)] text-[var(--ok)]'
      : evaluation.verdict === 'incubate'
        ? 'bg-[var(--star-bg)] text-[var(--star)]'
        : 'bg-[var(--bg-well)] text-[var(--ink-2)]'
  const stageLabel = t(`stage.${evaluation.recommendedStage}` as const)
  const stageDot = getStageColor(evaluation.recommendedStage)
  const scoreDelta =
    typeof evaluation.baselineTotalScore === 'number' ? evaluation.totalScore - evaluation.baselineTotalScore : 0

  const radarData = useMemo(() => {
    const axes = evaluation.criteria.map((c) => ({ key: c.key, label: c.label }))
    const scores = evaluation.criteria.map((c) => c.score)
    const baselineScores = evaluation.criteria.map((c) => c.baselineScore ?? c.score)
    const liveQuadrant = computeQuadrantCoords(evaluation)
    const baselineQuadrant = computeQuadrantCoords({
      ...evaluation,
      criteria: evaluation.criteria.map((c) => ({ ...c, score: c.baselineScore ?? c.score })),
    })
    return { axes, scores, baselineScores, liveQuadrant, baselineQuadrant }
  }, [evaluation])

  const interactive = Boolean(onChangeScore) && !disabled
  const hasExecuteAction = Boolean(onExecuteDecision || onApplySuggestions)
  const hasFooter = Boolean(onToggleAttach || hasExecuteAction || onSendToAgent || onSaveToCanvas || onCreateTask)

  return (
    <div
      data-testid={`${testIdPrefix}-panel`}
      data-model={modelId}
      className={`rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] ${compact ? 'space-y-2.5 p-3' : 'space-y-3 p-3.5'}`}
    >
      {/* Model Switcher + Live Score, Verdict & Baseline Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-[8px] bg-[var(--bg-well)] p-0.5">
          {DECISION_MODEL_IDS.map((id) => (
            <button
              key={id} type="button" aria-pressed={id === modelId} data-testid={`${testIdPrefix}-model-${id}`}
              onClick={() => onSelectModel(id)}
              className={`cursor-pointer rounded-[6px] px-2 py-0.5 text-[11px] font-medium transition-colors duration-[var(--dur-micro)] ${
                id === modelId ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-[var(--shadow-card)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {MODEL_LABELS[id]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span data-testid={`${testIdPrefix}-score`} className="font-mono text-sm font-semibold tabular-nums text-[var(--ink)]">
            {evaluation.totalScore}
          </span>
          {scoreDelta !== 0 && (
            <span data-testid={`${testIdPrefix}-delta`} className={`font-mono text-[10px] font-medium tabular-nums ${scoreDelta > 0 ? 'text-[var(--ok)]' : 'text-[var(--danger)]'}`}>
              {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta}
            </span>
          )}
          <span data-testid={`${testIdPrefix}-verdict`} className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${verdictTone}`}>
            {evaluation.verdictLabel}
          </span>
          {evaluation.priorityBadge && (
            <span className="rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
              {evaluation.priorityBadge}
            </span>
          )}
          {evaluation.isOverridden && onResetBaseline && (
            <Tooltip label={isZh ? '重置回启发式基线' : 'Reset to baseline'}>
              <button
                type="button" disabled={disabled} aria-label={isZh ? '重置回启发式基线' : 'Reset to baseline'}
                data-testid={`${testIdPrefix}-reset-baseline`} onClick={onResetBaseline}
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Weight Preset + View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onSelectPreset ? (
          <div className="inline-flex flex-wrap items-center gap-1" role="group" aria-label={isZh ? '权重预设' : 'Weight preset'}>
            {DECISION_WEIGHT_PRESET_IDS.map((pid) => (
              <button
                key={pid} type="button" disabled={disabled} aria-pressed={preset === pid}
                data-testid={`${testIdPrefix}-preset-${pid}`} onClick={() => onSelectPreset(pid)}
                className={`cursor-pointer rounded-[6px] px-1.5 py-0.5 text-[11px] transition-colors duration-[var(--dur-micro)] ${
                  preset === pid ? 'bg-[var(--signal-bg)] font-medium text-[var(--signal)]' : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                {getWeightPresetLabel(pid, locale)}
              </button>
            ))}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-3)]">
            <Compass className="h-3 w-3 text-[var(--signal)]" /><span>{evaluation.modelSubtitle}</span>
          </span>
        )}

        <div className="inline-flex items-center gap-0.5 rounded-[8px] bg-[var(--bg-well)] p-0.5">
          {([
            ['sliders', SlidersHorizontal, isZh ? '滑杆' : 'Sliders'],
            ['radar', Radar, isZh ? '雷达图' : 'Radar'],
          ] as const).map(([modeKey, Icon, label]) => (
            <button
              key={modeKey} type="button" aria-pressed={viewMode === modeKey}
              data-testid={`${testIdPrefix}-view-${modeKey}`} onClick={() => setViewMode(modeKey)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                viewMode === modeKey ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-[var(--shadow-card)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3 w-3" /><span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Sliders OR SVG Radar/Quadrant */}
      {viewMode === 'sliders' ? (
        <div className="space-y-2">
          {evaluation.criteria.map((c) => {
            const barColor = c.score >= 74 ? 'bg-[var(--ok)]' : c.score >= 52 ? 'bg-[var(--signal)]' : 'bg-[var(--ink-3)]'
            const baselinePct = c.baselineScore ?? c.score
            return (
              <div key={c.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="min-w-0 truncate text-[var(--ink-2)]">
                    {c.label}
                    <span className="ml-1 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">{Math.round(c.weight * 100)}%</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {interactive && SNAP_PRESETS.map((snap) => (
                      <button
                        key={snap.id} type="button" data-testid={`${testIdPrefix}-snap-${c.key}-${snap.id}`}
                        onClick={() => onChangeScore?.(c.key, snap.score)}
                        className={`cursor-pointer rounded-[4px] px-1 text-[10px] transition-colors ${
                          Math.abs(c.score - snap.score) <= 6 ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]' : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {isZh ? snap.zh : snap.en}
                      </button>
                    ))}
                    <span className="w-7 text-right font-mono text-[11px] font-medium tabular-nums text-[var(--ink)]">{c.score}</span>
                  </div>
                </div>
                <div className="relative flex h-4 items-center rounded-full has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--focus-ring)]">
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
                    <div
                      className={`h-full w-full origin-left rounded-full transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none ${barColor}`}
                      style={{ transform: `scaleX(${Math.max(0.02, c.score / 100)})` }}
                    />
                  </div>
                  <span aria-hidden="true" className="pointer-events-none absolute top-1/2 h-2.5 w-[1.5px] -translate-y-1/2 rounded-full bg-[var(--ink-3)]/75" style={{ left: `calc(${baselinePct}% - 1px)` }} />
                  {interactive && (
                    <>
                      <span aria-hidden="true" className="pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-[var(--bg-surface)] bg-[var(--ink)] shadow-[var(--shadow-card)]" style={{ left: `${c.score}%` }} />
                      <input
                        type="range" min={0} max={100} step={1} disabled={disabled} value={c.score}
                        data-testid={`${testIdPrefix}-slider-${c.key}`} aria-label={c.label}
                        onChange={(e) => onChangeScore?.(c.key, Number(e.target.value))}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 touch-none"
                      />
                    </>
                  )}
                </div>
                {!compact && <p className="text-[11px] leading-snug text-[var(--ink-3)]">{c.hint}</p>}
              </div>
            )
          })}
        </div>
      ) : (
        <DecisionRadarChart
          axes={radarData.axes}
          series={[{ id: 'current', label: evaluation.modelName, scores: radarData.scores, quadrant: radarData.liveQuadrant }]}
          baselineScores={radarData.baselineScores}
          baselineQuadrant={radarData.baselineQuadrant}
          compact={compact}
          testIdPrefix={`${testIdPrefix}-radar`}
        />
      )}

      {/* Classification, Stage & Inline Tags */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--line)] pt-2 text-[11px]">
        <span data-testid={`${testIdPrefix}-category`} className="rounded-[6px] bg-[var(--signal-bg)] px-1.5 py-0.5 font-medium text-[var(--signal)]">
          {evaluation.categoryLabel}
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--ink-2)]">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: stageDot }} />
          <span>{isZh ? `建议：${stageLabel}` : `Stage: ${stageLabel}`}</span>
        </span>
        {evaluation.suggestedTags.length > 0 && (
          <span className="truncate text-[var(--ink-3)]">{evaluation.suggestedTags.map((tg) => `#${tg}`).join(' · ')}</span>
        )}
      </div>

      {onChangeRationale && (
        <input
          type="text" disabled={disabled} value={rationale} data-testid={`${testIdPrefix}-rationale`}
          aria-label={isZh ? '一句话判断理由' : 'One-line decision rationale'}
          onChange={(e) => onChangeRationale(e.target.value)}
          placeholder={isZh ? '一句话判断理由（用于沉淀与质询盲区）' : 'One-line rationale (saved locally & used for review)'}
          className="w-full rounded-[8px] bg-[var(--bg-well)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:opacity-45"
        />
      )}

      {hasFooter && (
        <div className="space-y-2 border-t border-[var(--line)] pt-2.5">
          {onToggleAttach && (
            <Checkbox checked={Boolean(attachChecked)} onCheckedChange={onToggleAttach} label={isZh ? '评估卡片写入备注' : 'Attach scorecard to note'} disabled={disabled} />
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {hasExecuteAction && (
              <button
                type="button" disabled={disabled || applying} data-testid={`${testIdPrefix}-apply-suggestions`}
                onClick={() =>
                  onExecuteDecision
                    ? onExecuteDecision({ tags: evaluation.suggestedTags, stage: evaluation.recommendedStage, rating: deriveRatingFromScore(evaluation.totalScore), summaryMarkdown: evaluation.summaryMarkdown })
                    : onApplySuggestions?.(evaluation.suggestedTags, evaluation.recommendedStage)
                }
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] bg-[var(--accent)] px-2.5 text-[11px] font-medium text-[var(--accent-fg)] hover:opacity-90 disabled:opacity-40"
              >
                {applied && <Check className="h-3 w-3" />}
                <span>{applied ? (isZh ? '已执行' : 'Applied') : onExecuteDecision ? (isZh ? '一键执行结论' : 'Apply decision') : (isZh ? '应用标签与阶段' : 'Apply tags & stage')}</span>
              </button>
            )}
            {onSendToAgent && (
              <button type="button" disabled={disabled} data-testid={`${testIdPrefix}-send-agent`} onClick={onSendToAgent} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] bg-[var(--signal-bg)] px-2.5 text-[11px] font-medium text-[var(--signal)] hover:opacity-85 disabled:opacity-40">
                <MessageSquareWarning className="h-3 w-3" /><span>{isZh ? '质询盲区' : "Devil's advocate"}</span>
              </button>
            )}
            {onSaveToCanvas && (
              <button type="button" disabled={disabled || savingCanvas} data-testid={`${testIdPrefix}-save-canvas`} onClick={onSaveToCanvas} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] bg-[var(--bg-well)] px-2 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40">
                {savedCanvas ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <LayoutGrid className="h-3 w-3" />}
                <span>{savedCanvas ? (isZh ? '已存画布' : 'Saved') : isZh ? '存为画布' : 'To canvas'}</span>
              </button>
            )}
            {onCreateTask && (
              <button type="button" disabled={disabled || creatingTask} data-testid={`${testIdPrefix}-create-task`} onClick={onCreateTask} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] bg-[var(--bg-well)] px-2 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40">
                {createdTask ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <CheckSquare className="h-3 w-3" />}
                <span>{createdTask ? (isZh ? '已转任务' : 'Created') : isZh ? '转为任务' : 'To task'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
