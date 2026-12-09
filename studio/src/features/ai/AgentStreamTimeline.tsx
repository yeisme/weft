import { useState } from 'react'
import { Check, ChevronDown, Circle, Loader2 } from 'lucide-react'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useI18n } from '../../i18n'
import type { StreamTurn } from './agentStream'

export function AgentStreamTimeline({ turn }: { turn: StreamTurn }) {
  const { locale } = useI18n()
  const [override, setOverride] = useState<boolean | null>(null)
  const running = turn.status === 'running'
  const open = override ?? running
  if (!turn.steps.length) return null
  return (
    <div className="space-y-1 text-[11px] text-[var(--ink-2)]">
      <button type="button" aria-expanded={open} onClick={() => setOverride(!open)} className="flex items-center gap-1">
        <ChevronDown size={12} className={open ? '' : '-rotate-90'} />
        {agentCopy(locale, 'steps')} · {turn.steps.length}
      </button>
      {open && <ol className="space-y-1 pl-1">
        {turn.steps.map((step) => (
          <li key={step.id} data-state={step.done ? 'done' : turn.status} className="flex items-center gap-2">
            {step.done ? <Check size={12} className="text-[var(--ok)]" /> : running
              ? <Loader2 size={12} className="motion-safe:animate-spin" /> : <Circle size={10} />}
            <span>{step.label || agentCopy(locale, step.kind)}</span>
          </li>
        ))}
      </ol>}
    </div>
  )
}
