import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, Image as ImageIcon, Search, X } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { Button } from '../../components/ui/Button'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { findActiveLrcIndex, parseLrcLyrics } from './lrc'
import { LyricPosterModal } from './LyricPosterModal'
import { formatClock } from './musicFormat'
import './lyrics.css'

interface SyncedLyricsViewProps {
  raw: string
  currentTime: number
  onSeek: (seconds: number) => void
  track?: AudioTrackDTO
}

/** How long auto-follow stays paused after the user scrolls the lyrics by hand. */
const MANUAL_SCROLL_GRACE_MS = 3000
const MAX_SELECTED_LINES = 4

/** The line that is sung is sharp and the others step back. While they are being read or chosen, all can be. */
function lineClass(distance: number, sung: boolean, choosing: boolean, reading: boolean): string {
  if (choosing) return 'font-semibold text-[var(--ink)]'
  if (sung) return 'scale-100 font-bold text-[var(--ink)]'
  const size = distance === 1 ? 'scale-[0.94] font-semibold' : 'scale-[0.9] font-medium'
  const veil = distance === 1 || reading ? '' : ' blur-[1.2px] hover:blur-none'
  return `${size} text-[var(--ink-2)]${veil}`
}

/**
 * Depth-of-field lyrics: the active line is bold and crisp, its neighbours are gently dimmed and
 * everything further away is softly blurred. Tapping any synced line seeks straight to it.
 * Plain (un-timestamped) lyrics are still shown, just not seekable.
 */
export function SyncedLyricsView(props: SyncedLyricsViewProps) {
  // A search, selection, pending poster and manual scroll belong to this song and this lyric revision.
  return <SongLines key={(props.track?.asset_id ?? '') + ':' + props.raw} {...props} />
}

