import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Lock, LockOpen, AtSign } from 'lucide-react'
import { mergeEntities, type AttachedEntity } from '../features/ai/agentEntities'
import { useAgentThreadDraft } from '../features/ai/useAgentThreadDraft'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'

interface Selection {
  title: string
  entity?: AttachedEntity
}
interface InspectorContextValue {
  target: HTMLElement
  selection: Selection | null
  setSelection: (selection: Selection | null) => void
}
const InspectorContext = createContext<InspectorContextValue | null>(null)

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [selection, setSelection] = useState<Selection | null>(null)
  // A stable portal target keeps the page's editor alive across tab changes and collapse.
  const [target] = useState(() => {
    const element = document.createElement('div')
    element.className = 'h-full min-w-0 overflow-hidden'
    return element
  })
  const value = useMemo(() => ({ target, selection, setSelection }), [target, selection])
  return <InspectorContext.Provider value={value}>{children}</InspectorContext.Provider>
}

export function useInspectorHost() {
  return useContext(InspectorContext)
}

/**
 * Teleports `children` into the right drawer's Details tab. By default registering a selection also
 * opens that tab; pass `activate={false}` for surfaces that sit beside the drawer (Quick Look) and
 * must not steal the Agent tab. Without a host (a page rendered alone) the children render inline.
 */
export function InspectorContent({ title, entity, activate = true, children }: Selection & { activate?: boolean; children: ReactNode }) {
  const host = useInspectorHost()
  const setSelection = host?.setSelection
  const { id, kind, entityType } = entity ?? {}
  useLayoutEffect(() => {
    if (!setSelection || !activate) return
    const s = useUIStore.getState()
    s.setInspectorTab(s.agentLocked ? 'ai' : 'details')
  }, [id, kind, setSelection, activate])
  useLayoutEffect(() => {
    if (!setSelection) return
    setSelection({ title, entity: id && kind ? { id, kind, entityType, title } : undefined })
    return () => setSelection(null)
  }, [setSelection, id, kind, entityType, title])
  if (!host) return children
  return createPortal(
    <div className="h-full" onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()} onKeyDown={e => {
        if (e.key !== 'Escape' && !e.metaKey && !e.ctrlKey) e.stopPropagation()
      }}>{children}</div>,
    host.target,
  )
}

export function InspectorOutlet() {
  const target = useInspectorHost()?.target
  const attach = useCallback((el: HTMLDivElement | null) => {
    if (el && target && target.parentNode !== el) el.appendChild(target)
  }, [target])
  return <div className="h-full" ref={attach} />
}

export function AgentLockButton() {
  const locked = useUIStore(s => s.agentLocked)
  const zh = useI18n().locale === 'zh-CN'
  const label = locked ? (zh ? '解锁 Agent' : 'Unlock Agent') : (zh ? '锁定 Agent' : 'Lock Agent')
  return (
    <button type="button" data-testid="inspector-agent-lock" aria-pressed={locked} aria-label={label} title={label}
      className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-[var(--ink-2)] hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--signal-bg)] aria-pressed:text-[var(--signal)] max-md:size-11"
      onClick={() => useUIStore.setState({ agentLocked: !locked })}>
      {locked ? <Lock size={14} /> : <LockOpen size={14} />}
    </button>
  )
}

export function AgentSelectionBar() {
  const selection = useInspectorHost()?.selection
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const session = useUIStore(s => s.activeSessionId)
  const { setEntities, sending, entities } = useAgentThreadDraft(session)
  const entity = selection?.entity
  if (!selection) return null
  const attached = entity && entities.some(e => e.kind === entity.kind && e.id === entity.id && e.entityType === entity.entityType)
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--line)] px-3 py-2 text-xs text-[var(--ink-2)]">
      {selection && <span className="min-w-0 flex-1 truncate" title={selection.title}>{selection.title}</span>}
      {entity && <button type="button" data-testid="inspector-reference" disabled={sending || attached}
        className="inline-flex shrink-0 items-center gap-1 text-[var(--signal)] disabled:opacity-60"
        onClick={() => {
          setEntities(prev => mergeEntities(prev, [entity]))
          useUIStore.getState().revealAiDrawer('thread')
        }}>
        <AtSign size={13} />{attached ? (zh ? '已引用' : 'Attached') : (zh ? '引用' : 'Attach')}
      </button>}
    </div>
  )
}
