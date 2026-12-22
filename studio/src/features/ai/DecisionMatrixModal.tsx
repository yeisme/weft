import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowLeft, Check, ChevronLeft, ChevronRight, FileText,
  Image, LayoutGrid, Music, Rocket, Sparkles, Swords, Table2, Trophy,
} from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { formatTagLabel, getAsset, patchAsset } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import { decisionOverrideKey, useDecisionStore } from '../../state/decisionStore'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'
import { saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import {
  buildDecisionMatrixMarkdown, buildMatrixFinalReviewPrompt, computePairwiseRanking,
  computeQuadrantCoords, DECISION_MODEL_IDS, DECISION_WEIGHT_PRESET_IDS,
  deriveRatingFromScore, evaluateAssetDecision, evaluateWithOverrides,
  generatePairwisePairs, getWeightPresetLabel, setActiveDecisionLens, useDecisionModelSync,
  type DecisionEvaluation, type DecisionWeightPreset, type PairwiseChoice, type PairwiseVote,
} from './decisionModels'
import { DECISION_CHART_COLORS, DecisionRadarChart } from './DecisionRadarChart'

const PK_CHOICES: ReadonlyArray<{ id: PairwiseChoice; zh: string; en: string }> = [
  { id: 'strong-a', zh: '左大胜', en: 'Strong A' }, { id: 'lean-a', zh: '略胜', en: 'Lean A' },
  { id: 'tie', zh: '平手', en: 'Tie' }, { id: 'lean-b', zh: '略胜', en: 'Lean B' }, { id: 'strong-b', zh: '右大胜', en: 'Strong B' },
]

interface DecisionMatrixModalProps { open: boolean; assets: readonly AssetDTO[]; onClose: () => void; onBack?: () => void }

function CandidateCard({
  asset, side, colorToken, score, verdictLabel, stageLabel, highlighted,
}: {
  asset: AssetDTO; side: 'A' | 'B'; colorToken: string; score: number
  verdictLabel: string; stageLabel: string; highlighted: boolean
}) {
  const kind = resolveAssetMediaKind(asset)
  const Icon = kind === 'audio' ? Music : kind === 'image' ? Image : FileText
  const tags = (asset.tags ?? []).slice(0, 4).map(formatTagLabel)
  const palette = asset.blob?.palette?.slice(0, 5) ?? []
  return (
    <div data-testid={`pk-card-${side.toLowerCase()}`} className={`flex flex-col gap-2 rounded-[14px] border p-3 transition-colors duration-[var(--dur-micro)] ${highlighted ? 'border-[var(--signal)] bg-[var(--signal-bg)]/35' : 'border-[var(--line)] bg-[var(--bg-surface)]'}`}>
      <div className="flex items-start gap-2.5">
        <span className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[8px] bg-[var(--bg-well)] text-[var(--ink-2)]">
          <Icon className="h-4 w-4" />
          {kind === 'image' && asset.thumb_url?.startsWith('/api/') && (
            <img src={asset.thumb_url} alt="" className="absolute inset-0 h-full w-full object-cover" onError={(e) => { e.currentTarget.hidden = true }} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold text-[var(--bg-surface)]" style={{ backgroundColor: colorToken }}>{side}</span>
            <h3 className="truncate text-[13px] font-semibold text-[var(--ink)]">{asset.title || asset.id}</h3>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-2)]">
            <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: getStageColor(asset.stage) }} /><span>{stageLabel}</span></span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-medium tabular-nums text-[var(--ink)]">{score}</span>
            <span className="text-[var(--ink-3)]">{verdictLabel}</span>
          </div>
        </div>
      </div>
      {(asset.summary || asset.excerpt || asset.note) && (
        <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">{asset.summary || asset.excerpt || asset.note}</p>
      )}
      {(palette.length > 0 || tags.length > 0) && (
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[var(--ink-3)]">
          {palette.length > 0 && <span className="inline-flex items-center gap-1" aria-hidden="true">{palette.map((hex) => <span key={hex} className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: hex }} />)}</span>}
          {tags.length > 0 && <span className="truncate">{tags.map((tg) => `#${tg}`).join(' · ')}</span>}
        </div>
      )}
    </div>
  )
}

