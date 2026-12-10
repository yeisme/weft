import { create } from 'zustand'
import type { AudioTrackDTO } from '../api/endpoints/audio'

export type RepeatMode = 'off' | 'all' | 'one'
export type PlaybackSpeed = 0.75 | 1 | 1.25 | 1.5 | 2
export type NowPlayingSheetTab = 'player' | 'lyrics' | 'queue'

export interface LrcLine {
  timeSec: number
  text: string
  subText?: string
}

const LRC_TIME_RE = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g

export function parseLrcLyrics(raw: string): LrcLine[] {
  if (!raw || !raw.trim()) return []
  const lines: LrcLine[] = []
  for (const rawLine of raw.replace(/\r\n/g, '\n').split('\n')) {
    const timestamps: number[] = []
    let match: RegExpExecArray | null
    LRC_TIME_RE.lastIndex = 0
    while ((match = LRC_TIME_RE.exec(rawLine)) !== null) {
      const min = Number(match[1])
      const sec = Number(match[2])
      const fracRaw = match[3] ?? ''
      const frac = fracRaw ? Number(fracRaw.padEnd(3, '0')) / 1000 : 0
      timestamps.push(min * 60 + sec + frac)
    }
    const cleanText = rawLine.replace(LRC_TIME_RE, '').trim()
    if (!cleanText || timestamps.length === 0) continue
    const [primary, secondary] = cleanText.split(' / ').map((s) => s.trim())
    for (const timeSec of timestamps) {
      lines.push({
        timeSec,
        text: primary || cleanText,
        ...(secondary ? { subText: secondary } : {}),
      })
    }
  }
  lines.sort((a, b) => a.timeSec - b.timeSec)
  return lines
}

export function findActiveLrcIndex(lines: LrcLine[], currentTimeSec: number): number {
  if (lines.length === 0) return -1
  let active = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeSec <= currentTimeSec + 0.12) active = i
    else break
  }
  return active
}

export interface AudioPlayerState {
  queue: AudioTrackDTO[]
  currentIndex: number
  playing: boolean
  currentTimeSec: number
  durationSec: number
  pendingSeekSec: number | null
  volume: number
  muted: boolean
  playbackRate: PlaybackSpeed
  shuffle: boolean
  repeat: RepeatMode
  loopA: number | null
  loopB: number | null
  sheetOpen: boolean
  sheetTab: NowPlayingSheetTab

  currentTrack: () => AudioTrackDTO | null
  playTrack: (track: AudioTrackDTO, queue?: AudioTrackDTO[]) => void
  playQueue: (tracks: AudioTrackDTO[], startIndex?: number, shuffle?: boolean) => void
  togglePlay: () => void
  setPlaying: (playing: boolean) => void
  next: (auto?: boolean) => void
  prev: () => void
  seekTo: (sec: number) => void
  clearPendingSeek: () => void
  setTime: (currentTimeSec: number, durationSec?: number) => void
  setVolume: (volume: number) => void
  toggleMuted: () => void
  setPlaybackRate: (rate: PlaybackSpeed) => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  setLoopPoint: () => void
  clearLoop: () => void
  openSheet: (tab?: NowPlayingSheetTab) => void
  closeSheet: () => void
  setSheetTab: (tab: NowPlayingSheetTab) => void
  updateTrackInQueue: (track: AudioTrackDTO) => void
  stopAndClear: () => void
}

const VOLUME_STORAGE_KEY = 'weft-audio-volume'

function loadVolume(): number {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(VOLUME_STORAGE_KEY) : null
    const val = raw ? Number(raw) : 0.85
    return Number.isFinite(val) && val >= 0 && val <= 1 ? val : 0.85
  } catch {
    return 0.85
  }
}

