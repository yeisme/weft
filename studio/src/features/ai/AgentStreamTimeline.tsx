import { useState } from 'react'
import { AlertCircle, Check, ChevronDown, Circle, Wrench } from 'lucide-react'
import { Disclosure } from '../../components/ui/Disclosure'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useI18n } from '../../i18n'
import type { StreamTurn } from './agentStream'

export function AgentStepTimeline({ turn }: { turn: StreamTurn }) {
  const { locale } = useI18n()
  const [override, setOverride] = useState<boolean | null>(null)
  const running = turn.status === 'running'
  const toolCount = turn.steps.filter((s) => s.kind === 'tool').length
  const open = override ?? running
  if (!turn.steps.length) return null

  return (
    <div data-testid="agent-step-timeline" className="space-y-1.5 text-[11px] text-[var(--ink-2)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOverride(!open)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-3)] transition-colors hover:text-[var(--ink)] cursor-pointer"
      >
        {running && (
          <span
            aria-hidden
            className="h-1.5 w-1.5 rounded-full bg-[var(--signal)] motion-safe:animate-pulse"
          />
        )}
        <ChevronDown
          size={12}
          className={`transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
        />
        <span>
          {agentCopy(locale, 'steps')} · {turn.steps.length}
          {toolCount > 0 ? ` (${toolCount} tool${toolCount > 1 ? 's' : ''})` : ''}
        </span>
      </button>
      {open && (
        <ol className="space-y-1 border-l border-[var(--line)] pl-3">
          {turn.steps.map((step) => {
            if (step.kind === 'tool') {
              const isErr = step.status === 'error'
              return (
                <li
                  key={step.id}
                  data-testid={`agent-tool-step-${step.toolName || 'tool'}`}
                  data-state={isErr ? 'error' : 'done'}
                  className="py-0.5"
                >
                  <Disclosure
                    variant="card"
                    icon={
                      isErr ? (
                        <AlertCircle size={12} className="text-[var(--danger)]" />
                      ) : (
                        <Wrench size={11} className="text-[var(--signal)]" />
                      )
                    }
                    label={
                      <span className="font-mono text-[10.5px] text-[var(--ink)]">
                        {step.label || step.toolName || agentCopy(locale, 'tool')}
                      </span>
                    }
                    badge={
                      typeof step.durationMs === 'number' ? (
                        <span className="font-mono text-[9.5px] text-[var(--ink-3)] tabular-nums">
                          {step.durationMs}ms
                        </span>
                      ) : undefined
                    }
                    className="bg-[var(--bg-well)]/60"
                    summaryClassName="!px-2 !py-1"
                    contentClassName="!px-2 !py-1.5"
                  >
                    {step.outputPreview ? (
                      <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-[var(--ink-3)]">
                        {step.outputPreview}
                      </pre>
                    ) : null}
                  </Disclosure>
                </li>
              )
            }
            return (
              <li
                key={step.id}
                data-state={step.done ? 'done' : turn.status}
                className="flex items-center gap-2 py-0.5"
              >
                {step.done ? (
                  <Check size={12} className="shrink-0 text-[var(--ok)]" />
                ) : running ? (
                  <span
                    aria-hidden
                    className="h-2 w-2 shrink-0 rounded-full bg-[var(--signal)] motion-safe:animate-pulse"
                  />
                ) : (
                  <Circle size={10} className="shrink-0 text-[var(--ink-3)]" />
                )}
                <span className={step.done ? 'text-[var(--ink-2)]' : 'text-[var(--ink)]'}>
                  {step.label || agentCopy(locale, step.kind)}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

export const AgentStreamTimeline = AgentStepTimeline
