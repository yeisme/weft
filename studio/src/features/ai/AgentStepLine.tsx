import { useState, type ReactNode } from 'react'
import { AlertCircle, Ban, Check, ChevronRight, LoaderCircle, ShieldAlert, XCircle, type LucideIcon } from 'lucide-react'
import { useI18n } from '../../i18n'
import './agentWork.css'

export type StepSign = 'done' | 'running' | 'failed' | 'waiting' | 'refused' | 'stopped'

const SIGNS: Record<StepSign, LucideIcon> = { done: Check, running: LoaderCircle, failed: AlertCircle, waiting: ShieldAlert, refused: Ban, stopped: XCircle }
const SAID: Record<StepSign, readonly [zh: string, en: string]> = {
  done: ['做完了', 'Done'], running: ['正在做', 'Running'], failed: ['出错了', 'Failed'], waiting: ['等你确认', 'Waiting for you'], refused: ['已拒绝', 'Refused'], stopped: ['没做完', 'Not finished'],
}

/** How long a step took. A time too short to measure says nothing. */
export function stepTime(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 1) return null
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`
}

/** One line of what was done: a sign, what in words, how long. What more there is opens below. */
export function AgentStepLine({ sign, words, time, testId, detailsTestId, state, children }: {
  sign: StepSign
  words: string
  time?: string | null
  testId?: string
  detailsTestId?: string
  state?: { 'data-status'?: string; 'data-state'?: string }
  children?: ReactNode
}) {
  const zh = useI18n().locale === 'zh-CN'
  const [open, setOpen] = useState(false)
  const Sign = SIGNS[sign]
  const line = (
    <span className="weft-trace-line">
      <Sign size={13} aria-hidden="true" className={sign === 'running' ? 'motion-safe:animate-spin' : undefined} />
      <span className="weft-trace-words">{words}</span>
      {/* Done and running are told by their sign, and read out. The others are written beside the words. */}
      <span className={sign === 'done' || sign === 'running' ? 'sr-only' : 'weft-trace-note'}>{SAID[sign][zh ? 0 : 1]}</span>
      {time && <span className="weft-trace-time">{time}</span>}
      {/* Its place is kept where there is nothing to open, so that the times stand in one column. */}
      <span className="weft-trace-turn" aria-hidden="true">{children ? <ChevronRight size={12} /> : null}</span>
    </span>
  )
  return (
    <li data-testid={testId} data-sign={sign} {...state}>
      {children ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{line}</button> : line}
      {open && children ? <div className="weft-trace-more" data-testid={detailsTestId}>{children}</div> : null}
    </li>
  )
}

/** What a call was asked with and what it answered. */
export function StepDetails({ note, tool, args, result }: { note?: string; tool?: string; args?: string; result?: string }) {
  return (
    <>
      {note && <p>{note}</p>}
      {(tool || args) && <p className="weft-trace-call">{[tool, args].filter(Boolean).join(' ')}</p>}
      {result && <pre>{result}</pre>}
    </>
  )
}
