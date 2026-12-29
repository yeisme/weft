import { useEffect, useLayoutEffect, useRef } from 'react'
import { AlertTriangle, ChevronLeft, ChevronRight, ListOrdered } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { Say } from '../../components/page/Part'
import { Input } from '../../components/ui/Input'
import { useElementWidth } from '../../components/ui/useElementWidth'
import { useI18n } from '../../i18n'
import { objectRatio } from '../vault/objects/objectKind'
import { ObjectLook } from '../vault/objects/ObjectLook'
import { CompareFace } from './CompareFace'
import { standLevel, type PairwiseChoice, type PairwiseRankEntry, type PairwiseRankingResult, type PairwiseVote } from './decisionModels'

export interface Pair { aId: string; bId: string }
export const pairKey = (pair: Pair) => `${pair.aId}|${pair.bId}`
export const sameTwo = (vote: PairwiseVote, pair: Pair) => (vote.aId === pair.aId && vote.bId === pair.bId) || (vote.aId === pair.bId && vote.bId === pair.aId)
const MIRRORED: Record<PairwiseChoice, PairwiseChoice> = { 'strong-a': 'strong-b', 'lean-a': 'lean-b', tie: 'tie', 'lean-b': 'lean-a', 'strong-b': 'strong-a' }

/** The answer for two, told from the side they stand on now: kept comparisons come back in whatever order they are picked. */
export function voteFor(votes: readonly PairwiseVote[], pair: Pair): PairwiseVote | undefined {
  const vote = [...votes].reverse().find((each) => sameTwo(each, pair))
  if (!vote || vote.aId === pair.aId) return vote
  return { ...vote, aId: pair.aId, bId: pair.bId, choice: MIRRORED[vote.choice] ?? 'tie' }
}

/** The five answers, each in two halves so that a narrow screen breaks them between the two. */
const ANSWERS: ReadonlyArray<{ id: PairwiseChoice; zh: readonly [string, string]; en: readonly [string, string] }> = [
  { id: 'strong-a', zh: ['左边', '好很多'], en: ['Left ', 'by far'] },
  { id: 'lean-a', zh: ['左边', '好一点'], en: ['Left ', 'a little'] },
  { id: 'tie', zh: ['差不多', ''], en: ['About ', 'even'] },
  { id: 'lean-b', zh: ['右边', '好一点'], en: ['Right ', 'a little'] },
  { id: 'strong-b', zh: ['右边', '好很多'], en: ['Right ', 'by far'] },
]
const ARROWS: Readonly<Record<string, PairwiseChoice>> = { ArrowLeft: 'lean-a', ArrowRight: 'lean-b', ArrowDown: 'tie' }

/** A thing as large as it fits, whole: its box has its own proportions. */
function Whole({ asset, room, tallest }: { asset: AssetDTO; room: number; tallest: number }) {
  const width = Math.round(Math.min(room, tallest * objectRatio(asset)))
  return <div style={{ width, maxWidth: '100%' }}><ObjectLook asset={asset} room={width} tallest={tallest} className="weft-duel-thing" /></div>
}

interface ComparePairsProps {
  byId: ReadonlyMap<string, AssetDTO>
  pairs: readonly Pair[]
  votes: readonly PairwiseVote[]
  ranking: PairwiseRankingResult
  order: readonly PairwiseRankEntry[]
  /** Which pair is in front; `null` is the order that came of it. */
  at: number | null
  onAt: (at: number | null) => void
  /** Reasons written before an answer was given. */
  drafts: Readonly<Record<string, string>>
  onReason: (pair: Pair, words: string) => void
  /** Answers with all votes as they are now. */
  onVote: (pair: Pair, choice: PairwiseChoice) => readonly PairwiseVote[]
}

