import {openReviews} from '../../../api/endpoints/eval'
import { useCallback, useRef, useState } from 'react'
import { ChevronDown, Ellipsis, History, PanelRight, PictureInPicture2, SlidersHorizontal, Sparkles, SquarePen } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { ContextMenu } from '../../../components/ui/ContextMenu'
import { useUIStore } from '../../../state/ui'
import { SessionList, sessionTitle } from './SessionList'
import type { AgentThread } from './useAgentThread'

/** Which conversation this is, and where it is shown. */
export function AgentThreadHeader({ thread, docked, phone, onCollapse }: { thread: AgentThread; docked?: boolean; phone?: boolean; onCollapse?: () => void }) {
  const { zh, session, sessionId, setSession, agents } = thread
  const titleRef = useRef<HTMLButtonElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const [listOpen, setListOpen] = useState(false)
  const [more, setMore] = useState<{ x: number; y: number } | null>(null)
  const closeList = useCallback(() => setListOpen(false), [])
  const { dockAgent, setAiDockTab, setAgentPanel } = useUIStore.getState()
  const navigate = useNavigate()
  const title = sessionId ? sessionTitle(session, zh) : zh ? '新对话' : 'New conversation'
  const fresh = () => { setSession(null); useUIStore.setState((s) => ({ agentFocusNonce: s.agentFocusNonce + 1 })) }
  return (
    <header className="agent-head" data-testid="agent-session-bar">
      <button ref={titleRef} type="button" className="weft-tool" data-testid="agent-session-switcher" aria-haspopup="dialog" aria-expanded={listOpen}
        title={zh ? '以前的对话' : 'Earlier conversations'} onClick={() => setListOpen((v) => !v)}>
        <span>{title}</span><ChevronDown size={14} />
      </button>
      <button type="button" className="weft-icon-btn" data-testid="agent-session-new" disabled={!sessionId} aria-label={zh ? '新对话' : 'New conversation'} title={zh ? '新对话' : 'New conversation'} onClick={fresh}>
        <SquarePen size={16} />
      </button>
      {!phone && (
        <button ref={moreRef} type="button" className="weft-icon-btn" aria-haspopup="menu" aria-expanded={Boolean(more)} aria-label={zh ? '更多' : 'More'} title={zh ? '更多' : 'More'}
          onClick={() => { const box = moreRef.current!.getBoundingClientRect(); setMore(more ? null : { x: box.right - 208, y: box.bottom + 6 }) }}>
          <Ellipsis size={16} />
        </button>
      )}
      {!phone && (
        <button type="button" className="weft-icon-btn" data-testid="agent-dock-toggle" aria-label={docked ? (zh ? '浮在页面上' : 'Float over the page') : zh ? '停靠到右侧' : 'Dock to the right'}
          title={docked ? (zh ? '浮在页面上' : 'Float over the page') : zh ? '停靠到右侧' : 'Dock to the right'} onClick={() => dockAgent(!docked)}>
          {docked ? <PictureInPicture2 size={16} /> : <PanelRight size={16} />}
        </button>
      )}
      {onCollapse && (
        <button type="button" className="weft-icon-btn" data-testid="agent-panel-collapse" aria-label={zh ? '收起对话' : 'Collapse'} title={zh ? '收起 (Esc)' : 'Collapse (Esc)'} onClick={onCollapse}>
          <ChevronDown size={18} />
        </button>
      )}
      {listOpen && <SessionList anchorRef={titleRef} agents={agents} activeId={sessionId} onPick={setSession} onClose={closeList} />}
      <ContextMenu open={Boolean(more)} x={more?.x ?? 0} y={more?.y ?? 0} anchorRef={moreRef} onClose={() => setMore(null)} ariaLabel={zh ? '更多' : 'More'} testId="agent-dock-more"
        items={[
          {id:'reviews',label:zh?'自动评审':'Reviews',icon:<History size={16}/>,onSelect:()=>openReviews()},
          { id: 'activity', label: zh ? '在做和做过的事' : 'What is going on', icon: <History size={16} />, onSelect: () => (docked ? setAiDockTab('jobs') : setAgentPanel('activity')) },
          ...(docked ? [{ id: 'skills', label: zh ? '单独跑一个技能' : 'Run a single skill', icon: <Sparkles size={16} />, onSelect: () => setAiDockTab('skills') }] : []),
          { id: 'research', label: zh ? '调研设置' : 'Research settings', icon: <SlidersHorizontal size={16} />, onSelect: () => navigate('/settings/research') },
        ]} />
    </header>
  )
}
