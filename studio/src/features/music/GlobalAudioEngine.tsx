import { useEffect, useRef, useState } from 'react'
import { useI18nStore } from '../../i18n'
import { translateMusic } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { attachAudioEq } from './audioEqEngine'
import { createPlayReporter } from './playbackReporting'
import { setGlobalAudioElement } from './useAudioAnalyser'
import { useMediaSession } from './useMediaSession'

/** A blocked autoplay surfaces as NotAllowedError; an interrupted `play()` (new source) as AbortError. */
function startPlayback(el: HTMLAudioElement) {
  const attempt = el.play()
  if (!attempt || typeof attempt.catch !== 'function') return
  attempt.catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') return
    useAudioPlayerStore.getState().setPlaying(false)
  })
}

/**
 * The one and only `<audio>` element. Everything else (mini-player, sheet, library cards)
 * drives it through `useAudioPlayerStore`, so playback survives route changes.
 */
export function GlobalAudioEngine() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [reporter] = useState(createPlayReporter)

  const track = useAudioPlayerStore((state) => state.currentTrack())
  const playing = useAudioPlayerStore((state) => state.playing)
  const pendingSeek = useAudioPlayerStore((state) => state.pendingSeekSec)
  const playbackRate = useAudioPlayerStore((state) => state.playbackRate)
  const volume = useAudioPlayerStore((state) => state.volume)
  const muted = useAudioPlayerStore((state) => state.muted)
  const loopA = useAudioPlayerStore((state) => state.loopA)
  const loopB = useAudioPlayerStore((state) => state.loopB)
  const eqPreset = useAudioPlayerStore((state) => state.eqPreset)
  const clearPendingSeek = useAudioPlayerStore((state) => state.clearPendingSeek)
  const src = track?.audio_url ?? ''

  useMediaSession(track, playing)

  useEffect(() => {
    setGlobalAudioElement(audioRef.current)
    return () => setGlobalAudioElement(null)
  }, [])

  useEffect(() => {
    attachAudioEq(audioRef.current, eqPreset)
  }, [eqPreset, src])

  // 1. Source: only ever reload when the URL really changes (never on play/pause).
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    if (!src) {
      if (el.hasAttribute('src')) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
      return
    }
    if (el.getAttribute('src') !== src) {
      el.setAttribute('src', src)
      el.load()
    }
  }, [src])

  // 2. Pending seek. Doubles as the restart path for repeat-one and single-track loops, where the
  //    element has ended (and is therefore paused) while the store still says "playing".
  useEffect(() => {
    const el = audioRef.current
    if (!el || pendingSeek === null) return
    try {
      el.currentTime = pendingSeek
    } catch {
      // Metadata not loaded yet; the browser applies the start position once it is.
    }
    clearPendingSeek()
    if (playing && src && el.paused) startPlayback(el)
  }, [clearPendingSeek, pendingSeek, playing, src])

  // 3. Play / pause follows the store.
  useEffect(() => {
    const el = audioRef.current
    if (!el || !src) return
    if (playing) {
      if (el.paused) startPlayback(el)
    } else if (!el.paused) {
      el.pause()
    }
  }, [playing, src])

  // 4. Rate / volume. `defaultPlaybackRate` matters: `load()` resets the rate to it on every new track.
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    el.defaultPlaybackRate = playbackRate
    el.playbackRate = playbackRate
    el.volume = volume
    el.muted = muted
  }, [muted, playbackRate, src, volume])

  // 5. Element events. Handlers read live store state so they are attached exactly once.
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    const store = useAudioPlayerStore
    const currentId = () => store.getState().currentTrack()?.asset_id

    const onTimeUpdate = () => {
      if (el.seeking) return
      const { loopA: a, loopB: b } = store.getState()
      if (a !== null && b !== null && el.currentTime >= b) {
        el.currentTime = a
        return
      }
      store.getState().setTime(el.currentTime, el.duration)
      const id = currentId()
      if (id) reporter.tick(id, el.currentTime)
    }
    const onMetadata = () => store.getState().setTime(el.currentTime, el.duration)
    const onPlaying = () => {
      const id = currentId()
      if (id) reporter.start(id)
    }
    const onPause = () => {
      const id = currentId()
      if (id && !el.ended) reporter.flush(id, el.currentTime)
    }
    const onEnded = () => {
      reporter.finish()
      store.getState().next(true)
    }
    const onError = () => {
      const failing = store.getState().currentTrack()
      if (!failing || !el.getAttribute('src')) return
      useUIStore.getState().pushToast({
        tone: 'error',
        title: translateMusic(useI18nStore.getState().locale, 'playbackError', {
          title: failing.title,
        }),
      })
      store.getState().setPlaying(false)
    }

    el.addEventListener('timeupdate', onTimeUpdate)
    el.addEventListener('loadedmetadata', onMetadata)
    el.addEventListener('durationchange', onMetadata)
    el.addEventListener('playing', onPlaying)
    el.addEventListener('pause', onPause)
    el.addEventListener('ended', onEnded)
    el.addEventListener('error', onError)
    return () => {
      el.removeEventListener('timeupdate', onTimeUpdate)
      el.removeEventListener('loadedmetadata', onMetadata)
      el.removeEventListener('durationchange', onMetadata)
      el.removeEventListener('playing', onPlaying)
      el.removeEventListener('pause', onPause)
      el.removeEventListener('ended', onEnded)
      el.removeEventListener('error', onError)
    }
  }, [reporter])

  // 6. A-B loop. `timeupdate` only fires ~4x/s, so while a loop is armed we also check every frame.
  useEffect(() => {
    const el = audioRef.current
    if (!el || !playing || loopA === null || loopB === null) return
    if (typeof requestAnimationFrame !== 'function') return
    let frame = requestAnimationFrame(function guard() {
      if (el.currentTime >= loopB) el.currentTime = loopA
      frame = requestAnimationFrame(guard)
    })
    return () => cancelAnimationFrame(frame)
  }, [loopA, loopB, playing])

  return <audio ref={audioRef} data-testid="global-audio-engine" preload="metadata" className="hidden" />
}
