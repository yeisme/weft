import { useEffect, useState } from 'react'
import { Check, ChevronRight, CircleAlert, CornerDownRight, Link2, Loader, MessageCircle, Search, SkipForward } from 'lucide-react'
import { isResearchOpen, type ResearchRun, type ResearchStep } from '../../../api/endpoints/researchRuns'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { ResearchReport } from './ResearchReport'
import { noticeWords } from './researchWords'
import { useResearchActions } from './useResearchActions'
import './research.css'

const TAIL = 4

function StepMark({ step }: { step: ResearchStep }) {
  if (step.status === 'running') return <Loader size={14} className="research-spin" />
  if (step.status === 'failed') return <CircleAlert size={14} />
  if (step.status === 'skipped') return <SkipForward size={14} />
  if (step.kind === 'say') return <MessageCircle size={14} />
  if (step.kind === 'steer') return <CornerDownRight size={14} />
  if (step.kind === 'search') return <Search size={14} />
  return <Check size={14} />
}

/**
 * One research run: what it is doing while it runs, the report when it is done. `plain` is the form under the link itself,
 * which needs no list of links and no ground of its own.
 */
export function ResearchCard({ run, onAsk, plain = false }: { run: ResearchRun; onAsk?: (words: string) => void; plain?: boolean }) {
  const zh = useI18n().locale === 'zh-CN'
  const readonly = useUIStore((s) => s.daemonReadonly)
  const { again, seen } = useResearchActions(run)
  const live = isResearchOpen(run.status)
  const [all, setAll] = useState(false)
  const unread = !live && !run.read
  const markSeen = seen.mutate
  useEffect(() => { if (unread) markSeen() }, [unread, markSeen])

  const steps = all ? run.steps : live ? run.steps.slice(-TAIL) : []
  const hidden = run.steps.length - steps.length
  const broken = run.status === 'failed' || run.status === 'interrupted' || run.status === 'cancelled'
  const how = run.steps.length > 0 && (
    <div className="research-steps">
      {hidden > 0 && (
        <button type="button" className="research-fold" aria-expanded={all} onClick={() => setAll(true)}>
          <ChevronRight size={14} />{live ? (zh ? `前面还有 ${hidden} 步` : `${hidden} earlier steps`) : zh ? `怎么查的 · ${run.steps.length} 步` : `How it went · ${run.steps.length} steps`}
        </button>
      )}
      {all && <button type="button" className="research-fold" aria-expanded onClick={() => setAll(false)}><ChevronRight size={14} />{zh ? '收起过程' : 'Hide the steps'}</button>}
      {steps.length > 0 && (
        <ol>
          {steps.map((step) => (
            <li key={step.id} data-kind={step.kind} data-status={step.status}>
              <StepMark step={step} /><span>{step.label}{step.note && <em>{step.note}</em>}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
  return (
    <article className="research-card" data-plain={plain || undefined} data-status={run.status} data-testid="research-card" aria-busy={live}>
      {!plain && <ul className="research-links">
        {run.links.map((link) => (
          <li key={link.url} data-status={link.status}>
            {link.icon ? <img src={link.icon} alt="" /> : <Link2 size={16} />}
            <a href={link.url} target="_blank" rel="noreferrer noopener" title={link.url}><b>{link.title || link.host}</b><span>{link.title ? link.host : ''}</span></a>
            {link.status === 'reading' && <Loader size={14} className="research-spin" />}
            {link.status === 'failed' && <em>{noticeWords(link.notice, zh)}</em>}
            {link.asset_id && <button type="button" className="weft-tool" onClick={() => useUIStore.getState().setSelectedAssetId(link.asset_id!)}>{zh ? '已存进库' : 'In library'}</button>}
          </li>
        ))}
      </ul>}
      {!(plain && !live) && how}
      <ResearchReport run={run} onAsk={onAsk} />
      {plain && !live && how}
      {broken && (
        <p className="research-broken" role="status">
          <span>
            {run.error || (run.status === 'interrupted'
              ? (zh ? '中途被打断了，读过的都还在。' : 'It was interrupted. What was read is still here.')
              : run.status === 'cancelled' ? (zh ? '按你的意思停下了，读过的都还在。' : 'Stopped as you asked. What was read is still here.')
                : zh ? '没查成。' : 'It did not work out.')}
          </span>
          <button type="button" className="weft-chip" disabled={readonly || again.isPending} onClick={() => again.mutate()}>
            {run.status === 'failed' ? (zh ? '再试一次' : 'Try again') : zh ? '接着查' : 'Carry on'}
          </button>
        </p>
      )}
    </article>
  )
}
