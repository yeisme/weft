import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckSquare, Image as ImageIcon, Search, Square, X } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { findActiveLrcIndex, parseLrcLyrics } from './lrc'
import { LyricPosterModal } from './LyricPosterModal'
import { formatClock } from './musicFormat'

interface SyncedLyricsViewProps {
  raw: string
  currentTime: number
  onSeek: (seconds: number) => void
  track?: AudioTrackDTO
}

/** How long auto-follow stays paused after the user scrolls the lyrics by hand. */
const MANUAL_SCROLL_GRACE_MS = 3000
const MAX_SELECTED_LINES = 4

function lineClass(distance: number, isActive: boolean, selectMode: boolean): string {
  if (selectMode) return 'origin-left scale-100 font-semibold text-[var(--ink)]'
  if (isActive) return 'origin-left scale-100 font-bold text-[var(--ink)]'
  if (distance === 1) return 'origin-left scale-[0.94] font-semibold text-[var(--ink-2)]'
  return 'origin-left scale-[0.9] font-medium text-[var(--ink-2)] blur-[1.2px] opacity-40'
}

/**
 * Depth-of-field lyrics: the active line is bold and crisp, its neighbours are gently dimmed and
 * everything further away is softly blurred. Tapping any synced line seeks straight to it.
 * Plain (un-timestamped) lyrics are still shown, just not seekable.
 */
