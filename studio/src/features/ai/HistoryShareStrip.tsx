import { useEffect, useRef } from 'react'
import { Button } from '../../components/ui/Button'
import { useModelMenuT } from '../../i18n/modelMenuCopy'
import type { AgentHistoryPreview } from '../../api/endpoints/acp'
import type { HistoryDecision } from './agentTarget'

interface HistoryShareStripProps {
  /** `preview` / `decide` come straight from `useAgentTarget`. */
  picker: { preview?: AgentHistoryPreview; decide: (decision: HistoryDecision) => void }
  className?: string
}

/**
 * The daemon asks for consent before a thread's history reaches a different provider or agent.
 * Same three answers as before, but as a strip above the composer instead of a blocking dialog,
 * so the draft stays visible while the decision is made. Escape cancels.
 */
export function HistoryShareStrip({ picker, className = '' }: HistoryShareStripProps) {
  const t = useModelMenuT()
  const rootRef = useRef<HTMLDivElement>(null)
  const info = picker.preview

  useEffect(() => {
    if (!info) return
    // The decision button takes focus so Enter / Space answer it; when the strip closes, focus goes back to the composer.
    const previous = document.activeElement
    rootRef.current?.querySelector<HTMLButtonElement>('button[data-autofocus]')?.focus({ preventScroll: true })
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [info])

  if (!info) return null
  const [before, after] = t('historyTitle', { target: '\u0000' }).split('\u0000')
  const scopes = info.scopes ?? []
  return (
    <div
      ref={rootRef} role="group" aria-label={t('historyTitle', { target: info.target })}
      data-testid="history-share-strip" data-popover-open="true"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        picker.decide('cancel')
      }}
      className={`mb-1.5 space-y-1.5 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-well)] px-3 py-2 text-xs break-words ${className}`}
    >
      <p className="font-medium text-[var(--ink)]">{before}<strong>{info.target}</strong>{after}</p>
      <p className="text-[var(--ink-2)]">{t('historySummary', { count: info.history_count, previous: info.previous_target })}</p>
      {scopes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--ink-3)]">
          <span>{t('historyScopesLabel')}</span>
          <ul className="contents">
            {scopes.map((scope) => (
              <li key={scope} className="rounded-full bg-[var(--bg-surface)] px-2 py-px text-[var(--ink-2)]">{scope}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={() => picker.decide('cancel')}>{t('historyCancel')}</Button>
        <Button size="xs" onClick={() => picker.decide('fresh')}>{t('historyFresh')}</Button>
        <Button size="xs" variant="primary" data-autofocus="" onClick={() => picker.decide('continue')}>{t('historyShare')}</Button>
      </div>
    </div>
  )
}
