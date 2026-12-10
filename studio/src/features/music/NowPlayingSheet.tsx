import { useEffect, useRef, useState } from 'react'
import { ChevronDown, PencilLine } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore, type NowPlayingSheetTab } from '../../state/audioPlayerStore'
import { LyricsEditorModal } from './LyricsEditorModal'
import { tonalStyle } from './musicTint'
import { NowPlayingPlayerView } from './NowPlayingPlayerView'
import { NowPlayingQueueView } from './NowPlayingQueueView'
import { SyncedLyricsView } from './SyncedLyricsView'

/** Subscribes to the clock on its own so the rest of the sheet does not re-render 4x per second. */
function LyricsPane({ track }: { track: AudioTrackDTO }) {
  const currentTime = useAudioPlayerStore((state) => state.currentTimeSec)
  const seekTo = useAudioPlayerStore((state) => state.seekTo)
  return (
    <div className="mx-auto w-full max-w-2xl">
      <SyncedLyricsView raw={track.lyrics_lrc ?? ''} currentTime={currentTime} onSeek={seekTo} />
    </div>
  )
}

/**
 * Full-screen, cover-tinted player. z-[72]: above the mini-player (55) and mobile chrome (50),
 * below Modal (75) and ToastViewport (85) so dialogs and toasts always stay reachable.
 */
export function NowPlayingSheet() {
  const t = useMusicMobileT()
  const track = useAudioPlayerStore((state) => state.currentTrack())
  const sheetOpen = useAudioPlayerStore((state) => state.sheetOpen)
  const tab = useAudioPlayerStore((state) => state.sheetTab)
  const closeSheet = useAudioPlayerStore((state) => state.closeSheet)
  const setSheetTab = useAudioPlayerStore((state) => state.setSheetTab)
  const [editingTrack, setEditingTrack] = useState<AudioTrackDTO | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const visible = sheetOpen && track !== null

  useEffect(() => {
    if (!visible) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      previouslyFocused?.focus?.()
    }
  }, [visible])

  // The editor is a Modal with its own Escape handler; the sheet must not close underneath it.
  const editorOpen = editingTrack !== null
  useEffect(() => {
    if (!visible || editorOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSheet()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeSheet, editorOpen, visible])

  if (!visible || !track) return null

  const tabLabels: Record<NowPlayingSheetTab, string> = {
    player: t('player'),
    lyrics: t('lyrics'),
    queue: t('queue'),
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('nowPlaying')}
      tabIndex={-1}
      data-testid="now-playing-sheet"
      data-tab={tab}
      style={tonalStyle(track.accent_color)}
      className="music-tonal-sheet fixed inset-0 z-[72] flex flex-col outline-none"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-6">
        <button
          type="button"
          data-testid="now-playing-close"
          aria-label={t('closeSheet')}
          onClick={closeSheet}
          className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--bg-hover)]"
        >
          <ChevronDown className="h-6 w-6" />
        </button>
        <span className="truncate text-xs font-semibold uppercase tracking-[0.16em] text-[var(--ink-2)]">
          {t('nowPlaying')}
        </span>
        <button
          type="button"
          data-testid="edit-lyrics-btn"
          aria-label={t('editLyrics')}
          title={t('editLyrics')}
          onClick={() => setEditingTrack(track)}
          className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--bg-hover)]"
        >
          <PencilLine className="h-5 w-5" />
        </button>
      </header>

      <div className="flex shrink-0 justify-center px-4 pb-3 pt-1">
        <SegmentedPill
          value={tab}
          onChange={setSheetTab}
          ariaLabel={t('nowPlaying')}
          options={(['player', 'lyrics', 'queue'] as const).map((value) => ({
            value,
            label: tabLabels[value],
            testId: `sheet-tab-${value}`,
          }))}
        />
      </div>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-10">
        {tab === 'lyrics' ? (
          <LyricsPane track={track} />
        ) : tab === 'queue' ? (
          <NowPlayingQueueView />
        ) : (
          <NowPlayingPlayerView track={track} />
        )}
      </main>

      {tab !== 'player' && (
        <footer className="shrink-0 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:px-10">
          <button
            type="button"
            data-testid="now-playing-close-pill"
            onClick={() => setSheetTab('player')}
            className="mx-auto flex h-12 w-full max-w-md items-center justify-center rounded-full bg-[var(--accent)] text-sm font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-float)] transition-transform active:scale-[0.98]"
          >
            {tab === 'lyrics' ? t('closeLyrics') : t('closeQueue')}
          </button>
        </footer>
      )}

      <LyricsEditorModal track={editingTrack} onClose={() => setEditingTrack(null)} />
    </div>
  )
}
