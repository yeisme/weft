import { useState } from 'react'
import { BookMarked, CalendarClock, Check, ChevronRight, FolderPlus, NotebookPen, Tag, X } from 'lucide-react'
import type { ResearchRun, ResearchSuggestion } from '../../../api/endpoints/researchRuns'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { applyWords, noticeWords, sourceName, spent } from './researchWords'
import { useResearchActions } from './useResearchActions'
import './research.css'

const ICON: Record<ResearchSuggestion['kind'], typeof Tag> = { tags: Tag, folder: FolderPlus, note: NotebookPen, save_page: BookMarked, watch: CalendarClock }

/** What came out: the answer first, each point with its sources, then what is missing and what could follow. */
export function ResearchReport({ run, onAsk }: { run: ResearchRun; onAsk?: (words: string) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [lit, setLit] = useState<number>()
  const report = run.report
  if (!report) return null
  const show = (n: number) => {
    setSourcesOpen(true)
    setLit(n)
    requestAnimationFrame(() => document.getElementById(`source-${run.id}-${n}`)?.focus())
  }
  const read = run.sources.filter((source) => source.status === 'ok')
  // Links that were pasted and could not be read are already among the gaps, with the reason.
  const missed = run.sources.filter((source) => source.status !== 'ok' && source.from !== 'given')
  const names = new Map(run.sources.map((source) => [source.n, sourceName(source)]))
  return (
    <div className="research-report" data-testid="research-report">
      <h4>{report.headline}</h4>
      {report.points.length > 0 && (
        <ol className="research-points">
          {report.points.map((point, i) => (
            <li key={i}>
              {point.text}
              {point.inferred && <i>{zh ? '推测' : 'inferred'}</i>}
              {point.sources.map((n) => (
                <button key={n} type="button" title={names.get(n)} aria-label={zh ? `出处 ${n}：${names.get(n) ?? ''}` : `Source ${n}: ${names.get(n) ?? ''}`} onClick={() => show(n)}>{n}</button>
              ))}
            </li>
          ))}
        </ol>
      )}
      {report.related.length > 0 && (
        <section>
          <h5>{zh ? '和你库里的这些有关' : 'Related in your library'}</h5>
          <ul className="research-related">
            {report.related.map((item) => (
              <li key={item.asset_id}>
                <button type="button" onClick={() => useUIStore.getState().setSelectedAssetId(item.asset_id)}><b>{item.title}</b><span>{item.why}</span></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(report.gaps.length > 0 || missed.length > 0) && (
        <section>
          <h5>{zh ? '没查到的' : 'Not found out'}</h5>
          <ul className="research-gaps">
            {report.gaps.map((gap, i) => <li key={i}>{gap}</li>)}
            {missed.map((source) => <li key={source.n}>{sourceName(source)}<span>{noticeWords(source.status, zh)}</span></li>)}
          </ul>
        </section>
      )}
      {report.next.length > 0 && (
        <section>
          <h5>{zh ? '接着可以' : 'What could follow'}</h5>
          <ul className="research-next">
            {report.next.map((words, i) => (
              <li key={i}>{onAsk && report.by === 'agent' ? <button type="button" onClick={() => onAsk(words)}><span>{words}</span><ChevronRight size={14} /></button> : words}</li>
            ))}
          </ul>
        </section>
      )}
      <ResearchSuggestions run={run} />
      {read.length > 0 && (
        <section>
          <button type="button" className="research-fold" aria-expanded={sourcesOpen} onClick={() => setSourcesOpen(!sourcesOpen)}>
            <ChevronRight size={14} />{zh ? `${read.length} 个出处` : `${read.length} sources`}
          </button>
          {sourcesOpen && (
            <ol className="research-sources">
              {read.map((source) => (
                <li key={source.n} data-lit={lit === source.n || undefined}>
                  <a id={`source-${run.id}-${source.n}`} href={source.url} target="_blank" rel="noreferrer noopener">
                    <b>{source.n}</b><span>{sourceName(source)}</span><em>{source.site}</em>
                  </a>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      <p className="research-spent">{spent(run, zh)}</p>
    </div>
  )
}

/** Nothing in the library changes by itself. Each of these waits for a click, and one undo takes it back. */
export function ResearchSuggestions({ run }: { run: ResearchRun }) {
  const zh = useI18n().locale === 'zh-CN'
  const readonly = useUIStore((s) => s.daemonReadonly)
  const { apply, dismiss } = useResearchActions(run)
  const open = run.suggestions.filter((item) => item.state !== 'dismissed')
  if (open.length === 0) return null
  const left = open.filter((item) => item.state === 'open')
  const busy = apply.isPending || dismiss.isPending
  return (
    <section>
      <h5>{zh ? '要不要顺手整理' : 'Tidy up while at it?'}</h5>
      <ul className="research-suggestions">
        {open.map((item) => {
          const Icon = ICON[item.kind]
          const done = item.state === 'applied'
          return (
            <li key={item.id} data-done={done || undefined}>
              <Icon size={16} />
              <span><b>{item.title}</b>{item.detail && <em>{item.detail}</em>}</span>
              {done ? <i><Check size={14} />{zh ? '好了' : 'Done'}</i> : (
                <>
                  <button type="button" className="weft-chip" disabled={busy || readonly} onClick={() => apply.mutate([item.id])}>{applyWords(item.kind, zh)}</button>
                  <button type="button" className="weft-icon-btn" data-size="sm" disabled={busy || readonly} aria-label={zh ? `不用：${item.title}` : `Dismiss: ${item.title}`} title={zh ? '不用' : 'Dismiss'} onClick={() => dismiss.mutate([item.id])}><X size={14} /></button>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {left.length > 1 && (
        <button type="button" className="research-all" disabled={busy || readonly} onClick={() => apply.mutate(left.map((item) => item.id))}>
          {zh ? `这 ${left.length} 项都要` : `Apply all ${left.length}`}
        </button>
      )}
    </section>
  )
}
