import { useState } from 'react'
import { BookOpen, Check, ChevronDown, Eye, RotateCcw, Search, Sparkle, Square, TriangleAlert } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import { useI18nStore } from '../../../i18n'
import { clock, type RunBranch, type RunTree, type StepKind } from './runTree'
import './runTree.css'

const ICONS: Record<StepKind, typeof Search> = { search: Search, read: BookOpen, look: Eye, think: Sparkle }
/** Distance between two threads, and where the knot of a branch sits. */
const LANE = 7
const KNOT = 46

const lane = (i: number, count: number) => 12 + (i - (count - 1) / 2) * LANE + LANE

export interface RunTreeCardProps {
  run: RunTree
  onStop?: () => void
  onAgain?: () => void
}

/**
 * One request, several agents, one card. Every branch is a thread: they part at the question, run side by side with their
 * own clock and their own trouble, and are woven together in the answer.
 */
export function RunTreeCard({ run, onStop, onAgain }: RunTreeCardProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const [lit, setLit] = useState<number>()
  const count = run.branches.length
  const active = run.branches.filter((b) => b.state === 'running' || b.state === 'retrying').length
  const live = run.phase === 'splitting' || run.phase === 'running' || run.phase === 'merging'
  const status = run.phase === 'splitting' ? (zh ? '分工中' : 'Splitting')
    : run.phase === 'running' ? (zh ? `${active} 个在跑` : `${active} running`)
    : run.phase === 'merging' ? (zh ? '汇总中' : 'Putting it together')
    : run.phase === 'done' ? (zh ? '完成' : 'Done') : (zh ? '已停止' : 'Stopped')
  const show = (n: number) => { const id = run.branches[n - 1]?.id; if (id) { setOpened((o) => ({ ...o, [id]: true })); document.getElementById(`run-branch-${id}`)?.focus() } }

  return (
    <article className="run-card" data-phase={run.phase} aria-label={run.question}>
      <header>
        <h2>{run.question}</h2>
        <p role="status" data-live={live || undefined}>{status}</p>
      </header>
      <div className="run-split">
        <Threads count={count} shape="part" branches={run.branches} lit={lit} />
        <span>{zh ? `拆成 ${count} 份，同时做` : `Split into ${count} parts, done side by side`}</span>
      </div>
      <ol>
        {run.branches.map((branch, i) => (
          <Branch key={branch.id} branch={branch} index={i} branches={run.branches} lit={lit} zh={zh}
            open={opened[branch.id] ?? (branch.state !== 'done' && branch.state !== 'waiting')}
            onToggle={(open) => setOpened((o) => ({ ...o, [branch.id]: open }))} onLight={(on) => setLit(on ? i + 1 : undefined)} />
        ))}
      </ol>
      <div className="run-answer" data-empty={run.answer.length === 0 || undefined}>
        <Threads count={count} shape="join" branches={run.branches} lit={lit} woven={run.phase === 'done'} />
        <p aria-live="polite" aria-busy={run.phase === 'merging'}>
          {run.answer.length === 0 ? <span className="run-quiet">{run.phase === 'stopped' ? (zh ? '停下了，没有汇总。' : 'Stopped before an answer.') : zh ? '等三份都交回来' : 'Waiting for every part'}</span>
            : run.answer.map((part, i) => (
              <span key={i}>{part.text}
                {part.ref && (
                  <button type="button" className="run-ref" style={{ '--thread': `var(--thread-${part.ref})` } as React.CSSProperties}
                    aria-label={zh ? `依据：第 ${part.ref} 份` : `Based on part ${part.ref}`} onClick={() => show(part.ref!)}
                    onPointerEnter={() => setLit(part.ref)} onPointerLeave={() => setLit(undefined)} onFocus={() => setLit(part.ref)} onBlur={() => setLit(undefined)}>{part.ref}</button>
                )}
              </span>
            ))}
        </p>
      </div>
      <footer>
        <span>{zh ? '用时' : 'Time'} <b>{clock(run.spent)}</b></span>
        <span>{zh ? '来源' : 'Sources'} <b>{run.sources}</b></span>
        <span>{zh ? '用量' : 'Tokens'} <b>{run.tokens === undefined ? (zh ? '未提供' : 'not reported') : `${(run.tokens / 1000).toFixed(1)}k`}</b></span>
        {live
          ? <button type="button" onClick={onStop}><Square className="h-3 w-3 fill-current" />{zh ? '停止' : 'Stop'}</button>
          : <button type="button" onClick={onAgain}><RotateCcw className="h-3.5 w-3.5" />{zh ? '再跑一次' : 'Run again'}</button>}
      </footer>
    </article>
  )
}

interface BranchProps {
  branch: RunBranch
  index: number
  branches: RunBranch[]
  lit?: number
  zh: boolean
  open: boolean
  onToggle: (open: boolean) => void
  onLight: (on: boolean) => void
}

