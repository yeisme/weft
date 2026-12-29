import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, LayoutGrid, Sparkles } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { isWeftAPIError } from '../../api/client'
import { createProject } from '../../api/endpoints/projects'
import { getAsset, patchAsset } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { Kinds } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { decisionOverrideKey, useDecisionStore } from '../../state/decisionStore'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { ComparePairs, pairKey, sameTwo, voteFor, type Pair } from './ComparePairs'
import { CompareScores } from './CompareScores'
import {
  buildDecisionMatrixMarkdown, buildMatrixFinalReviewPrompt, computePairwiseRanking, deriveRatingFromScore,
  evaluateAssetDecision, evaluateWithOverrides, generatePairwisePairs, orderByAnswers, setActiveDecisionLens, standLevel, useDecisionModelSync,
  type DecisionEvaluation, type DecisionWeightPreset, type PairwiseChoice, type PairwiseVote,
} from './decisionModels'
import './compare.css'

interface DecisionMatrixProps { assets: readonly AssetDTO[]; onClose: () => void; onBack?: () => void }

/** Choosing between things that are already picked: two at a time, or by points. At the foot, what to do with the one. */
export function DecisionMatrix({ assets, onClose, onBack }: DecisionMatrixProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const navigate = useNavigate()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const { evalModel, setEvalModel } = useDecisionModelSync()

  const overrides = useDecisionStore((s) => s.overrides)
  const setCriterionScore = useDecisionStore((s) => s.setCriterionScore)
  const setWeightPreset = useDecisionStore((s) => s.setWeightPreset)
  const savePkSession = useDecisionStore((s) => s.savePkSession)

  const ids = assets.map((a) => a.id).join('\n')
  const candidateIds = useMemo(() => ids.split('\n'), [ids])
  const pairs = useMemo(() => generatePairwisePairs(candidateIds), [candidateIds])
  const byId = new Map(assets.map((a) => [a.id, a]))

  const [way, setWay] = useState<'pk' | 'matrix'>('pk')
  const [session] = useState(() => useDecisionStore.getState().getLatestPkSessionForAssets(candidateIds))
  const [sessionId, setSessionId] = useState(session?.id)
  const [votes, setVotes] = useState<PairwiseVote[]>(session?.votes ?? [])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [at, setAt] = useState<number | null>(() => {
    const open = pairs.findIndex((pair) => !voteFor(session?.votes ?? [], pair))
    return open < 0 ? null : open
  })
  const [making, setMaking] = useState(false)
  const [savingCanvas, setSavingCanvas] = useState(false)
  const [savedCanvas, setSavedCanvas] = useState(false)

  const evaluations = new Map<string, DecisionEvaluation>(assets.map((asset) => [
    asset.id,
    evaluateWithOverrides(evaluateAssetDecision(asset, evalModel, locale), overrides[decisionOverrideKey(asset.id, evalModel)], locale),
  ]))
  const presets = new Set(candidateIds.map((id) => overrides[decisionOverrideKey(id, evalModel)]?.preset ?? 'balanced'))
  const preset: DecisionWeightPreset | '' = presets.size === 1 ? [...presets][0] : ''

  const ranking = computePairwiseRanking(candidateIds, votes)
  const points = (id: string) => evaluations.get(id)?.totalScore ?? 0
  const order = orderByAnswers(ranking.rankings, points)
  // Who stands at the front: by the answers, and before there are any, by points.
  const championId = (ranking.completedPairs > 0 ? order[0]?.id : [...candidateIds].sort((a, b) => points(b) - points(a))[0]) ?? ''
  const champion = byId.get(championId) ?? assets[0]
  const lead = ranking.completedPairs === 0 ? (zh ? '按打分最高的是' : 'Most points')
    : order.length > 1 && standLevel(order[0], order[1]) ? (zh ? '比下来打平了，打分高的是' : 'Even so far, more points')
      : ranking.completedPairs >= pairs.length ? (zh ? '选出来的是' : 'Your pick') : zh ? '现在靠前的是' : 'Ahead so far'

  const keep = (next: PairwiseVote[]) => {
    setVotes(next)
    setSavedCanvas(false)
    const saved = savePkSession({ id: sessionId, assetIds: candidateIds, modelId: evalModel, votes: next, winnerId: computePairwiseRanking(candidateIds, next).rankings[0]?.id })
    setSessionId(saved.id)
  }
  const withVote = (pair: Pair, choice: PairwiseChoice, rationale: string | undefined) =>
    [...votes.filter((v) => !sameTwo(v, pair)), { aId: pair.aId, bId: pair.bId, choice, rationale }]
  const vote = (pair: Pair, choice: PairwiseChoice) => {
    const next = withVote(pair, choice, voteFor(votes, pair)?.rationale ?? drafts[pairKey(pair)])
    keep(next)
    return next
  }
  /** A reason alone is no answer: it waits for one, or goes to the one that was given. */
  const reason = (pair: Pair, words: string) => {
    const given = voteFor(votes, pair)
    if (given) keep(withVote(pair, given.choice, words))
    else setDrafts((before) => ({ ...before, [pairKey(pair)]: words }))
  }

  const makeDocument = async () => {
    if (!champion || readOnly || making) return
    setMaking(true)
    try {
      const req = { stage: 'building' as const, rating: deriveRatingFromScore(evaluations.get(champion.id)?.totalScore ?? 80) }
      try { await patchAsset(champion.id, req, champion.etag) } catch (err) {
        if (isWeftAPIError(err) && (err.status === 409 || err.status === 412)) {
          const fresh = await getAsset(champion.id)
          await patchAsset(champion.id, req, fresh.etag ?? err.currentETag)
        } else throw err
      }
      for (const qk of [queryKeys.vaultAssetsAll, queryKeys.vaultAsset(champion.id), queryKeys.vaultFacets]) void qc.invalidateQueries({ queryKey: qk })
      const title = champion.title || champion.id
      const project = await createProject({
        title,
        stage: 'building',
        markdown_doc: `# ${title}\n\n@[${title.replace(/[\r\n[\]]+/g, ' ').trim()}](weft://asset/${champion.id})\n`,
        asset_ids: [champion.id],
      })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      navigate(buildBuildUrl(project.id))
      onClose()
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    finally { setMaking(false) }
  }

  const saveCanvas = async () => {
    if (readOnly || savingCanvas) return
    setSavingCanvas(true)
    try {
      await saveMarkdownNoteToCanvas({
        qc, markdown: buildDecisionMatrixMarkdown(assets, evaluations, ranking, votes, evalModel, locale),
        fallbackTitle: zh ? '比一比' : 'Comparison',
        undoLabel: (title) => (zh ? `放到画布：${title}` : `Placed on the canvas: ${title}`),
      })
      setSavedCanvas(true)
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    finally { setSavingCanvas(false) }
  }

  const askAgent = () => {
    setActiveDecisionLens(evalModel)
    const ui = useUIStore.getState()
    ui.setAgentContextPrompt(buildMatrixFinalReviewPrompt(assets, evaluations, ranking, votes, evalModel, locale))
    ui.revealAiDrawer('thread')
    onClose()
  }

  return (
    <div data-testid="decision-matrix-modal" className="weft-judging">
      <div className="weft-judging-ways">
        <Kinds label={zh ? '怎么比' : 'How to compare'} value={way} onChange={setWay} options={[
          { value: 'pk', label: zh ? '两个两个比' : 'Two at a time', testId: 'matrix-tab-pk' },
          { value: 'matrix', label: zh ? '打分' : 'By points', testId: 'matrix-tab-matrix' },
        ]} />
      </div>

      {way === 'pk' ? (
        <ComparePairs byId={byId} pairs={pairs} votes={votes} ranking={ranking} order={order} at={at} onAt={setAt} drafts={drafts} onReason={reason} onVote={vote} />
      ) : (
        <CompareScores assets={assets} evaluations={evaluations} model={evalModel} onModel={setEvalModel} preset={preset}
          onPreset={(next) => { for (const id of candidateIds) setWeightPreset(id, evalModel, next) }}
          onScore={(assetId, criterion, score) => setCriterionScore(assetId, evalModel, criterion, score)} />
      )}

      <footer className="weft-compare-foot" data-judging="">
        {onBack && <button type="button" className="weft-tool -ml-3" onClick={onBack}><ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" /><span>{zh ? '重新挑' : 'Pick again'}</span></button>}
        <p>{champion && <>{lead}<b data-testid="matrix-winner">{champion.title || champion.id}</b></>}</p>
        <button type="button" className="weft-tool" data-testid="matrix-save-canvas" disabled={readOnly || savingCanvas} onClick={() => void saveCanvas()}>
          {savedCanvas ? <Check size={15} /> : <LayoutGrid size={15} strokeWidth={1.8} aria-hidden="true" />}<span>{savedCanvas ? (zh ? '放好了' : 'Placed') : zh ? '放到画布' : 'Place on the canvas'}</span>
        </button>
        <button type="button" className="weft-tool" data-testid="matrix-send-agent" onClick={askAgent}><Sparkles size={15} strokeWidth={1.8} aria-hidden="true" /><span>{zh ? '问问 Agent' : 'Ask the Agent'}</span></button>
        <Button variant="primary" disabled={readOnly || !champion} loading={making} data-testid="matrix-promote-winner" onClick={() => void makeDocument()}>{zh ? '用这个做文档' : 'Make a document of it'}</Button>
      </footer>
    </div>
  )
}
