import { useContext, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { useIsMobile } from '../../../app/useIsMobile'
import { useComposerClearance } from '../../../components/ui/useComposerClearance'
import { useYieldToModals } from '../../../components/ui/useModalLayer'
import { Tooltip } from '../../../components/ui/Tooltip'
import { useUIStore } from '../../../state/ui'
import { AgentStarterPrompts, type StarterAction } from '../AgentStarterPrompts'
import { DispatchConfirmBar } from '../DispatchConfirmBar'
import { HistoryShareStrip } from '../HistoryShareStrip'
import { AgentActivity } from './AgentActivity'
import { AgentComposer } from './AgentComposer'
import { AgentThreadHeader } from './AgentThreadHeader'
import { AgentThreadLog } from './AgentThreadLog'
import { useSessions } from './SessionList'
import { useAgentNow } from './useAgentNow'
import { useAgentThread } from './useAgentThread'
import { useStageArea } from './useStageArea'
import './agentLayer.css'

const WIDE = 640

/** Leaves the box for the place on the page the keyboard came from, when that is still there. */
function goBack(from: HTMLElement, to: HTMLElement | null) {
  from.blur()
  if (to?.isConnected) to.focus({ preventScroll: true })
}

/**
 * The Agent, over everything else: one sheet, held to the window and centred on the page. Below is the box. Above it, one
 * thing at a time: a question it asks, the lists for `@` and `/`, the conversation, what it is doing, or a few ways to begin.
 */
export function AgentLayer({ activeQuery, stageRef }: { activeQuery?: string; stageRef: RefObject<HTMLElement | null> }) {
  const thread = useAgentThread({ activeQuery })
  const { zh, sessionId, setSession, picker, draft, agents, agentsQuery, readonly, messages, compare } = thread
  const pathname = useContext(UNSAFE_LocationContext)?.location?.pathname
  const panel = useUIStore((s) => s.agentPanel)
  const setPanel = useUIStore((s) => s.setAgentPanel)
  const staged = useUIStore((s) => s.stagedDispatch)
  const wanted = useUIStore((s) => s.floatingComposerOpen)
  const setWanted = useUIStore((s) => s.setFloatingComposerOpen)
  const nonce = useUIStore((s) => s.agentFocusNonce)
  const revealThread = useUIStore((s) => s.revealAiDrawer)
  const phone = useIsMobile()
  const area = useStageArea(stageRef)
  const layerRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  /** Where the keyboard was on the page before it came here. */
  const before = useRef<HTMLElement | null>(null)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [focused, setFocused] = useState(false)
  const { sessions } = useSessions()

  const asks = Boolean(picker.preview)
  const blank = !draft.reply.trim() && !draft.links.length && !draft.texts.length && !draft.entities.length && !draft.selectedSkillSlug
  const view = staged ? 'staged' : asks ? 'ask' : panel ?? (phone ? null : focused && blank && !menuOpen && !readonly ? 'begin' : null)
  const { now, elsewhere, unread } = useAgentNow(thread, view === 'thread')
  useComposerClearance(sheetRef, false, !phone)
  useYieldToModals(layerRef, !phone || Boolean(view))

  useEffect(() => { if (nonce > 0) inputRef.current?.focus() }, [nonce])
  const wasWanted = useRef(false)
  useEffect(() => {
    const leaves = wasWanted.current && !wanted
    wasWanted.current = wanted
    if (wanted) inputRef.current?.focus()
    if (!leaves) return
    // Asked to go away with its shortcut while somebody is in it: fold up and give the keyboard back to the page.
    const inside = document.activeElement
    if (inside instanceof HTMLElement && layerRef.current?.contains(inside)) { goBack(inside, before.current); useUIStore.getState().setAgentPanel(null) }
  }, [wanted])
  if (phone && !view) return null

  const openThread = () => revealThread('thread')
  const pick = (action: StarterAction) => {
    draft.setReply(action.prompt)
    if (action.skill) draft.setSelectedSkillSlug(action.skill)
    inputRef.current?.focus()
  }
  const goTo = (id: string | null) => { setSession(id); if (id) openThread(); else setPanel(null); inputRef.current?.focus() }
  const onFocus = (e: FocusEvent) => {
    if (e.relatedTarget instanceof HTMLElement && !layerRef.current?.contains(e.relatedTarget)) before.current = e.relatedTarget
    setFocused(true)
    setWanted(true)
  }
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget instanceof Node && layerRef.current?.contains(e.relatedTarget)) return
    setFocused(false)
    setWanted(false)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode === 229 || menuOpen || staged || asks) return
    e.preventDefault()
    e.stopPropagation()
    if (panel) setPanel(null)
    else if (inputRef.current) goBack(inputRef.current, before.current)
  }
  const recent = [...sessions.filter((s) => s.id === sessionId), ...sessions.filter((s) => s.id !== sessionId)].slice(0, 3)
  const look = elsewhere ? { label: zh ? '去看' : 'Go there', onClick: () => goTo(elsewhere) }
    : now && view !== 'thread' ? { label: now.state === 'done' ? (zh ? '看看' : 'Look') : zh ? '展开' : 'Open', onClick: openThread } : undefined

  return createPortal(
    <div ref={layerRef} className="agent-layer" data-testid="agent-layer" data-view={view ?? 'box'} data-phone={phone || undefined}
      style={phone ? undefined : { left: area.left + area.width / 2, width: Math.min(WIDE, area.width - 32) }} onKeyDown={onKeyDown}>
      <div ref={sheetRef} className="agent-sheet" role="region" aria-label={zh ? 'Agent' : 'Agent'} data-testid="floating-agent-bar" data-menu={menuOpen || undefined}>
        {view === 'staged' && staged && <DispatchConfirmBar draft={staged} agents={agents} agentsUnavailable={agentsQuery.isError} onRetryAgents={() => void agentsQuery.refetch()} />}
        {view === 'ask' && <div className="agent-panel"><HistoryShareStrip picker={picker} /></div>}
        {view === 'thread' && (
          <div className="agent-panel" data-tall>
            <AgentThreadHeader thread={thread} phone={phone} onCollapse={() => setPanel(null)} />
            <AgentThreadLog thread={thread} onAsk={(words) => { if (words) draft.setReply(words); inputRef.current?.focus() }}
              empty={<AgentStarterPrompts disabled={readonly} pathname={pathname} hasSelection={thread.scope.kind === 'assets' && !thread.scope.off} onPick={pick} onCompare={compare} />} />
          </div>
        )}
        {view === 'activity' && (
          <div className="agent-panel" data-tall>
            <header className="agent-head">
              <h4>{zh ? '在做和做过的事' : 'What is going on'}</h4>
              <Tooltip label={zh ? '收起' : 'Collapse'} keys={['Esc']}>
                <button type="button" className="weft-icon-btn" aria-label={zh ? '收起' : 'Collapse'} onClick={() => setPanel(null)}><ChevronDown size={18} /></button>
              </Tooltip>
            </header>
            <AgentActivity agents={agents} onOpen={openThread} />
          </div>
        )}
        {view === 'begin' && (
          <div className="agent-panel" data-begin onMouseDown={(e) => e.preventDefault()}>
            <AgentStarterPrompts disabled={readonly} pathname={pathname} hasSelection={thread.scope.kind === 'assets' && !thread.scope.off} onPick={pick} onCompare={compare}
              sessions={recent} activeId={messages.length > 0 ? sessionId : null} onSession={goTo} />
          </div>
        )}
        <div ref={setSlot} className="agent-slot" />
        {view !== 'staged' && (
          <div ref={boxRef} onFocus={onFocus} onBlur={onBlur} data-unread={unread > 0 || undefined}>
            <AgentComposer thread={thread} now={now} slot={slot} inputRef={inputRef} testId="floating-agent-input" look={look}
              onFigure={() => setPanel(panel === 'activity' ? null : 'activity')} onSent={openThread} onMenu={setMenuOpen} />
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