function Branch({ branch, index, branches, lit, zh, open, onToggle, onLight }: BranchProps) {
  const last = branch.steps[branch.steps.length - 1]
  const trouble = branch.state === 'retrying' || branch.state === 'failed'
  return (
    <li data-state={branch.state} data-lit={lit === index + 1 || undefined} style={{ '--thread': `var(--thread-${index + 1})` } as React.CSSProperties}>
      <Threads count={branches.length} shape="knot" index={index} branches={branches} lit={lit} />
      <div className="run-branch">
        <button type="button" id={`run-branch-${branch.id}`} aria-expanded={open} onClick={() => onToggle(!open)}
          onPointerEnter={() => onLight(true)} onPointerLeave={() => onLight(false)}>
          <b>{branch.title}</b>
          <i>{branch.agent}</i>
          <time>{clock(branch.spent)}</time>
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        {!open && <p className="run-line">{branch.result ?? last?.text ?? (zh ? '等待开始' : 'Waiting')}</p>}
        {open && (
          <ul>
            {branch.steps.map((step, i) => {
              const Icon = ICONS[step.kind]
              const now = branch.state === 'running' && i === branch.steps.length - 1
              return (
                <li key={step.text} data-now={now || undefined}>
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{step.text}</span>
                  {step.assets && step.assets.length > 0 && <span className="run-seen">{step.assets.map((id) => <img key={id} src={resolveAssetMediaUrl(id, 'thumb256')} alt="" loading="lazy" />)}</span>}
                </li>
              )
            })}
            {branch.result && <li className="run-result"><Check className="h-3.5 w-3.5" aria-hidden="true" /><span>{branch.result}</span></li>}
          </ul>
        )}
        {branch.note && (open || trouble) && <p className="run-note" data-trouble={trouble || undefined}>{trouble && <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />}{branch.note}</p>}
      </div>
    </li>
  )
}

/** The threads beside a row. `part`: one becomes many. `knot`: this branch ties its knot. `join`: many become one. */
function Threads({ count, shape, index = -1, branches, lit, woven }: { count: number; shape: 'part' | 'knot' | 'join'; index?: number; branches: RunBranch[]; lit?: number; woven?: boolean }) {
  const middle = lane((count - 1) / 2, count)
  return (
    <svg className="run-threads" aria-hidden="true">
      {branches.map((branch, i) => {
        const x = lane(i, count)
        const style = { '--thread': `var(--thread-${i + 1})` } as React.CSSProperties
        // Below its knot a thread is only there once the branch has handed in its part.
        const after = branch.state === 'done' ? 'done' : 'waiting'
        const flow = { 'data-flow': shape === 'join' || (shape === 'knot' && i < index) ? after : branch.state, 'data-dim': lit !== undefined && lit !== i + 1 ? '' : undefined, style }
        if (shape === 'part') return <path key={i} {...flow} d={`M ${middle} 4 C ${middle} 20 ${x} 16 ${x} 34`} />
        if (shape === 'join') return <path key={i} {...flow} d={`M ${x} 0 C ${x} 14 ${middle} 10 ${middle} 25`} />
        if (i !== index) return <line key={i} {...flow} x1={x} y1="0" x2={x} y2="100%" />
        return (
          <g key={i}>
            <path {...flow} d={`M ${x} 0 C ${x} 14 ${KNOT} 6 ${KNOT} 21`} />
            <g {...flow} data-flow={after}>
              <path d={`M ${KNOT} 21 C ${KNOT} 36 ${x} 28 ${x} 44`} />
              <line x1={x} y1="44" x2={x} y2="100%" />
            </g>
            <circle {...flow} cx={KNOT} cy="21" r="5.5" />
          </g>
        )
      })}
      {shape === 'part' && <circle className="run-node" cx={middle} cy="5" r="4" />}
      {shape === 'join' && <Weave x={middle - 9} y={25} woven={woven} />}
    </svg>
  )
}

/** Three threads over and under three others: the sign that the parts have become one. */
function Weave({ x, y, woven }: { x: number; y: number; woven?: boolean }) {
  return (
    <g className="run-weave" data-woven={woven || undefined} transform={`translate(${x} ${y})`}>
      <rect width="18" height="18" rx="4.5" />
      {[0, 1, 2].map((r) => [0, 1, 2].map((c) => ((r + c) % 2
        ? <line key={`${r}${c}`} x1={2.6 + c * 4.6} x2={6.4 + c * 4.6} y1={4.5 + r * 4.5} y2={4.5 + r * 4.5} />
        : <line key={`${r}${c}`} x1={4.5 + c * 4.5} x2={4.5 + c * 4.5} y1={2.6 + r * 4.6} y2={6.4 + r * 4.6} style={{ '--thread': `var(--thread-${c + 1})` } as React.CSSProperties} data-warp="" />)))}
    </g>
  )
}
