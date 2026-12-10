import type { AudioTrackDTO } from '../../api/endpoints/audio'
import type { MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'

export type EnqueueOutcome = 'started' | 'added' | 'next' | 'duplicate'

/**
 * Queue editing on top of the shared player store (which only exposes play/skip primitives).
 * The current track is never disturbed: its object identity and index stay valid, so the
 * audio engine does not reload or restart.
 */
export function enqueueTracks(
  tracks: readonly AudioTrackDTO[],
  where: 'end' | 'next',
): EnqueueOutcome {
  if (tracks.length === 0) return 'duplicate'
  const store = useAudioPlayerStore
  const state = store.getState()

  // Nothing is playing yet: queueing something is the same as starting it.
  if (state.queue.length === 0 || state.currentIndex < 0) {
    state.playQueue([...tracks])
    return 'started'
  }

  if (where === 'end') {
    const known = new Set(state.queue.map((item) => item.asset_id))
    const fresh = tracks.filter((track) => !known.has(track.asset_id))
    if (fresh.length === 0) return 'duplicate'
    store.setState({ queue: [...state.queue, ...fresh] })
    return 'added'
  }

  // "Play next": pull any existing copies out, then insert right after the current track.
  const currentId = state.queue[state.currentIndex]?.asset_id
  const incoming = tracks.filter((track) => track.asset_id !== currentId)
  if (incoming.length === 0) return 'duplicate'
  const incomingIds = new Set(incoming.map((track) => track.asset_id))
  const rest = state.queue.filter((item) => !incomingIds.has(item.asset_id))
  const currentIndex = rest.findIndex((item) => item.asset_id === currentId)
  store.setState({
    queue: [...rest.slice(0, currentIndex + 1), ...incoming, ...rest.slice(currentIndex + 1)],
    currentIndex,
  })
  return 'next'
}

/** `enqueueTracks` plus a toast, so every "Add to queue" / "Play next" entry point behaves the same. */
export function queueWithFeedback(
  tracks: readonly AudioTrackDTO[],
  where: 'end' | 'next',
  t: MusicMobileT,
): EnqueueOutcome {
  const outcome = enqueueTracks(tracks, where)
  const message =
    outcome === 'duplicate'
      ? t('alreadyQueued')
      : outcome === 'next'
        ? t('playNextToast')
        : outcome === 'added'
          ? t('queuedToast')
          : null
  if (message) useUIStore.getState().pushToast({ tone: 'info', title: message })
  return outcome
}