export function SyncedLyricsView({ raw, currentTime, onSeek, track }: SyncedLyricsViewProps) {
  const t = useMusicMobileT()
  const tM18 = useM18MusicT()
  const tM20 = useM20ShellAiT()
  const [filterQuery, setFilterQuery] = useState('')
  const lines = useMemo(() => parseLrcLyrics(raw), [raw])
  const active = findActiveLrcIndex(lines, currentTime)
  const activeRef = useRef<HTMLButtonElement>(null)
  const pausedUntil = useRef(0)

  const selectionKey = `${track?.asset_id ?? ''}:${raw}`
  const [selection, setSelection] = useState<{
    key: string
    mode: boolean
    indices: number[]
    posterOpen: boolean
  }>({ key: selectionKey, mode: false, indices: [], posterOpen: false })

  const selectMode = selection.key === selectionKey ? selection.mode : false
  const selectedIndices = selection.key === selectionKey ? selection.indices : []
  const posterOpen = selection.key === selectionKey ? selection.posterOpen : false

  const setSelectMode = (mode: boolean) =>
    setSelection({ key: selectionKey, mode, indices: mode ? selectedIndices : [], posterOpen: false })
  const setPosterOpen = (open: boolean) =>
    setSelection((prev) => ({
      key: selectionKey,
      mode: prev.key === selectionKey ? prev.mode : false,
      indices: prev.key === selectionKey ? prev.indices : [],
      posterOpen: open,
    }))

  useEffect(() => {
    if (selectMode || active < 0 || Date.now() < pausedUntil.current) return
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    activeRef.current?.scrollIntoView?.({
      block: 'center',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  }, [active, selectMode])

  const holdAutoFollow = () => {
    pausedUntil.current = Date.now() + MANUAL_SCROLL_GRACE_MS
  }

  const toggleIndex = (idx: number) => {
    setSelection((prev) => {
      const current = prev.key === selectionKey ? prev.indices : []
      const next = current.includes(idx)
        ? current.filter((item) => item !== idx)
        : current.length >= MAX_SELECTED_LINES
          ? current
          : [...current, idx].sort((a, b) => a - b)
      return { key: selectionKey, mode: true, indices: next, posterOpen: false }
    })
  }

  const normalizedFilter = filterQuery.trim().toLowerCase()
  const visibleEntries = useMemo(
    () =>
      lines
        .map((line, index) => ({ line, index }))
        .filter(
          ({ line }) =>
            !normalizedFilter ||
            line.text.toLowerCase().includes(normalizedFilter) ||
            (line.subText?.toLowerCase().includes(normalizedFilter) ?? false),
        ),
    [lines, normalizedFilter],
  )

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

  const selectedLines = selectedIndices.map((idx) => lines[idx]).filter(Boolean)

  return (
    <div onWheel={holdAutoFollow} onTouchMove={holdAutoFollow}>
      <div className="mb-3 flex flex-wrap items-center gap-2 px-1">
        <div className="relative min-w-[180px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-3)]"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="lyrics-filter-input"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={tM20('lyricsFilterPlaceholder')}
            aria-label={tM20('lyricsFilterPlaceholder')}
            className="h-8 w-full rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/70 pl-8 pr-7 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:outline-none"
          />
          {filterQuery && (
            <button
              type="button"
              data-testid="lyrics-filter-clear"
              aria-label={tM20('lyricsClearFilter')}
              onClick={() => setFilterQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <span className="text-[11px] text-[var(--ink-3)]">{tM20('lyricsSeekHint')}</span>
      </div>

      {track && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          {selectMode ? (
            <>
              <span className="text-xs font-medium text-[var(--ink-2)]">
                {tM18('selectLyricsHint')} · {tM18('selectedLinesCount', { count: selectedIndices.length })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectMode(false)}
                  className="h-8 rounded-full px-3 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
                >
                  {tM18('cancelSelect')}
                </button>
                <button
                  type="button"
                  data-testid="create-lyric-poster-btn"
                  disabled={selectedLines.length === 0}
                  onClick={() => setPosterOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-40"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  {tM18('createPoster')}
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              data-testid="select-lyrics-mode-btn"
              onClick={() => setSelectMode(true)}
              className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bg-well)] px-3 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              {tM18('selectLyrics')}
            </button>
          )}
        </div>
      )}

      <div
        data-testid="synced-lyrics"
        className="space-y-5 px-1 py-[18vh]"
      >
        {visibleEntries.length === 0 ? (
          <p data-testid="lyrics-no-match" className="py-10 text-center text-sm text-[var(--ink-2)]">
            {tM20('lyricsNoMatch')}
          </p>
        ) : (
          visibleEntries.map(({ line, index }) => {
            const isActive = index === active
            const isSelected = selectedIndices.includes(index)
            return (
              <button
                key={`${line.timeSec}-${index}`}
                ref={isActive ? activeRef : undefined}
                type="button"
                role={selectMode ? 'checkbox' : undefined}
                aria-checked={selectMode ? isSelected : undefined}
                aria-current={!selectMode && isActive ? 'true' : undefined}
                data-lyric-state={isActive ? 'active' : Math.abs(index - active) === 1 ? 'near' : 'far'}
                onClick={() => {
                  if (selectMode) {
                    toggleIndex(index)
                    return
                  }
                  pausedUntil.current = 0
                  onSeek(line.timeSec)
                }}
                className={`flex w-full items-start gap-3 text-left text-2xl leading-snug transition-[transform,scale,opacity,filter] duration-[var(--dur-drawer)] ease-[var(--ease-spring)] ${lineClass(
                  Math.abs(index - active),
                  isActive,
                  selectMode,
                )}`}
              >
                {selectMode && (
                  <span className="mt-1 shrink-0 text-[var(--signal)]">
                    {isSelected ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5 text-[var(--ink-3)]" />}
                  </span>
                )}
                <span className="mt-2 shrink-0 font-mono text-[11px] font-normal tabular-nums text-[var(--ink-3)]">
                  {formatClock(line.timeSec)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block">{line.text}</span>
                  {line.subText && (
                    <span className="mt-1 block text-base font-medium text-[var(--ink-2)]">
                      {line.subText}
                    </span>
                  )}
                </span>
              </button>
            )
          })
        )}
      </div>

      {track && (
        <LyricPosterModal
          open={posterOpen}
          track={track}
          lines={selectedLines}
          onClose={() => setPosterOpen(false)}
        />
      )}
    </div>
  )
}
