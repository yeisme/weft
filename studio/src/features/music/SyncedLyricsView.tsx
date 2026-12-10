import { useEffect, useMemo, useRef } from 'react'
import { findActiveLrcIndex, parseLrcLyrics } from '../../state/audioPlayerStore'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'

interface SyncedLyricsViewProps {
  raw: string
  currentTime: number
  onSeek: (seconds: number) => void
}

/** How long auto-follow stays paused after the user scrolls the lyrics by hand. */
const MANUAL_SCROLL_GRACE_MS = 3000

function lineClass(distance: number, isActive: boolean): string {
  if (isActive) return 'origin-left scale-100 font-bold text-[var(--ink)]'
  if (distance === 1) return 'origin-left scale-[0.94] font-semibold text-[var(--ink-2)]'
  return 'origin-left scale-[0.9] font-medium text-[var(--ink-2)] blur-[1.2px] opacity-40'
}

/**
 * Depth-of-field lyrics: the active line is bold and crisp, its neighbours are gently dimmed and
 * everything further away is softly blurred. Tapping any synced line seeks straight to it.
 * Plain (un-timestamped) lyrics are still shown, just not seekable.
 */
export function SyncedLyricsView({ raw, currentTime, onSeek }: SyncedLyricsViewProps) {
  const t = useMusicMobileT()
  const lines = useMemo(() => parseLrcLyrics(raw), [raw])
  const active = findActiveLrcIndex(lines, currentTime)
  const activeRef = useRef<HTMLButtonElement>(null)
  const pausedUntil = useRef(0)

  useEffect(() => {
    if (active < 0 || Date.now() < pausedUntil.current) return
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    activeRef.current?.scrollIntoView?.({
      block: 'center',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  }, [active])

  const holdAutoFollow = () => {
    pausedUntil.current = Date.now() + MANUAL_SCROLL_GRACE_MS
  }

  if (lines.length === 0) {
    const plain = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (plain.length === 0) {
      return (
        <div
          data-testid="synced-lyrics-empty"
          className="flex min-h-48 items-center justify-center text-sm text-[var(--ink-2)]"
        >
          {t('noLyrics')}
        </div>
      )
    }
    return (
      <div data-testid="plain-lyrics" className="space-y-3 px-1 py-8 text-xl font-semibold text-[var(--ink)]">
        {plain.map((line, index) => (
          <p key={`${index}-${line}`}>{line}</p>
        ))}
      </div>
    )
  }

  return (
    <div
      data-testid="synced-lyrics"
      onWheel={holdAutoFollow}
      onTouchMove={holdAutoFollow}
      className="space-y-5 px-1 py-[22vh]"
    >
      {lines.map((line, index) => {
        const isActive = index === active
        return (
          <button
            key={`${line.timeSec}-${index}`}
            ref={isActive ? activeRef : undefined}
            type="button"
            aria-current={isActive ? 'true' : undefined}
            data-lyric-state={isActive ? 'active' : Math.abs(index - active) === 1 ? 'near' : 'far'}
            onClick={() => {
              pausedUntil.current = 0
              onSeek(line.timeSec)
            }}
            className={`block w-full text-left text-2xl leading-snug transition-all duration-300 ${lineClass(
              Math.abs(index - active),
              isActive,
            )}`}
          >
            <span>{line.text}</span>
            {line.subText && (
              <span className="mt-1 block text-base font-medium text-[var(--ink-2)]">
                {line.subText}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
