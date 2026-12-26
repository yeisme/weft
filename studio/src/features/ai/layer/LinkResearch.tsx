import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { isResearchOpen, steerResearchRun, type ResearchRun } from '../../../api/endpoints/researchRuns'
import type { AssetDTO } from '../../../api/types.gen'
import { formatActionError } from '../../../api/errorMessage'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { AgentFigure } from './AgentFigure'
import { ago, researchNow } from './agentNow'
import { ResearchCard } from './ResearchCard'
import { useAssetResearch, rememberRun } from './useResearchRuns'
import { useResearchActions } from './useResearchActions'
import { openResearch, useStartResearch } from './useStartResearch'
import { useQueryClient } from '@tanstack/react-query'

/**
 * Under a saved link: what the Agent found out about it. While it reads, a word changes its direction; afterwards the
 * report stays here, and the next question starts from it. `heading` stands where the title would be.
 */
export function LinkResearch({ asset, readOnly = false, heading }: { asset: AssetDTO; readOnly?: boolean; heading?: ReactNode }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { data, isError, refetch } = useAssetResearch(asset.id)
  const [picked, setPicked] = useState<string>()
  if (!asset.source_url) return null
  const runs = data?.items ?? []
  const run = runs.find((item) => item.id === picked) ?? runs[0]
  const older = runs.filter((item) => item !== run)
  return (
    <section className="link-research" data-testid="link-research">
      <header>
        {heading ?? <h3>{zh ? '调研' : 'Research'}</h3>}
        {run?.session_id && <button type="button" className="weft-tool" onClick={() => openResearch(run)}>{zh ? '看对话' : 'Conversation'}</button>}
      </header>
      {isError ? (
        <p className="link-research-quiet">{t('ai.dataUnavailable')} <button type="button" onClick={() => void refetch()}>{t('ai.retryData')}</button></p>
      ) : !run ? (
        <p className="link-research-quiet">{zh ? '还没读过这一页。让 Agent 读它和它指向的内容，写一份带出处的报告。' : 'Not read yet. The Agent can read this page and what it points to, and write a report with sources.'}</p>
      ) : (
        <>
          {isResearchOpen(run.status) && <Progress run={run} zh={zh} readOnly={readOnly} />}
          <ResearchCard run={run} plain onAsk={(words) => { openResearch(run); useUIStore.getState().setAgentContextPrompt(words) }} />
        </>
      )}
      {!readOnly && <AskAbout key={run?.id} asset={asset} run={run} zh={zh} />}
      {older.length > 0 && (
        <ul className="link-research-older" aria-label={zh ? '以前查过的' : 'Earlier'}>
          {older.map((item) => (
            <li key={item.id}><button type="button" onClick={() => setPicked(item.id)}><span>{item.report?.headline || item.question || item.title}</span><time>{ago(item.finished_at ?? item.created_at, zh)}</time></button></li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Progress({ run, zh, readOnly }: { run: ResearchRun; zh: boolean; readOnly: boolean }) {
  const { stop } = useResearchActions(run)
  const now = researchNow(run, zh)
  return (
    <p className="link-research-now" role="status">
      <AgentFigure size={26} state={now.state} />
      <span>{now.words}</span>
      <button type="button" className="weft-icon-btn" disabled={readOnly || stop.isPending} aria-label={zh ? '停下' : 'Stop'} title={zh ? '停下' : 'Stop'} onClick={() => stop.mutate()}><Square size={12} fill="currentColor" /></button>
    </p>
  )
}

/** One line: the first question, the next one, or, while it reads, another direction. */
function AskAbout({ asset, run, zh }: { asset: AssetDTO; run?: ResearchRun; zh: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const start = useStartResearch()
  const [words, setWords] = useState('')
  const [busy, setBusy] = useState(false)
  const live = Boolean(run && isResearchOpen(run.status))
  const first = !run
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const said = words.trim()
    if (busy || (!said && !first)) return
    setBusy(true)
    try {
      if (live) rememberRun(qc, await steerResearchRun(run!.id, said))
      else await start({ urls: [asset.source_url!], question: said || undefined, origin: 'library' })
      setWords('')
    } catch (err) {
      useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setBusy(false)
    }
  }
  const hint = live ? (zh ? '换个方向，或再加一句' : 'Another direction') : first ? (zh ? '想知道什么？不填就总体看看' : 'What do you want to know? (optional)') : zh ? '还想知道什么？' : 'What else?'
  return (
    <form className="link-research-ask" onSubmit={(e) => void submit(e)}>
      <input className="weft-bare-input" value={words} disabled={busy} placeholder={hint} aria-label={hint} data-testid="link-research-question" onChange={(e) => setWords(e.currentTarget.value)} />
      <button type="submit" className="weft-icon-btn" data-size="sm" data-ready={first || Boolean(words.trim()) || undefined} disabled={busy || (!first && !words.trim())} data-testid="link-research-start"
        aria-label={first ? (zh ? '让 Agent 去读' : 'Let the Agent read it') : zh ? '发送' : 'Send'} title={first ? (zh ? '让 Agent 去读' : 'Let the Agent read it') : undefined}><ArrowUp size={15} /></button>
    </form>
  )
}
