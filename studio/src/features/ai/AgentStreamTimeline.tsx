import { useState } from 'react'
import { AlertCircle, Ban, Check, ChevronDown, Circle, Wrench, XCircle } from 'lucide-react'
import { Disclosure } from '../../components/ui/Disclosure'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useI18n } from '../../i18n'
import { parseStepStatus } from '../../state/agentRunStore'
import { RefusedPill } from './AgentRunTimeline'
import type { StreamTurn } from './agentStream'

export function AgentStepTimeline({ turn, inThread = false }: { turn: StreamTurn; inThread?: boolean }) {
  const { locale } = useI18n()
  const [override, setOverride] = useState<boolean | null>(null)
  const running = turn.status === 'running'
  const toolCount = turn.steps.filter((s) => s.kind === 'tool').length
  const open = override ?? (running && !inThread)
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
            className="h-1.5 w-1.5 rounded-full bg-[var(--signal)] "
          />
        )}
        <ChevronDown
          size={12}
          className={`transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
        />
        <span>
          {agentCopy(locale, 'steps')} · {turn.steps.length}
          {toolCount > 0 && !inThread ? ` (${toolCount} ${locale === 'zh-CN' ? '工具' : 'tools'})` : ''}
        </span>
      </button>
      {open && (
        <ol className="space-y-1 border-l border-[var(--line)] pl-3">
          {turn.steps.map((step) => {
            if (step.kind === 'tool') {
              // Stream and saved messages carry the daemon's own status text.
              const status = parseStepStatus(step.status, 'ok')
              const state = status === 'error' || status === 'denied' || status === 'cancelled' ? status : 'done'
              return (
                <li
                  key={step.id}
                  data-testid={`agent-tool-step-${step.toolName || 'tool'}`}
                  data-state={state}
                  className="py-0.5"
                >
                  <Disclosure
                    variant="ghost"
                    icon={
                      state === 'error' ? (
                        <AlertCircle size={12} className="text-[var(--danger)]" />
                      ) : state === 'denied' ? (
                        <Ban size={12} className="text-[var(--ink-2)]" aria-hidden="true" />
                      ) : state === 'cancelled' ? (
                        <XCircle size={12} className="text-[var(--ink-3)]" />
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
                      <>
                        {state === 'denied' && <RefusedPill locale={locale} />}
                        {typeof step.durationMs === 'number' && (
                          <span className="font-mono text-[9.5px] text-[var(--ink-3)] tabular-nums">
                            {step.durationMs}ms
                          </span>
                        )}
                      </>
                    }
                    summaryClassName="!px-2 !py-1"
                    contentClassName="!px-2 !py-1.5"
                  >
                    {state === 'denied' ? (
                      // What the daemon sends with a refusal is an internal note, so say it in our own words.
                      <p className="text-[10.5px] leading-relaxed text-[var(--ink-2)]">{agentCopy(locale, 'refusedNote')}</p>
                    ) : step.outputPreview ? (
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
                    className="h-2 w-2 shrink-0 rounded-full bg-[var(--signal)] "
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
