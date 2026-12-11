import { Repeat, X } from 'lucide-react'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { formatClock } from './musicFormat'

/**
 * A-B loop creator: supports setting Point A, Point B, and clearing the loop segment.
 * Preserves `ab-loop-bar` and `ab-loop-toggle` testids for existing player integrations.
 */
export function ABLoopControl() {
  const tMobile = useMusicMobileT()
  const t = useM20ShellAiT()
  const loopA = useAudioPlayerStore((state) => state.loopA)
  const loopB = useAudioPlayerStore((state) => state.loopB)
  const setLoopPoint = useAudioPlayerStore((state) => state.setLoopPoint)
  const setLoopA = useAudioPlayerStore((state) => state.setLoopA)
  const setLoopB = useAudioPlayerStore((state) => state.setLoopB)
  const clearLoop = useAudioPlayerStore((state) => state.clearLoop)

  const armed = loopA !== null && loopB === null
  const active = loopA !== null && loopB !== null
  const status = active
    ? tMobile('loopRange', { a: formatClock(loopA), b: formatClock(loopB) })
    : armed
      ? tMobile('loopArmed', { a: formatClock(loopA) })
      : tMobile('loopIdle')

  return (
    <div
      role="group"
      aria-label={t('abLoopTitle')}
      data-testid="ab-loop-bar"
      data-loop-state={active ? 'active' : armed ? 'armed' : 'idle'}
      className="flex w-full items-center gap-1.5 rounded-2xl border border-[var(--line-strong)] bg-[var(--bg-surface)]/70 px-3 py-2"
    >
      <Repeat className="h-4 w-4 shrink-0 text-[var(--ink)]" aria-hidden="true" />
      <p
        data-testid="ab-loop-status"
        className="min-w-0 flex-1 truncate text-left font-mono text-xs text-[var(--ink)]"
      >
        {status}
      </p>

      <button
        type="button"
        data-testid="ab-set-a"
        onClick={() => setLoopA()}
        className={`h-7 shrink-0 rounded-full px-2.5 text-xs font-medium transition-colors ${
          loopA !== null
            ? 'bg-[var(--bg-active)] text-[var(--ink)]'
            : 'bg-[var(--bg-well)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
        }`}
      >
        {t('abSetA')}
      </button>

      <button
        type="button"
        data-testid="ab-set-b"
        onClick={() => setLoopB()}
        className={`h-7 shrink-0 rounded-full px-2.5 text-xs font-medium transition-colors ${
          active
            ? 'bg-[var(--bg-active)] text-[var(--ink)]'
            : 'bg-[var(--bg-well)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
        }`}
      >
        {t('abSetB')}
      </button>

      {(armed || active) && (
        <button
          type="button"
          data-testid="ab-clear"
          aria-label={t('abClear')}
          onClick={clearLoop}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      <button
        type="button"
        data-testid="ab-loop-toggle"
        onClick={active ? clearLoop : setLoopPoint}
        className="h-7 shrink-0 rounded-full bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)]"
      >
        {active ? tMobile('loopClear') : armed ? tMobile('loopSetB') : tMobile('loopSetA')}
      </button>
    </div>
  )
}
