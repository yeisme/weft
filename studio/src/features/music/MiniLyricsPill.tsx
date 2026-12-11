import { useMemo } from 'react'
import { DynamicPill } from '../../components/ui/DynamicPill'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { findActiveLrcIndex, parseLrcLyrics } from './lrc'

const STORAGE_KEY = 'weft-mini-lyrics:v1'

export function loadMiniLyricsEnabled(): boolean {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (!raw) return false
    const parsed = JSON.parse(raw) as { v?: number; enabled?: boolean }
    return parsed.v === 1 && parsed.enabled === true
  } catch {
    return false
  }
}

export function saveMiniLyricsEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, enabled }))
    }
  } catch {
    // ignore storage errors
  }
}

export function MiniLyricsPill({ rawLyrics }: { rawLyrics: string }) {
  const currentTime = useAudioPlayerStore((s) => s.currentTimeSec)
  const lines = useMemo(() => parseLrcLyrics(rawLyrics), [rawLyrics])
  const activeIdx = findActiveLrcIndex(lines, currentTime)
  const line = activeIdx >= 0 ? lines[activeIdx] : lines[0]

  if (!line) return null

  return (
    <DynamicPill
      data-testid="mini-lyrics-pill"
      state="engaged"
      className="pointer-events-none absolute bottom-full left-1/2 mb-2 h-9 max-w-[340px] -translate-x-1/2 px-3.5 shadow-[var(--shadow-float)]"
    >
      <span
        key={`${line.timeSec}-${line.text}`}
        className="truncate text-xs font-medium text-[var(--ink)] transition-opacity duration-[var(--dur-popover)]"
      >
        {line.text}
      </span>
    </DynamicPill>
  )
}