function SongLines({ raw, currentTime, onSeek, track }: SyncedLyricsViewProps) {
  const t = useMusicMobileT()
  const tM18 = useM18MusicT()
  const tM20 = useM20ShellAiT()
  const lines = useMemo(() => parseLrcLyrics(raw), [raw])
  const active = findActiveLrcIndex(lines, currentTime)
  const rootRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<HTMLButtonElement>(null)
  const pausedUntil = useRef(0)
  const readingTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [reading, setReading] = useState(false)

  const tools = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<{
    mode: boolean
    indices: number[]
    posterOpen: boolean
    query: string | null
  }>({ mode: false, indices: [], posterOpen: false, query: null })
  const { mode: selectMode, indices: selectedIndices, posterOpen, query } = selection
  const change = (next: Partial<typeof selection>) => setSelection((prev) => ({ ...prev, ...next }))
  const rest = useCallback(() => {
    setSelection({ mode: false, indices: [], posterOpen: false, query: null })
    queueMicrotask(() => tools.current?.querySelectorAll('button')[selectMode ? 1 : 0]?.focus())
  }, [selectMode])

  useEffect(() => {
    if (selectMode || query !== null || reading || active < 0 || Date.now() < pausedUntil.current) return
    const reduceMotion = document.documentElement.dataset.reducedMotion === 'true' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    activeRef.current?.scrollIntoView?.({
      block: 'center',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  }, [active, selectMode, query, reading])

  useEffect(() => () => clearTimeout(readingTimer.current), [])

  // Escape ends choosing or searching. The player closes on the same key, so it must not hear of it.
  const busy = !posterOpen && (selectMode || query !== null)
  useLayoutEffect(() => {
    if (!busy) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
      const sheet = rootRef.current?.closest('[role="dialog"]') ?? rootRef.current
      if (sheet?.querySelector('[aria-haspopup="dialog"][aria-expanded="true"]')) return
      // Only keys of the player itself: a sheet or a menu over it answers its own.
      if (event.target !== document.body && !(event.target instanceof Node && sheet?.contains(event.target))) return
      event.preventDefault()
      event.stopImmediatePropagation()
      rest()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, rest])

  const holdAutoFollow = () => {
    pausedUntil.current = Date.now() + MANUAL_SCROLL_GRACE_MS
    setReading(true)
    clearTimeout(readingTimer.current)
    readingTimer.current = setTimeout(() => setReading(false), MANUAL_SCROLL_GRACE_MS)
  }

  const toggleIndex = (idx: number) => {
    const next = selectedIndices.includes(idx)
      ? selectedIndices.filter((item) => item !== idx)
      : selectedIndices.length >= MAX_SELECTED_LINES
        ? selectedIndices
        : [...selectedIndices, idx].sort((a, b) => a - b)
    change({ indices: next })
  }

  const selectedLines = useMemo(() => selectedIndices.map((idx) => lines[idx]).filter(Boolean), [selectedIndices, lines])
  const normalizedFilter = query?.trim().toLowerCase() ?? ''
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
          className="flex min-h-48 flex-col items-center justify-center gap-1 text-center text-sm text-[var(--ink-2)]"
        >
          <p>{t('noLyrics')}</p>
          {track && <p className="text-[12px] text-[var(--ink-3)]">{t('noLyricsHint')}</p>}
        </div>
      )
    }
    return (
      <div data-testid="plain-lyrics" className="space-y-3 px-1 py-8 text-xl font-semibold [overflow-wrap:anywhere] text-[var(--ink)]">
        {plain.map((line, index) => (
          <p key={`${index}-${line}`}>{line}</p>
        ))}
      </div>
    )
  }

  const full = selectedIndices.length >= MAX_SELECTED_LINES

  return (
    <div ref={rootRef} onWheel={holdAutoFollow} onTouchMove={holdAutoFollow}>
      <div ref={tools} className="weft-lyric-tools">
        {selectMode ? (
          <div className="weft-lyric-bar">
            <p aria-live="polite">
              {selectedIndices.length ? tM18('selectedLinesCount', { count: selectedIndices.length }) : tM18('selectLyricsHint')}
            </p>
            <Tooltip label={tM18('cancelSelect')}>
              <button type="button" className="weft-lyric-tool" aria-label={tM18('cancelSelect')} onClick={rest}>
                <X size={18} aria-hidden="true" />
              </button>
            </Tooltip>
            <Button variant="primary" size="touch" data-testid="create-lyric-poster-btn" disabled={selectedLines.length === 0} onClick={() => change({ posterOpen: true })}>
              {tM18('createPoster')}
            </Button>
          </div>
        ) : query !== null ? (
          <div className="weft-lyric-bar">
            <label className="weft-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                data-testid="lyrics-filter-input"
                autoFocus
                value={query}
                onChange={(e) => change({ query: e.target.value })}
                placeholder={tM20('lyricsFilterPlaceholder')}
                aria-label={tM20('lyricsFilterPlaceholder')}
              />
            </label>
            <Tooltip label={tM20('lyricsClearFilter')}>
              <button type="button" className="weft-lyric-tool" data-testid="lyrics-filter-clear" aria-label={tM20('lyricsClearFilter')} onClick={rest}>
                <X size={18} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        ) : (
          <div className="weft-lyric-rest">
            <Tooltip label={tM20('lyricsFilterPlaceholder')}>
              <button type="button" className="weft-lyric-tool" data-testid="lyrics-search-btn" aria-label={tM20('lyricsFilterPlaceholder')} onClick={() => change({ query: '' })}>
                <Search size={18} aria-hidden="true" />
              </button>
            </Tooltip>
            {track && (
              <Tooltip label={tM18('selectLyrics')}>
                <button type="button" className="weft-lyric-tool" data-testid="select-lyrics-mode-btn" aria-label={tM18('selectLyrics')} onClick={() => change({ mode: true, indices: [], query: null })}>
                  <ImageIcon size={18} aria-hidden="true" />
                </button>
              </Tooltip>
            )}
          </div>
        )}
      </div>

      <div
        data-testid="synced-lyrics"
        className="space-y-3 py-[18vh]"
      >
        {visibleEntries.length === 0 ? (
          <p data-testid="lyrics-no-match" className="py-10 text-center text-sm text-[var(--ink-2)]">
            {tM20('lyricsNoMatch')}
          </p>
        ) : (
          visibleEntries.map(({ line, index }) => {
            const isActive = index === active
            const isSelected = selectedIndices.includes(index)
            const shut = selectMode && full && !isSelected
            return (
              <button
                key={`${line.timeSec}-${index}`}
                ref={isActive ? activeRef : undefined}
                type="button"
                role={selectMode ? 'checkbox' : undefined}
                aria-checked={selectMode ? isSelected : undefined}
                aria-description={selectMode ? undefined : tM20('lyricsSeekHint')}
                aria-disabled={shut || undefined}
                aria-current={!selectMode && isActive ? 'true' : undefined}
                data-lyric-state={isActive ? 'active' : Math.abs(index - active) === 1 ? 'near' : 'far'}
                onClick={() => {
                  if (selectMode) {
                    toggleIndex(index)
                    return
                  }
                  pausedUntil.current = 0
                  setReading(false)
                  onSeek(line.timeSec)
                }}
                className={`weft-lyric-line -mx-3 flex min-h-[50px] w-[calc(100%+1.5rem)] origin-left items-start gap-3 rounded-[8px] px-3 py-1 text-left text-2xl leading-snug transition-[transform,scale,opacity,filter] duration-[var(--dur-drawer)] ease-[var(--ease-spring)] ${lineClass(
                  Math.abs(index - active),
                  isActive,
                  selectMode,
                  reading || query !== null,
                )}${isSelected ? ' bg-[var(--bg-active)]' : selectMode && !shut ? ' hover:bg-[var(--bg-hover)]' : ''}${shut ? ' opacity-40' : ''}`}
              >
                <span className="mt-2 w-9 shrink-0 text-[12px] font-normal tabular-nums text-[var(--ink-2)]">
                  {formatClock(line.timeSec)}
                </span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block">{line.text}</span>
                  {line.subText && (
                    <span className="mt-1 block text-base font-medium text-[var(--ink-2)]">
                      {line.subText}
                    </span>
                  )}
                </span>
                {isSelected && <Check size={18} aria-hidden="true" className="mt-1.5 shrink-0 text-[var(--signal)]" />}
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
          onClose={() => change({ posterOpen: false })}
        />
      )}
    </div>
  )
}
