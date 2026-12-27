import type { RefObject } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { applySkillProposal } from '../../api/endpoints/ai'
import type { SkillRunDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { ago } from '../../i18n/ago'
import { useUIStore } from '../../state/ui'
import { modeWords, took } from './runWords'
import { useAfterLibraryChange } from './useAfterLibraryChange'
import './agentPages.css'

/** A run that went well needs no word. */
const STATES: Record<string, [string, string]> = {
  failed: ['失败', 'Failed'], error: ['失败', 'Failed'], cancelled: ['已停止', 'Stopped'], interrupted: ['中断了', 'Interrupted'], running: ['进行中', 'Running'],
}

/** One run. Pressed, it shows the answer below the line, with what the answer suggests to change. */
export function SkillRunLine({ run, name, open, onToggle, arrivedRef }: {
  run: SkillRunDTO
  name: string
  open: boolean
  onToggle: () => void
  /** The run that was just made, so that its answer comes into view. */
  arrivedRef: RefObject<string | null>
}) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const afterChange = useAfterLibraryChange()
  const proposals = run.proposals ?? []
  const pending = proposals.filter((proposal) => !proposal.applied).length
  const state = STATES[run.status]?.[zh ? 0 : 1] ?? ''
  const mode = modeWords(run.mode, t)

  const apply = async (id: string) => {
    try {
      const res = await applySkillProposal(run.id, id)
      afterChange()
      pushToast({ tone: 'success', title: res.message || t('common.applied') })
      if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: res.message })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <>
      <div className="weft-line" data-tall="" data-current={open || undefined} data-testid={`skill-run-${run.id}`}>
        <div className="weft-line-words">
          <button type="button" className="weft-line-reach" aria-expanded={open} onClick={onToggle}>{name}{state && <em data-tone={run.status === 'failed' || run.status === 'error' ? 'bad' : undefined}>{state}</em>}</button>
          <small>{[ago(run.created_at, zh), run.prompt].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="weft-line-facts">
          {pending > 0 && <span className="text-[var(--signal)]">{zh ? `${pending} 条建议` : `${pending} to apply`}</span>}
          {mode && <span>{mode}</span>}
          <span>{took(run.duration_ms, zh)}</span>
        </div>
        <ChevronRight size={15} aria-hidden="true" className={`flex-none text-[var(--ink-3)] ${open ? 'rotate-90' : ''}`} />
      </div>
      {open && (
        <div className="weft-unfold" data-testid={`skill-run-answer-${run.id}`}
          ref={(el) => { if (el && arrivedRef.current === run.id) { arrivedRef.current = null; el.scrollIntoView?.({ block: 'nearest' }) } }}>
          {run.response_markdown
            ? <WeftMarkdown content={run.response_markdown} compact showToolbar={false} hideMeta />
            : <p className="weft-part-none">{run.status === 'running' ? (zh ? '还没跑完。' : 'Still running.') : zh ? '这次没有回话。' : 'No answer this time.'}</p>}
          {proposals.map((proposal) => (
            <div key={proposal.id} className="weft-line" data-tall="" data-still="">
              <div className="weft-line-words"><b>{proposal.title}</b><small data-wrap="">{proposal.summary}</small></div>
              {proposal.applied
                ? <div className="weft-line-facts"><span><Check size={13} aria-hidden="true" />{t('common.applied')}</span></div>
                : <Button size="sm" disabled={readOnly} onClick={() => void apply(proposal.id)}>{t('ai.approveAndApply')}</Button>}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
