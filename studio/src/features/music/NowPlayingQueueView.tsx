import { useEffect, useRef } from 'react'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { formatTrackLength } from './musicFormat'
import { useMusicName } from './trackWords'
import './musicCraft.css'

/** What plays next, in its order: the same lines as in the library, the one that plays now marked and in sight. */
export function NowPlayingQueueView() {
  const t = useMusicMobileT()
  const named = useMusicName()
  const queue = useAudioPlayerStore((state) => state.queue)
  const currentIndex = useAudioPlayerStore((state) => state.currentIndex)
  const playing = useAudioPlayerStore((state) => state.playing)
  const playTrack = useAudioPlayerStore((state) => state.playTrack)
  const currentRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: 'center' })
  }, [])

  return (
    <section className="weft-queue">
      <h2 data-testid="queue-heading"><span>{t('queue')}</span><small>{queue.length}</small></h2>
      <ol data-testid="queue-list">
        {queue.map((item, index) => {
          const current = index === currentIndex
          return (
            <li key={`${item.asset_id}-${index}`} ref={current ? currentRef : undefined} data-current={current || undefined} className="weft-line weft-track">
              <span className="weft-track-no" aria-hidden="true">
                {current ? <span className="music-equalizer" data-playing={playing ? 'true' : 'false'}><i /><i /><i /></span> : <b>{index + 1}</b>}
              </span>
              <span className="weft-track-name">
                <button type="button" className="weft-line-reach" aria-current={current ? 'true' : undefined} onClick={() => playTrack(item)}>{item.title}</button>
                <small>{named(item.artist)}</small>
              </span>
              <span className="weft-track-time">{formatTrackLength(item.duration_ms)}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
