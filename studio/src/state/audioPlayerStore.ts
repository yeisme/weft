import { create } from 'zustand'
import type { AudioTrackDTO } from '../api/endpoints/audio'
import {
  loadSavedEqPreset,
  saveEqPreset,
  type AudioEqPreset,
} from '../features/music/audioEqEngine'
import { useI18nStore } from '../i18n'
import { translateM20ShellAi } from '../i18n/m20ShellAiCopy'
import { useUIStore } from './ui'
export { findActiveLrcIndex, parseLrcLyrics, type LrcLine } from '../features/music/lrc'

export type RepeatMode = 'off' | 'all' | 'one'
export type PlaybackSpeed = 0.75 | 1 | 1.25 | 1.5 | 2
export type NowPlayingSheetTab = 'player' | 'vinyl' | 'lyrics' | 'queue'
export type SleepTimerMode = 'off' | 'minutes' | 'end_of_track'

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
  eqPreset: AudioEqPreset
  sheetOpen: boolean
  sheetTab: NowPlayingSheetTab
  sleepTimerMode: SleepTimerMode
  sleepTimerEndAt: number | null
  sleepTimerDurationMs: number | null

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
  setLoopA: (sec?: number) => void
  setLoopB: (sec?: number) => void
  clearLoop: () => void
  setEqPreset: (preset: AudioEqPreset) => void
  openSheet: (tab?: NowPlayingSheetTab) => void
  closeSheet: () => void
  setSheetTab: (tab: NowPlayingSheetTab) => void
  setSleepTimer: (mode: 'off' | 'end_of_track' | number) => void
  clearSleepTimer: () => void
  updateTrackInQueue: (track: AudioTrackDTO) => void
  stopAndClear: () => void
}

const VOLUME_STORAGE_KEY = 'weft-audio-volume'
let sleepTimerHandle: ReturnType<typeof setTimeout> | null = null

function clearSleepTimeout() {
  if (sleepTimerHandle !== null) {
    clearTimeout(sleepTimerHandle)
    sleepTimerHandle = null
  }
}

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
  eqPreset: loadSavedEqPreset(),
  sheetOpen: false,
  sheetTab: 'player',
  sleepTimerMode: 'off',
  sleepTimerEndAt: null,
  sleepTimerDurationMs: null,

  currentTrack: () => {
    const { queue, currentIndex } = get()
    return currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null
  },

  playTrack: (track, queue) => {
    const state = get()
    const current = state.currentTrack()
    if (current?.asset_id === track.asset_id && !queue) {
      state.togglePlay()
      return
    }
    const nextQueue =
      queue && queue.length > 0
        ? queue
        : state.queue.length > 0 && state.queue.some((t) => t.asset_id === track.asset_id)
          ? state.queue
          : [track]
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
    const nextPlaying = !state.playing
    if (!nextPlaying && state.sleepTimerEndAt !== null && Date.now() >= state.sleepTimerEndAt) {
      clearSleepTimeout()
      set({ playing: false, sleepTimerMode: 'off', sleepTimerEndAt: null, sleepTimerDurationMs: null })
      return
    }
    set({ playing: nextPlaying })
  },

  setPlaying: (playing) => {
    const state = get()
    if (!playing && state.sleepTimerEndAt !== null && Date.now() >= state.sleepTimerEndAt) {
      clearSleepTimeout()
      set({ playing: false, sleepTimerMode: 'off', sleepTimerEndAt: null, sleepTimerDurationMs: null })
      return
    }
    set({ playing })
  },

  next: (auto = false) => {
    const { queue, currentIndex, shuffle, repeat, sleepTimerMode } = get()
    if (queue.length === 0) return
    if (auto && sleepTimerMode === 'end_of_track') {
      clearSleepTimeout()
      set({ playing: false, sleepTimerMode: 'off', sleepTimerEndAt: null, sleepTimerDurationMs: null })
      return
    }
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

  setLoopA: (sec) => {
    const target = Math.max(0, sec ?? get().currentTimeSec)
    const { loopB } = get()
    set({
      loopA: target,
      loopB: loopB !== null && loopB > target + 0.5 ? loopB : null,
    })
  },

  setLoopB: (sec) => {
    const target = Math.max(0, sec ?? get().currentTimeSec)
    const { loopA } = get()
    if (loopA === null) {
      set({ loopA: Math.max(0, target - 2), loopB: target })
      return
    }
    if (target > loopA + 0.5) {
      set({ loopB: target })
    }
  },

  clearLoop: () => set({ loopA: null, loopB: null }),

  setEqPreset: (eqPreset) => {
    saveEqPreset(eqPreset)
    set({ eqPreset })
  },

  openSheet: (tab) => set((s) => ({ sheetOpen: true, sheetTab: tab ?? s.sheetTab })),
  closeSheet: () => set({ sheetOpen: false }),
  setSheetTab: (sheetTab) => set({ sheetTab }),

  setSleepTimer: (mode) => {
    clearSleepTimeout()
    if (mode === 'off') {
      set({ sleepTimerMode: 'off', sleepTimerEndAt: null, sleepTimerDurationMs: null })
      return
    }
    if (mode === 'end_of_track') {
      set({ sleepTimerMode: 'end_of_track', sleepTimerEndAt: null, sleepTimerDurationMs: null })
      return
    }
    const durationMs = Math.max(1, mode) * 60_000
    const endAt = Date.now() + durationMs
    sleepTimerHandle = setTimeout(() => {
      sleepTimerHandle = null
      set({ playing: false, sleepTimerMode: 'off', sleepTimerEndAt: null, sleepTimerDurationMs: null })
      useUIStore.getState().pushToast({
        tone: 'info',
        title: translateM20ShellAi(useI18nStore.getState().locale, 'sleepTimerEndedToast'),
      })
    }, durationMs)
    set({ sleepTimerMode: 'minutes', sleepTimerEndAt: endAt, sleepTimerDurationMs: durationMs })
  },

  clearSleepTimer: () => {
    clearSleepTimeout()
    set({ sleepTimerMode: 'off', sleepTimerEndAt: null, sleepTimerDurationMs: null })
  },

  updateTrackInQueue: (track) =>
    set((s) => ({
      queue: s.queue.map((item) => (item.asset_id === track.asset_id ? track : item)),
    })),

  stopAndClear: () => {
    clearSleepTimeout()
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
      sleepTimerMode: 'off',
      sleepTimerEndAt: null,
      sleepTimerDurationMs: null,
    })
  },
}))