/** Two at a time, as large as they fit side by side, and one of five answers. When all are answered, the order. */
export function ComparePairs({ byId, pairs, votes, ranking, order, at, onAt, drafts, onReason, onVote }: ComparePairsProps) {
  const zh = useI18n().locale === 'zh-CN'
  const home = useRef<HTMLDivElement>(null)
  const [measure, width] = useElementWidth<HTMLDivElement>()
  const answered = ranking.completedPairs >= pairs.length
  const pair = at === null ? undefined : pairs[at]

  // The keys answer at once, and again after a view went away from under the focus.
  useEffect(() => { home.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => {
    const now = document.activeElement
    if (now === document.body || (now instanceof HTMLButtonElement && now.disabled)) home.current?.focus({ preventScroll: true })
  }, [at])

  const answer = (choice: PairwiseChoice) => {
    if (at === null || !pair) return
    // Somebody going through them again steps on one by one; the last open answer shows the order.
    const again = pairs.every((each) => voteFor(votes, each))
    const now = onVote(pair, choice)
    const open = (i: number) => !voteFor(now, pairs[i])
    const all = pairs.map((_, i) => i)
    const next = all.slice(at + 1).find(open) ?? all.find(open)
    onAt(next ?? (again && at + 1 < pairs.length ? at + 1 : null))
  }
  // Heard before the page behind hears it, wherever the focus is in the window: there the digits give stars.
  useLayoutEffect(() => {
    if (!pair) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.target instanceof Element) {
        const own = home.current?.closest('[role="dialog"]') ?? home.current
        if (e.target !== document.body && !own?.contains(e.target)) return
        if (e.target.closest('input, textarea, [contenteditable="true"], [role="listbox"], [role="menu"]')) return
      }
      const choice = ARROWS[e.key] ?? ANSWERS[Number(e.key) - 1]?.id
      if (!choice) return
      e.preventDefault()
      e.stopPropagation()
      answer(choice)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const title = (id: string) => byId.get(id)?.title || id
  const vote = pair && voteFor(votes, pair)
  const better = vote && (vote.choice.endsWith('-a') ? 0 : vote.choice.endsWith('-b') ? 1 : -1)
  const room = Math.max(120, (width - 24) / 2)
  const tallest = Math.round(Math.min(420, Math.max(160, (typeof window === 'undefined' ? 800 : window.innerHeight) * 0.36)))
  const cycle = ranking.cycles[0]?.ids
  const tally = ({ wins, ties, losses }: PairwiseRankEntry) => (zh ? `${wins} 胜 ${ties} 平 ${losses} 负` : `${wins} won, ${ties} even, ${losses} lost`)
  // Those the answers do not tell apart share a number.
  const place = (i: number) => order.findIndex((entry) => standLevel(entry, order[i])) + 1

  return (
    <div ref={home} tabIndex={-1} className="weft-duel-home">
      <div ref={measure}>
        {pair ? (
          <>
            <div className="weft-duel-where">
              <p aria-live="polite">{zh ? `第 ${at! + 1} 组，共 ${pairs.length} 组` : `Pair ${at! + 1} of ${pairs.length}`}</p>
              {answered && <button type="button" className="weft-tool" data-testid="pk-show-order" onClick={() => onAt(null)}><ListOrdered size={15} strokeWidth={1.8} aria-hidden="true" /><span>{zh ? '看结果' : 'See the order'}</span></button>}
              {pairs.length > 1 && (
                <>
                  <button type="button" className="weft-icon-btn" data-size="sm" data-testid="pk-prev-pair" aria-label={zh ? '上一组' : 'Previous pair'} disabled={at === 0} onClick={() => onAt(at! - 1)}><ChevronLeft size={16} /></button>
                  <button type="button" className="weft-icon-btn" data-size="sm" data-testid="pk-next-pair" aria-label={zh ? '下一组' : 'Next pair'} disabled={at === pairs.length - 1} onClick={() => onAt(at! + 1)}><ChevronRight size={16} /></button>
                </>
              )}
            </div>
            <div className="weft-duel">
              {[pair.aId, pair.bId].map((id, side) => (
                <figure key={id} data-testid={side ? 'pk-card-b' : 'pk-card-a'} data-wins={better === side || undefined}>
                  {byId.get(id) && <Whole asset={byId.get(id)!} room={room} tallest={tallest} />}
                  <figcaption title={title(id)}>{title(id)}</figcaption>
                </figure>
              ))}
            </div>
            <Input className="weft-duel-why" data-testid="pk-rationale-input" aria-label={zh ? '理由' : 'Reason'} placeholder={zh ? '写一句理由（可以不写）' : 'A reason in one line, if you like'}
              value={vote ? vote.rationale ?? '' : drafts[pairKey(pair)] ?? ''} onChange={(e) => onReason(pair, e.target.value)} />
            <div className="weft-answers" role="group" aria-label={zh ? '哪个好' : 'Which is better'}>
              {ANSWERS.map((option, i) => {
                const [head, tail] = zh ? option.zh : option.en
                return (
                  <button key={option.id} type="button" data-testid={`pk-vote-${option.id}`} aria-keyshortcuts={String(i + 1)} aria-pressed={vote?.choice === option.id} onClick={() => answer(option.id)}>
                    <span>{head}</span>{tail && <span>{tail}</span>}
                  </button>
                )
              })}
            </div>
            <p className="weft-duel-keys">{zh ? '也可以按 1 到 5，或用 ← → 选一边，↓ 表示差不多。' : 'Or press 1 to 5, ← or → for a side, ↓ for even.'}</p>
          </>
        ) : (
          <div className="weft-order" data-testid="pk-leaderboard">
            {ranking.hasInconsistency && (
              <Say tone="warn" role="status" testId="pk-consistency-warning" icon={<AlertTriangle size={15} aria-hidden="true" />}>
                <span>
                  {cycle
                    ? zh
                      ? `几次回答绕成了圈：${cycle.map(title).join(' 胜过 ')} 胜过 ${title(cycle[0])}。可以回去改一改。`
                      : `The answers go round in a circle: ${[...cycle, cycle[0]].map(title).join(' over ')}. You may want to change one.`
                    : zh ? '几次回答的轻重对不太上，想更准可以回去改。' : 'The answers disagree on how much better. Go over them again if you want to be surer.'}
                </span>
              </Say>
            )}
            <ol>
              {order.map((entry, i) => {
                const asset = byId.get(entry.id)
                if (!asset) return null
                return i === 0 ? (
                  <li key={entry.id} className="weft-order-first">
                    <Whole asset={asset} room={Math.min(width, 420)} tallest={tallest} />
                    <div>
                      <small>{order.length > 1 && standLevel(entry, order[1]) ? (zh ? '并列第 1' : 'Joint first') : zh ? '第 1' : 'First'}</small>
                      <b>{title(entry.id)}</b>
                      <p>{tally(entry)}</p>
                    </div>
                  </li>
                ) : (
                  <li key={entry.id} className="weft-line" data-still="">
                    <span className="weft-order-no">{place(i)}</span>
                    <CompareFace asset={asset} />
                    <span className="weft-line-words"><b>{title(entry.id)}</b></span>
                    <span className="weft-line-facts">{tally(entry)}</span>
                  </li>
                )
              })}
            </ol>
            <button type="button" className="weft-tool -ml-3" data-testid="pk-review" onClick={() => onAt(0)}><ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" /><span>{zh ? '回头看每一组' : 'Go through the pairs again'}</span></button>
          </div>
        )}
      </div>
    </div>
  )
}
