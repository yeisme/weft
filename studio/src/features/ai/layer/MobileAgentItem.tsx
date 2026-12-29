import { useI18n } from '../../../i18n'
import { selectRunBySession, useAgentRunStore } from '../../../state/agentRunStore'
import { useUIStore } from '../../../state/ui'
import { AgentFigure } from './AgentFigure'
import { asks, isNews, useAgentActivity } from './AgentActivity'
import { runNow } from './agentNow'

/** On a phone the Agent waits in the bar at the bottom, and still shows there what it is doing. */
export function MobileAgentItem() {
  const zh = useI18n().locale === 'zh-CN'
  const sessionId = useUIStore((s) => s.activeSessionId)
  const setPanel = useUIStore((s) => s.setAgentPanel)
  const run = useAgentRunStore(selectRunBySession(sessionId))
  const activity = useAgentActivity()
  const now = runNow(run, zh)
  const other = activity?.items.find((item) => item.status === 'running')
  const waits = activity?.items.some((item) => asks(item) && isNews(item))
  const state = waits ? 'waiting' : now?.busy ? now.state : other ? 'reading' : 'idle'
  const words = waits ? (zh ? '等你' : 'Your turn') : now?.busy || other ? (zh ? '在做' : 'Working') : 'Agent'
  const unread = activity?.unread ?? 0
  return (
    <button type="button" data-testid="mobile-agent" aria-label={now?.busy ? `Agent：${now.words}` : 'Agent'} onClick={() => setPanel('thread')}
      className="relative z-[1] flex min-h-11 min-w-11 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-0.5 text-[12px] font-medium text-[var(--ink-2)] weft-mobile-target">
      <AgentFigure size={22} state={state} />
      <span>{words}</span>
      {unread > 0 && <i aria-hidden="true" className="absolute right-[22%] top-1 h-2 w-2 rounded-full bg-[var(--signal)]" />}
    </button>
  )
}
