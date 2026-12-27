import { useEffect, useRef } from 'react'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { formatTrackLength } from './musicFormat'
import { useMusicName } from './trackWords'

/** Live queue (reactive to reorder / enqueue), with the current track marked and scrolled into view. */
export function NowPlayingQueueView() {
  const t = useMusicMobileT()
  const named = useMusicName()
  const queue = useAudioPlayerStore((state) => state.queue)
  const currentIndex = useAudioPlayerStore((state) => state.currentIndex)
  const playing = useAudioPlayerStore((state) => state.playing)
  const playTrack = useAudioPlayerStore((state) => state.playTrack)
  const currentRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: 'center' })
  }, [])

  return (
    <div className="mx-auto w-full max-w-xl pb-4">
      <h2
        data-testid="queue-heading"
        className="mb-2 flex items-baseline gap-2 px-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--ink-2)]"
      >
        <span>{t('queue')}</span>
        <span className="font-mono tabular-nums text-[var(--ink-3)]">{queue.length}</span>
      </h2>
      <ol
        data-testid="queue-list"
        className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-[var(--bg-surface)]/70"
      >
        {queue.map((item, index) => {
          const isCurrent = index === currentIndex
          return (
            <li key={`${item.asset_id}-${index}`}>
              <button
                ref={isCurrent ? currentRef : undefined}
                type="button"
                aria-current={isCurrent ? 'true' : undefined}
                onClick={() => playTrack(item)}
                className={`flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] ${
                  isCurrent ? 'bg-[var(--bg-active)]' : ''
                }`}
              >
                <span className="flex w-6 shrink-0 justify-center text-[var(--ink)]">
                  {isCurrent ? (
                    <span
                      className="music-equalizer"
                      data-playing={playing ? 'true' : 'false'}
                      aria-hidden="true"
                    >
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    <span className="font-mono text-xs tabular-nums text-[var(--ink-2)]">
                      {index + 1}
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-[var(--ink)]">
                    {item.title}
                  </span>
                  <span className="block truncate text-xs text-[var(--ink-2)]">{named(item.artist)}</span>
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums text-[var(--ink-2)]">
                  {formatTrackLength(item.duration_ms)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