export const useAudioPlayerStore = create<AudioPlayerState>((set, get) => ({
  queue: [],
  currentIndex: -1,
  playing: false,
  currentTimeSec: 0,
  durationSec: 0,
  pendingSeekSec: null,
  volume: loadVolume(),
  muted: false,
  playbackRate: 1,
  shuffle: false,
  repeat: 'all',
  loopA: null,
  loopB: null,
  sheetOpen: false,
  sheetTab: 'player',

  currentTrack: () => {
    const { queue, currentIndex } = get()
    return currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null
  },

  playTrack: (track, queue) => {
    const state = get()
    const current = state.currentTrack()
    if (current?.asset_id === track.asset_id && !queue) {
      set({ playing: !state.playing })
      return
    }
    const nextQueue = queue && queue.length > 0 ? queue : state.queue.length > 0 && state.queue.some((t) => t.asset_id === track.asset_id) ? state.queue : [track]
    const idx = Math.max(0, nextQueue.findIndex((t) => t.asset_id === track.asset_id))
    set({
      queue: nextQueue,
      currentIndex: idx,
      playing: true,
      currentTimeSec: 0,
      durationSec: track.duration_ms > 0 ? track.duration_ms / 1000 : 0,
      pendingSeekSec: 0,
      loopA: null,
      loopB: null,
    })
  },

  playQueue: (tracks, startIndex = 0, shuffle) => {
    if (tracks.length === 0) return
    const nextShuffle = shuffle ?? get().shuffle
    const idx = nextShuffle
      ? Math.floor(Math.random() * tracks.length)
      : Math.max(0, Math.min(tracks.length - 1, startIndex))
    const target = tracks[idx]
    set({
      queue: tracks,
      currentIndex: idx,
      shuffle: nextShuffle,
      playing: true,
      currentTimeSec: 0,
      durationSec: target.duration_ms > 0 ? target.duration_ms / 1000 : 0,
      pendingSeekSec: 0,
      loopA: null,
      loopB: null,
    })
  },

  togglePlay: () => {
    const state = get()
    if (!state.currentTrack()) return
    set({ playing: !state.playing })
  },

  setPlaying: (playing) => set({ playing }),

  next: (auto = false) => {
    const { queue, currentIndex, shuffle, repeat } = get()
    if (queue.length === 0) return
    if (auto && repeat === 'one') {
      set({ currentTimeSec: 0, pendingSeekSec: 0, playing: true })
      return
    }
    let nextIdx = currentIndex + 1
    if (shuffle && queue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * queue.length)
      } while (nextIdx === currentIndex)
    } else if (nextIdx >= queue.length) {
      if (repeat === 'all' || !auto) nextIdx = 0
      else {
        set({ playing: false })
        return
      }
    }
    const target = queue[nextIdx]
    set({
      currentIndex: nextIdx,
      playing: true,
      currentTimeSec: 0,
      durationSec: target.duration_ms > 0 ? target.duration_ms / 1000 : 0,
      pendingSeekSec: 0,
      loopA: null,
      loopB: null,
    })
  },

  prev: () => {
    const { queue, currentIndex, currentTimeSec } = get()
    if (queue.length === 0) return
    if (currentTimeSec > 3) {
      set({ currentTimeSec: 0, pendingSeekSec: 0 })
      return
    }
    const prevIdx = currentIndex <= 0 ? queue.length - 1 : currentIndex - 1
    const target = queue[prevIdx]
    set({
      currentIndex: prevIdx,
      playing: true,
      currentTimeSec: 0,
      durationSec: target.duration_ms > 0 ? target.duration_ms / 1000 : 0,
      pendingSeekSec: 0,
      loopA: null,
      loopB: null,
    })
  },

  seekTo: (sec) => {
    const clamped = Math.max(0, sec)
    set({ currentTimeSec: clamped, pendingSeekSec: clamped })
  },

  clearPendingSeek: () => set({ pendingSeekSec: null }),

  setTime: (currentTimeSec, durationSec) =>
    set({
      currentTimeSec,
      ...(durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
        ? { durationSec }
        : {}),
    }),

  setVolume: (volume) => {
    const clamped = Math.max(0, Math.min(1, volume))
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped))
    } catch {
      // ignore storage errors
    }
    set({ volume: clamped, muted: clamped === 0 })
  },

  toggleMuted: () => set((s) => ({ muted: !s.muted })),
  setPlaybackRate: (playbackRate) => set({ playbackRate }),
  toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle })),
  cycleRepeat: () =>
    set((s) => ({
      repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off',
    })),

  setLoopPoint: () => {
    const { loopA, loopB, currentTimeSec } = get()
    if (loopA === null) {
      set({ loopA: currentTimeSec, loopB: null })
    } else if (loopB === null) {
      if (currentTimeSec > loopA + 0.5) set({ loopB: currentTimeSec })
      else set({ loopA: currentTimeSec, loopB: null })
    } else {
      set({ loopA: null, loopB: null })
    }
  },

  clearLoop: () => set({ loopA: null, loopB: null }),

  openSheet: (tab) =>
    set((s) => ({ sheetOpen: true, sheetTab: tab ?? s.sheetTab })),
  closeSheet: () => set({ sheetOpen: false }),
  setSheetTab: (sheetTab) => set({ sheetTab }),

  updateTrackInQueue: (track) =>
    set((s) => ({
      queue: s.queue.map((item) => (item.asset_id === track.asset_id ? track : item)),
    })),

  stopAndClear: () =>
    set({
      queue: [],
      currentIndex: -1,
      playing: false,
      currentTimeSec: 0,
      durationSec: 0,
      pendingSeekSec: null,
      loopA: null,
      loopB: null,
      sheetOpen: false,
    }),
}))
