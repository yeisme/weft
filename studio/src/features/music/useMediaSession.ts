import { useEffect } from 'react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { givenName } from './trackWords'

const SEEK_OFFSET_SEC = 10
/** Lock-screen position is refreshed every N seconds of playback (and on any play/pause/track change). */
const POSITION_BUCKET_SEC = 5

function getSession(): MediaSession | null {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator
    ? navigator.mediaSession
    : null
}

function guarded(run: () => void) {
  try {
    run()
  } catch {
    // Some browsers throw for actions or states they do not support; none of it is fatal.
  }
}

/**
 * Lock screen / notification / headset-key integration. Everything is a no-op where
 * `navigator.mediaSession` (or `MediaMetadata`) is missing, e.g. jsdom and older WebViews.
 */
export function useMediaSession(track: AudioTrackDTO | null, playing: boolean): void {
  useEffect(() => {
    const session = getSession()
    if (!session) return
    if (!track || typeof MediaMetadata === 'undefined') {
      session.metadata = null
      return
    }
    session.metadata = new MediaMetadata({
      title: track.title,
      artist: givenName(track.artist),
      album: givenName(track.album),
      artwork: track.cover_url ? [{ src: track.cover_url, sizes: '512x512' }] : [],
    })
  }, [track])

  useEffect(() => {
    const session = getSession()
    if (session) session.playbackState = track ? (playing ? 'playing' : 'paused') : 'none'
  }, [track, playing])

  // Handlers read live store state, so they are registered once.
  useEffect(() => {
    const session = getSession()
    if (!session) return
    const state = () => useAudioPlayerStore.getState()
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => state().setPlaying(true)],
      ['pause', () => state().setPlaying(false)],
      ['stop', () => state().setPlaying(false)],
      ['previoustrack', () => state().prev()],
      ['nexttrack', () => state().next()],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number') state().seekTo(details.seekTime)
        },
      ],
      [
        'seekbackward',
        (details) => state().seekTo(state().currentTimeSec - (details.seekOffset ?? SEEK_OFFSET_SEC)),
      ],
      [
        'seekforward',
        (details) => state().seekTo(state().currentTimeSec + (details.seekOffset ?? SEEK_OFFSET_SEC)),
      ],
    ]
    for (const [action, handler] of handlers) guarded(() => session.setActionHandler(action, handler))
    return () => {
      for (const [action] of handlers) guarded(() => session.setActionHandler(action, null))
    }
  }, [])

  useEffect(() => {
    const session = getSession()
    if (!session || typeof session.setPositionState !== 'function') return
    const push = () => {
      const { currentTimeSec, durationSec, playbackRate } = useAudioPlayerStore.getState()
      if (!(durationSec > 0)) return
      guarded(() =>
        session.setPositionState({
          duration: durationSec,
          playbackRate,
          position: Math.min(Math.max(currentTimeSec, 0), durationSec),
        }),
      )
    }
    push()
    let lastBucket = -1
    return useAudioPlayerStore.subscribe((state) => {
      const bucket = Math.floor(state.currentTimeSec / POSITION_BUCKET_SEC)
      if (bucket === lastBucket) return
      lastBucket = bucket
      push()
    })
  }, [track, playing])
}
