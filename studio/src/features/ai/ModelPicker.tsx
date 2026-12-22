import { useEffect, useRef, useState } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { type AcpAgentDTO, type AgentHistoryPreview, type AgentSessionDTO } from '../../api/endpoints/acp'
import { useI18n } from '../../i18n'
import { useModelMenuT } from '../../i18n/modelMenuCopy'
import { supportsModel, targetKey, type AgentTarget, type HistoryDecision } from './agentTarget'
import { ModelMenu } from './ModelMenu'
import { useProviders } from './useModelCatalog'

// Kept as the single import surface for the target types so existing call sites do not change.
export { supportsModel, targetKey }
export type { AgentTarget, HistoryDecision }

export function useAgentTarget(id: string | null, session: AgentSessionDTO | undefined, agent: AcpAgentDTO | undefined, agents: AcpAgentDTO[], taskId?: string) {
  const qc = useQueryClient()
  const key = taskId ? ['taskAgentTarget', taskId] : targetKey(id)
  const { data: choice } = useQuery<AgentTarget | null>({ queryKey: key, queryFn: skipToken, initialData: null })
  const current = choice ? agents.find(a => a.id === choice.agent_id) : agent
  const providers = useProviders(current?.kind === 'byok')
  const items = providers.data?.items ?? []
  const explicit = choice ?? (session?.model || session?.provider_id ? session : agent)
  const providerId = current?.kind === 'byok' ? explicit?.provider_id || (items.find(p => p.is_default) ?? items[0])?.id : undefined
  const provider = items.find(p => p.id === providerId)
  const model = explicit?.model || provider?.default_model
  const target = current && (!id || choice || session?.agent_id) ?
    { agent_id: current.id, provider_id: providerId, model } : undefined
  const [preview, setPreview] = useState<{ id: string | null; info: AgentHistoryPreview }>()
  const pending = useRef<((decision: HistoryDecision) => void) | null>(null)
  const mounted = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    mounted.current = id
    return () => {
      mounted.current = undefined
      pending.current?.('cancel')
      pending.current = null
    }
  }, [id])
  function confirmHistory(info: AgentHistoryPreview) {
    return new Promise<HistoryDecision>(resolve => {
      if (mounted.current !== id) return resolve('cancel')
      pending.current = resolve
      setPreview({ id, info })
    })
  }
  function decide(decision: HistoryDecision) {
    pending.current?.(decision)
    pending.current = null
    setPreview(undefined)
  }
  return { current, target, confirmHistory, preview: preview?.id === id ? preview.info : undefined, decide, agents,
    /** BYOK agent with no provider configured: it runs the built-in offline tools only. */
    byokOffline: current?.kind === 'byok' && providers.isSuccess && !items.length,
    unavailable: Boolean(((choice || session?.agent_id) && !current) ||
      (providerId && (providers.isError || (providers.isSuccess && (!provider || provider.enabled === false))))),
    select: (value: AgentTarget | null) => qc.setQueryData(key, value) }
}

type Picker = ReturnType<typeof useAgentTarget>

/**
 * The single "who answers" control in every composer: a button showing the current model that opens
 * the Agent · provider · model menu. Switching applies immediately; the thread-history consent the
 * daemon requires for a new destination is shown by `HistoryShareStrip` when the next prompt is sent.
 */
export function ModelPicker({ picker, disabled, onAgentChosen }: {
  picker: Picker
  disabled: boolean
  /** Lets a surface remember the agent as the default for new threads. */
  onAgentChosen?: (agentId: string) => void
}) {
  const { t: tr } = useI18n()
  const t = useModelMenuT()
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const { current, target, agents, byokOffline: offline } = picker
  const unavailable = picker.unavailable
  const blocked = disabled || !agents.length

  // A run starting (or the agent list disappearing) closes the menu instead of leaving it armed for later.
  if (blocked && open) setOpen(false)

  const label = t('switchLabel')
  const caption = unavailable
    ? tr('ai.dataUnavailable')
    : current?.kind === 'byok'
      ? target?.model || (offline ? t('localToolsShort') : t('defaultShort'))
      : current ? (target?.model ? `${current.name} · ${target.model}` : current.name) : t('modelShort')
  const close = () => {
    setOpen(false)
    buttonRef.current?.focus({ preventScroll: true })
  }
  return <>
    <button type="button" ref={buttonRef} data-agent-model-picker="" data-testid="agent-model-picker" disabled={blocked}
      aria-label={label} aria-haspopup="dialog" aria-expanded={open}
      title={[label, current?.name, caption].filter(Boolean).join(' · ')}
      className="flex h-7 max-w-[240px] min-w-0 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[var(--radius-control-sm)] bg-[var(--bg-well)] px-2 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] aria-expanded:bg-[var(--bg-active)] aria-expanded:text-[var(--ink)] disabled:opacity-50"
      onClick={() => setOpen((value) => !value)}>
      <span className="truncate">{caption}</span><ChevronDown className="size-3 shrink-0" aria-hidden="true" />
    </button>
    {open && !blocked && (
      <ModelMenu agents={agents} current={current} target={target} anchorRef={buttonRef} onClose={close}
        onSelect={(next) => {
          picker.select(next)
          onAgentChosen?.(next.agent_id)
          close()
        }} />
    )}
  </>
}
