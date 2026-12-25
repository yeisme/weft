import { useEffect } from 'react'
import { useAgentRunStore } from '../../../state/agentRunStore'
import { useAgentActivity } from './AgentActivity'
import { researchNow, runNow, type AgentNow } from './agentNow'
import type { AgentThread } from './useAgentThread'

/** Results from before this page was opened are old news. */
const OPENED = Date.now()

/**
 * The one line that says what is going on: this conversation first, then what ended while nobody looked, then what
 * runs elsewhere. `shown` means the conversation is on screen, so its result needs no announcement.
 */
export function useAgentNow(thread: AgentThread, shown: boolean): { now: AgentNow | null; elsewhere: string | null; unread: number } {
  const { zh, run, running, research, openResearch, sessionId } = thread
  const dismissed = useAgentRunStore((s) => s.dismissedRunIds)
  const dismiss = useAgentRunStore((s) => s.dismissRunStrip)
  const activity = useAgentActivity()
  const ended = run && !running && run.phase !== 'idle' ? run.runId : null
  useEffect(() => { if (shown && ended) dismiss(ended) }, [dismiss, ended, shown])

  const unread = activity?.unread ?? 0
  if (openResearch) return { now: { ...researchNow(openResearch, zh), since: Date.parse(openResearch.started_at ?? openResearch.created_at) || undefined }, elsewhere: null, unread }
  if (running && run) return { now: runNow(run, zh), elsewhere: null, unread }
  if (running) return { now: { state: 'reading', words: zh ? '在做' : 'Working', busy: true }, elsewhere: null, unread }
  if (!shown) {
    const report = research.find((item) => !item.read)
    if (report) return { now: researchNow(report, zh), elsewhere: null, unread }
    if (run && ended && run.startedAt >= OPENED && !dismissed[ended]) return { now: runNow(run, zh), elsewhere: null, unread }
  }
  const other = activity?.items.find((item) => item.status === 'running' && item.session_id && item.session_id !== sessionId)
  if (other) return { now: { state: 'reading', words: zh ? `后台：${other.note || other.title}` : `In the background: ${other.note || other.title}`, busy: false }, elsewhere: other.session_id!, unread }
  return { now: null, elsewhere: null, unread }
}
