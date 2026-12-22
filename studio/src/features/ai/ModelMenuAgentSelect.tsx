import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import { useI18n } from '../../i18n'
import { useModelMenuT } from '../../i18n/modelMenuCopy'
import { agentKindTag, formatAgentKind } from './agentLabels'

const VIEWPORT_MARGIN = 12

interface ModelMenuAgentSelectProps {
  agents: readonly AcpAgentDTO[]
  /** The agent whose providers and models are listed below the control. */
  agent: AcpAgentDTO
  /** The agent that answers this thread right now. */
  threadAgentId?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onBrowse: (agentId: string) => void
  triggerRef: RefObject<HTMLButtonElement | null>
  /** In the phone sheet the list takes its own room; in the popover it lies over the models. */
  inline?: boolean
}

function KindTag({ kind }: { kind: string }) {
  return (
    <span className="shrink-0 rounded-[var(--radius-chip)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] leading-3 text-[var(--ink-2)]">
      {agentKindTag(kind)}
    </span>
  )
}

/** Filled while this agent answers the thread, an open ring while it is only being looked at. */
function ThreadDot({ active }: { active: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-in-thread={active ? 'true' : 'false'}
      className={`size-2 shrink-0 rounded-full border ${
        active ? 'border-[var(--signal)] bg-[var(--signal)]' : 'border-[var(--line-control)] bg-transparent'
      }`}
    />
  )
}

/**
 * Which agent's models are on show: a select-only combobox that keeps DOM focus on its trigger and drives the
 * list through `aria-activedescendant`. The list is vertical and wraps long names, so nothing is ever clipped.
 */
export function ModelMenuAgentSelect({
  agents,
  agent,
  threadAgentId,
  open,
  onOpenChange,
  onBrowse,
  triggerRef,
  inline = false,
}: ModelMenuAgentSelectProps) {
  const t = useModelMenuT()
  const { t: tr } = useI18n()
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const browsedIndex = Math.max(0, agents.findIndex((item) => item.id === agent.id))
  const [highlighted, setHighlighted] = useState<number | null>(null)
  const [maxHeight, setMaxHeight] = useState<number>()
  const active = Math.min(highlighted ?? browsedIndex, agents.length - 1)
  const inThread = agent.id === threadAgentId

  // The list may run past the popover, never past the window.
  useLayoutEffect(() => {
    if (!open || inline) return
    const bottom = triggerRef.current?.getBoundingClientRect().bottom ?? 0
    setMaxHeight(Math.max(160, window.innerHeight - bottom - VIEWPORT_MARGIN * 2))
  }, [inline, open, triggerRef])

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [active, listId, open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) onOpenChange(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [onOpenChange, open])

  const toggle = (next: boolean) => {
    setHighlighted(null)
    onOpenChange(next)
  }
  const choose = (item: AcpAgentDTO | undefined) => {
    if (!item) return
    setHighlighted(null)
    onBrowse(item.id)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Tab') {
      if (open) toggle(false)
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) return
    event.preventDefault()
    if (!open) {
      if (event.key !== 'Home' && event.key !== 'End') toggle(true)
      return
    }
    if (event.key === 'ArrowDown') setHighlighted((active + 1) % agents.length)
    else if (event.key === 'ArrowUp') setHighlighted((active - 1 + agents.length) % agents.length)
    else if (event.key === 'Home') setHighlighted(0)
    else if (event.key === 'End') setHighlighted(agents.length - 1)
    else choose(agents[active])
  }

  const label = (
    <>
      <ThreadDot active={inThread} />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{agent.name}</span>
      <KindTag kind={agent.kind} />
    </>
  )

  if (agents.length < 2) {
    return (
      <div data-testid="model-menu-agent" title={formatAgentKind(agent.kind, tr)}
        className="flex min-h-8 items-center gap-2.5 px-2.5 text-xs font-medium text-[var(--ink)]">
        {label}
      </div>
    )
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef} type="button" role="combobox" data-testid="model-menu-agent"
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-label={`${t('agentSelect')}: ${agent.name}${inThread ? ` (${t('agentInThread')})` : ''}`}
        title={formatAgentKind(agent.kind, tr)}
        onClick={() => toggle(!open)} onKeyDown={onKeyDown}
        className="flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-2 text-left text-xs font-medium leading-4 text-[var(--ink)] hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] focus-visible:border-[var(--focus-ring)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-halo)] aria-expanded:border-[var(--line-control)]"
      >
        {label}
        <ChevronDown aria-hidden="true"
          className={`size-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          id={listId} role="listbox" aria-label={t('agentSelect')} data-testid="model-menu-agent-list"
          style={inline ? undefined : { maxHeight }}
          className={`weft-popover overflow-y-auto overscroll-contain rounded-[var(--radius-card-sm)] p-1 ${
            inline ? 'mt-1.5 max-h-[44dvh]' : 'weft-popover-enter absolute inset-x-0 top-[calc(100%+4px)] z-10'
          }`}
        >
          {agents.map((item, index) => {
            const browsed = item.id === agent.id
            return (
              <button
                key={item.id} id={`${listId}-${index}`} type="button" role="option" tabIndex={-1} aria-selected={browsed}
                data-active={index === active ? 'true' : undefined} data-testid={`model-menu-agent-${item.id}`}
                title={formatAgentKind(item.kind, tr)}
                onMouseMove={() => active !== index && setHighlighted(index)} onClick={() => choose(item)}
                className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-control-sm)] px-2 py-1.5 text-left text-xs leading-4 text-[var(--ink)] data-[active=true]:bg-[var(--bg-hover)]"
              >
                <Check aria-hidden="true" className={`size-3.5 shrink-0 text-[var(--signal)] ${browsed ? '' : 'invisible'}`} />
                <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${browsed ? 'font-medium' : ''}`}>{item.name}</span>
                {item.id === threadAgentId && (
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
                    <ThreadDot active />
                    {t('agentInThread')}
                  </span>
                )}
                <KindTag kind={item.kind} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
