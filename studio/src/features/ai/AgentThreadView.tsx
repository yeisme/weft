import { useContext, useEffect, useRef, useState } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { useUIStore } from '../../state/ui'
import { AgentStarterPrompts } from './AgentStarterPrompts'
import { applyAgentStreamEventToStore } from './agentStreamEvents'
import { DispatchConfirmBar } from './DispatchConfirmBar'
import { HistoryShareStrip } from './HistoryShareStrip'
import { AgentComposer } from './layer/AgentComposer'
import { AgentThreadHeader } from './layer/AgentThreadHeader'
import { AgentThreadLog } from './layer/AgentThreadLog'
import { useAgentNow } from './layer/useAgentNow'
import { useAgentThread } from './layer/useAgentThread'
import './layer/agentLayer.css'

export { applyAgentStreamEventToStore }

/** The same conversation as over the page, docked into the right drawer. */
export function AgentThreadView({ activeQuery }: { activeQuery?: string; selectedAssetId?: string | null }) {
  const thread = useAgentThread({ activeQuery })
  const { draft, picker, agents, agentsQuery, readonly, compare, setSession, scope } = thread
  const pathname = useContext(UNSAFE_LocationContext)?.location?.pathname
  const staged = useUIStore((s) => s.stagedDispatch)
  const nonce = useUIStore((s) => s.agentFocusNonce)
  const wanted = useUIStore((s) => s.floatingComposerOpen)
  const setAiDockTab = useUIStore((s) => s.setAiDockTab)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const { now, elsewhere } = useAgentNow(thread, true)
  useEffect(() => { if (nonce > 0 || wanted) inputRef.current?.focus() }, [nonce, wanted])
  const goOn = (words: string) => { if (words) draft.setReply(words); inputRef.current?.focus() }

  return (
    <div data-testid="agent-thread-view" className="agent-dock" data-menu={menuOpen || undefined}>
      <AgentThreadHeader thread={thread} docked />
      <AgentThreadLog thread={thread} onAsk={goOn}
        empty={<AgentStarterPrompts disabled={readonly || agentsQuery.isError} pathname={pathname} hasSelection={scope.kind === 'assets' && !scope.off} onCompare={compare}
          onPick={(action) => { if (action.skill) draft.setSelectedSkillSlug(action.skill); goOn(action.prompt) }} />} />
      {staged ? <DispatchConfirmBar draft={staged} agents={agents} agentsUnavailable={agentsQuery.isError} onRetryAgents={() => void agentsQuery.refetch()} /> : (
        <div className="agent-sheet">
          {picker.preview && <HistoryShareStrip picker={picker} />}
          <div ref={setSlot} className="agent-slot" />
          <AgentComposer thread={thread} now={now} slot={slot} inputRef={inputRef} testId="drawer-thread-input"
            look={elsewhere ? { label: thread.zh ? '去看' : 'Go there', onClick: () => setSession(elsewhere) } : undefined}
            onFigure={() => setAiDockTab('jobs')} onSent={() => undefined} onMenu={setMenuOpen} />
        </div>
      )}
    </div>
  )
}