export function DecisionMatrixModal({ open, assets, onClose, onBack }: DecisionMatrixModalProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const qc = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const { evalModel, setEvalModel } = useDecisionModelSync()

  const overrides = useDecisionStore((s) => s.overrides)
  const setCriterionScore = useDecisionStore((s) => s.setCriterionScore)
  const setWeightPreset = useDecisionStore((s) => s.setWeightPreset)
  const savePkSession = useDecisionStore((s) => s.savePkSession)

  const candidateIds = useMemo(() => assets.map((a) => a.id), [assets])
  const pairs = useMemo(() => generatePairwisePairs(candidateIds), [candidateIds])
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])

  const [tab, setTab] = useState<'pk' | 'matrix'>('pk')
  const [pairIdx, setPairIdx] = useState(0)
  const [matrixPreset, setMatrixPreset] = useState<DecisionWeightPreset>('balanced')
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const initialSession = useMemo(() => useDecisionStore.getState().getLatestPkSessionForAssets(candidateIds), [candidateIds])
  const [sessionId, setSessionId] = useState<string | undefined>(initialSession?.id)
  const [votes, setVotes] = useState<PairwiseVote[]>(initialSession?.votes ?? [])
  const [promoting, setPromoting] = useState(false)
  const [promoted, setPromoted] = useState(false)
  const [savingCanvas, setSavingCanvas] = useState(false)
  const [savedCanvas, setSavedCanvas] = useState(false)
  const safePairIdx = pairs.length === 0 ? 0 : Math.min(pairIdx, pairs.length - 1)

  const evaluations = useMemo(() => {
    const map = new Map<string, DecisionEvaluation>()
    for (const asset of assets) {
      map.set(asset.id, evaluateWithOverrides(evaluateAssetDecision(asset, evalModel, locale), overrides[decisionOverrideKey(asset.id, evalModel)], locale))
    }
    return map
  }, [assets, evalModel, locale, overrides])

  const pairwise = useMemo(() => computePairwiseRanking(candidateIds, votes), [candidateIds, votes])
  const championId =
    pairwise.completedPairs > 0 && pairwise.rankings[0]
      ? pairwise.rankings[0].id
      : [...assets].sort((a, b) => (evaluations.get(b.id)?.totalScore ?? 0) - (evaluations.get(a.id)?.totalScore ?? 0))[0]?.id ?? ''
  const champion = byId.get(championId) ?? assets[0]
  const currentPair = pairs[safePairIdx]
  const currentVote = currentPair ? votes.find((v) => v.aId === currentPair.aId && v.bId === currentPair.bId) : undefined

  const updateVote = (choice: PairwiseChoice, rationale?: string) => {
    if (!currentPair) return
    const nextVotes = [
      ...votes.filter((v) => !(v.aId === currentPair.aId && v.bId === currentPair.bId)),
      { aId: currentPair.aId, bId: currentPair.bId, choice, rationale: rationale !== undefined ? rationale : currentVote?.rationale },
    ]
    setVotes(nextVotes)
    const saved = savePkSession({ id: sessionId, assetIds: candidateIds, modelId: evalModel, votes: nextVotes, winnerId: computePairwiseRanking(candidateIds, nextVotes).rankings[0]?.id })
    setSessionId(saved.id)
  }

  const handlePromoteWinner = async () => {
    if (!champion || readOnly || promoting) return
    setPromoting(true)
    try {
      const req = { stage: 'building' as const, rating: deriveRatingFromScore(evaluations.get(champion.id)?.totalScore ?? 80) }
      try { await patchAsset(champion.id, req, champion.etag) } catch (err) {
        if (isWeftAPIError(err) && (err.status === 409 || err.status === 412)) {
          const fresh = await getAsset(champion.id)
          await patchAsset(champion.id, req, fresh.etag ?? err.currentETag)
        } else throw err
      }
      for (const qk of [queryKeys.vaultAssetsAll, queryKeys.vaultAsset(champion.id), queryKeys.vaultFacets]) {
        void qc.invalidateQueries({ queryKey: qk })
      }
      setPromoted(true)
      pushToast({ tone: 'success', title: isZh ? `已将「${champion.title || champion.id}」推进至构建` : `Promoted "${champion.title || champion.id}" to Building` })
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    finally { setPromoting(false) }
  }

  const handleSaveCanvas = async () => {
    if (readOnly || savingCanvas) return
    setSavingCanvas(true)
    try {
      await saveMarkdownNoteToCanvas({
        qc, markdown: buildDecisionMatrixMarkdown(assets, evaluations, pairwise, votes, evalModel, locale),
        fallbackTitle: isZh ? '决策 PK 矩阵' : 'Decision PK Matrix',
        undoLabel: (title) => (isZh ? `画布决策板：${title}` : `Decision board: ${title}`),
      })
      setSavedCanvas(true)
      pushToast({ tone: 'success', title: isZh ? '决策板已存入空间画布' : 'Decision board saved to canvas' })
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    finally { setSavingCanvas(false) }
  }

  const handleSendToAgent = () => {
    setActiveDecisionLens(evalModel)
    const ui = useUIStore.getState()
    ui.setAgentContextPrompt(buildMatrixFinalReviewPrompt(assets, evaluations, pairwise, votes, evalModel, locale))
    ui.revealAiDrawer('thread')
    onClose()
  }

  const radarAxes = (evaluations.get(assets[0]?.id ?? '')?.criteria ?? []).map((c) => ({ key: c.key, label: c.label }))
  const radarSeries = assets.map((a, idx) => {
    const ev = evaluations.get(a.id)
    return { id: a.id, label: a.title || a.id, scores: ev ? ev.criteria.map((c) => c.score) : radarAxes.map(() => 50), colorToken: DECISION_CHART_COLORS[idx % DECISION_CHART_COLORS.length], quadrant: ev ? computeQuadrantCoords(ev) : { value: 50, feasibility: 50 } }
  })

  return (
    <Modal open={open} onClose={onClose} widthClass="max-w-4xl" title={isZh ? '多方案决策 PK 矩阵' : 'Multi-Asset Decision PK Matrix'} subtitle={isZh ? `${assets.length} 项候选 · 两两定权与多维雷达同步对比` : `${assets.length} candidates · pairwise AHP triage & multi-axis radar`}>
      <div data-testid="decision-matrix-modal" className="@container space-y-4 text-xs" onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation() }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-[10px] bg-[var(--bg-well)] p-0.5">
            {([
              ['pk', Swords, isZh ? '两两 PK 对决' : 'Pairwise PK', `${pairwise.completedPairs}/${pairwise.totalPairs}`],
              ['matrix', Table2, isZh ? '矩阵与雷达对比' : 'Matrix & Radar', null],
            ] as const).map(([key, Icon, label, badge]) => (
              <button key={key} type="button" aria-pressed={tab === key} data-testid={`matrix-tab-${key}`} onClick={() => setTab(key)} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-xs font-medium transition-colors ${tab === key ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-[var(--shadow-card)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'}`}>
                <Icon className="h-3.5 w-3.5" /><span>{label}</span>
                {badge && <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">{badge}</span>}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'matrix' && (
              <div className="inline-flex items-center gap-0.5">
                {DECISION_WEIGHT_PRESET_IDS.map((pid) => (
                  <button key={pid} type="button" aria-pressed={matrixPreset === pid} data-testid={`matrix-preset-${pid}`} onClick={() => { setMatrixPreset(pid); for (const a of assets) setWeightPreset(a.id, evalModel, pid) }} className={`cursor-pointer rounded-[6px] px-2 py-0.5 text-[11px] transition-colors ${matrixPreset === pid ? 'bg-[var(--signal-bg)] font-medium text-[var(--signal)]' : 'text-[var(--ink-3)] hover:text-[var(--ink)]'}`}>
                    {getWeightPresetLabel(pid, locale)}
                  </button>
                ))}
              </div>
            )}
            <div className="inline-flex items-center gap-0.5 rounded-[8px] bg-[var(--bg-well)] p-0.5">
              {DECISION_MODEL_IDS.map((id) => (
                <button key={id} type="button" aria-pressed={evalModel === id} data-testid={`matrix-model-${id}`} onClick={() => setEvalModel(id)} className={`cursor-pointer rounded-[6px] px-2 py-0.5 text-[11px] font-medium uppercase ${evalModel === id ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-[var(--shadow-card)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'}`}>
                  {id}
                </button>
              ))}
            </div>
          </div>
        </div>

        {tab === 'pk' && currentPair && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-2)]">
              <div className="flex flex-wrap items-center gap-1">
                {pairs.map((p, idx) => {
                  const voted = votes.some((v) => v.aId === p.aId && v.bId === p.bId)
                  return (
                    <button key={`${p.aId}-${p.bId}`} type="button" data-testid={`pk-round-${idx}`} onClick={() => setPairIdx(idx)} className={`inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-[6px] px-1.5 font-mono text-[10px] tabular-nums ${idx === safePairIdx ? 'bg-[var(--ink)] text-[var(--accent-fg)]' : voted ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : 'bg-[var(--bg-well)] text-[var(--ink-3)] hover:text-[var(--ink)]'}`}>
                      {idx + 1}
                    </button>
                  )
                })}
              </div>
              <div className="inline-flex items-center gap-1">
                <button type="button" disabled={safePairIdx === 0} data-testid="pk-prev-pair" onClick={() => setPairIdx(Math.max(0, safePairIdx - 1))} className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-[6px] px-1.5 text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-35"><ChevronLeft className="h-3.5 w-3.5" /><span>{isZh ? '上一组' : 'Prev'}</span></button>
                <button type="button" disabled={safePairIdx >= pairs.length - 1} data-testid="pk-next-pair" onClick={() => setPairIdx(Math.min(pairs.length - 1, safePairIdx + 1))} className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-[6px] px-1.5 text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-35"><span>{isZh ? '下一组' : 'Next'}</span><ChevronRight className="h-3.5 w-3.5" /></button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 @xl:grid-cols-2">
              {([
                ['A', currentPair.aId, currentVote?.choice === 'strong-a' || currentVote?.choice === 'lean-a'],
                ['B', currentPair.bId, currentVote?.choice === 'strong-b' || currentVote?.choice === 'lean-b'],
              ] as const).map(([side, id, win]) => {
                const asset = byId.get(id)!
                const ev = evaluations.get(id)!
                const idx = assets.findIndex((x) => x.id === id)
                return <CandidateCard key={id} asset={asset} side={side} colorToken={DECISION_CHART_COLORS[Math.max(0, idx) % DECISION_CHART_COLORS.length]} score={ev.totalScore} verdictLabel={ev.verdictLabel} stageLabel={t(`stage.${asset.stage}` as const)} highlighted={win} />
              })}
            </div>

            <div className="space-y-2 rounded-[12px] bg-[var(--bg-well)]/70 p-2.5">
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label={isZh ? '偏好投票' : 'Preference vote'}>
                {PK_CHOICES.map((opt) => (
                  <button key={opt.id} type="button" aria-pressed={currentVote?.choice === opt.id} data-testid={`pk-vote-${opt.id}`} onClick={() => updateVote(opt.id)} className={`h-8 cursor-pointer rounded-[8px] px-2 text-[11px] font-medium transition-colors duration-[var(--dur-micro)] ${currentVote?.choice === opt.id ? 'bg-[var(--signal)] text-[var(--signal-fg)]' : 'bg-[var(--bg-surface)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'}`}>
                    {isZh ? opt.zh : opt.en}
                  </button>
                ))}
              </div>
              <input type="text" value={currentVote?.rationale ?? ''} data-testid="pk-rationale-input" aria-label={isZh ? '本轮取舍理由' : 'Matchup rationale'} onChange={(e) => updateVote(currentVote?.choice ?? 'tie', e.target.value)} placeholder={isZh ? '随手记一句胜出原因（可选）…' : 'Optional one-line reason for this pick…'} className="w-full rounded-[8px] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]" />
            </div>

            {pairwise.hasInconsistency && (
              <div data-testid="pk-consistency-warning" role="status" className="flex items-start gap-2 rounded-[10px] bg-[var(--star-bg)] px-3 py-2 text-[11px] text-[var(--star)]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {pairwise.cycles.length > 0
                    ? isZh
                      ? `检测到环状偏好：${pairwise.cycles[0].ids.map((id) => byId.get(id)?.title || id).join(' > ')} > ${byId.get(pairwise.cycles[0].ids[0])?.title || pairwise.cycles[0].ids[0]}，可回看上方轮次微调。`
                      : `Preference cycle detected: ${pairwise.cycles[0].ids.map((id) => byId.get(id)?.title || id).join(' > ')} > ${byId.get(pairwise.cycles[0].ids[0])?.title || pairwise.cycles[0].ids[0]}. Revisit a matchup above.`
                    : isZh ? `两两投票一致性偏低（CR ${pairwise.consistencyRatio}），建议复核胜负强度。` : `Low pairwise consistency (CR ${pairwise.consistencyRatio}); revisit vote strengths.`}
                </span>
              </div>
            )}

            <div data-testid="pk-leaderboard" className="divide-y divide-[var(--line)] border-t border-[var(--line)] pt-1">
              {pairwise.rankings.map((entry) => {
                const asset = byId.get(entry.id)
                const color = DECISION_CHART_COLORS[Math.max(0, assets.findIndex((a) => a.id === entry.id)) % DECISION_CHART_COLORS.length]
                return (
                  <div key={entry.id} className="flex items-center gap-3 py-2 text-[11px]">
                    <span className="w-5 font-mono text-[11px] font-semibold tabular-nums text-[var(--ink-3)]">#{entry.rank}</span>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                    <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink)]">{asset?.title || entry.id}</span>
                    <span className="hidden w-24 overflow-hidden rounded-full bg-[var(--bg-well)] @md:block"><span className="block h-1.5 rounded-full" style={{ width: `${entry.score}%`, backgroundColor: color }} /></span>
                    <span className="w-16 text-right font-mono text-[10px] tabular-nums text-[var(--ink-3)]">{entry.wins}W·{entry.ties}T·{entry.losses}L</span>
                    <span className="w-8 text-right font-mono font-semibold tabular-nums text-[var(--ink)]">{entry.score}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab === 'matrix' && (
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-[1.15fr_0.85fr]">
            <div className="divide-y divide-[var(--line)] rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
              {assets.map((asset, idx) => {
                const ev = evaluations.get(asset.id)!
                const color = DECISION_CHART_COLORS[idx % DECISION_CHART_COLORS.length]
                return (
                  <div key={asset.id} onMouseEnter={() => setHoveredId(asset.id)} onMouseLeave={() => setHoveredId(null)} className={`space-y-2 p-3 transition-colors ${hoveredId === asset.id ? 'bg-[var(--bg-hover)]' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} /><span className="truncate text-xs font-medium text-[var(--ink)]">{asset.title || asset.id}</span></span>
                      <span className="inline-flex shrink-0 items-center gap-1.5">
                        <span data-testid={`matrix-score-${asset.id}`} className="font-mono text-xs font-semibold tabular-nums text-[var(--ink)]">{ev.totalScore}</span>
                        <span className="rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]">{ev.verdictLabel}</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 @md:grid-cols-2">
                      {ev.criteria.map((c) => (
                        <label key={c.key} className="flex items-center gap-2 text-[11px] text-[var(--ink-2)]">
                          <span className="w-16 truncate">{c.label.replace(/\s*\([^)]*\)/g, '')}</span>
                          <input type="range" min={0} max={100} value={c.score} data-testid={`matrix-slider-${asset.id}-${c.key}`} aria-label={`${asset.title || asset.id} ${c.label}`} onChange={(e) => setCriterionScore(asset.id, evalModel, c.key, Number(e.target.value))} className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--signal)] touch-none" />
                          <span className="w-6 text-right font-mono text-[10px] tabular-nums text-[var(--ink)]">{c.score}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
              <DecisionRadarChart axes={radarAxes} series={radarSeries} hoveredSeriesId={hoveredId} onHoverSeries={setHoveredId} testIdPrefix="matrix-radar" />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <div className="flex min-w-0 items-center gap-2 text-[11px] text-[var(--ink-2)]">
            {onBack && <Button size="xs" variant="ghost" onClick={onBack}><ArrowLeft className="h-3.5 w-3.5" /><span>{isZh ? '重选' : 'Back'}</span></Button>}
            {champion && (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5 shrink-0 text-[var(--star)]" />
                <span className="truncate font-medium text-[var(--ink)]">{isZh ? `当前冠军：${champion.title || champion.id}` : `Leader: ${champion.title || champion.id}`}</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={readOnly || savingCanvas} loading={savingCanvas} data-testid="matrix-save-canvas" onClick={() => void handleSaveCanvas()}>
              {savedCanvas ? <Check className="h-3.5 w-3.5 text-[var(--ok)]" /> : <LayoutGrid className="h-3.5 w-3.5" />}
              <span>{savedCanvas ? (isZh ? '已存画布' : 'Saved') : isZh ? '决策板存入画布' : 'Save board'}</span>
            </Button>
            <Button size="sm" variant="secondary" data-testid="matrix-send-agent" onClick={handleSendToAgent}>
              <Sparkles className="h-3.5 w-3.5 text-[var(--signal)]" /><span>{isZh ? '发给 Agent 终审' : 'Final review'}</span>
            </Button>
            <Button size="sm" variant="primary" disabled={readOnly || promoting || !champion} loading={promoting} data-testid="matrix-promote-winner" onClick={() => void handlePromoteWinner()}>
              {promoted ? <Check className="h-3.5 w-3.5" /> : <Rocket className="h-3.5 w-3.5" />}
              <span>{promoted ? (isZh ? '已推进构建' : 'Promoted') : isZh ? '冠军推进至构建' : 'Promote winner'}</span>
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
