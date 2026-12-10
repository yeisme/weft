import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Clock } from 'lucide-react'
import { audioQueryKeys, updateAudioTrack, type AudioTrackDTO } from '../../api/endpoints/audio'
import { Modal } from '../../components/ui/Modal'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { dispatchRegisterUndo } from '../../state/undoStore'
import { formatLrcTimestamp } from './musicFormat'
import { loadTrackNote, saveTrackNote } from './trackNotes'

interface LyricsEditorModalProps {
  /** The track being edited (a snapshot taken when the editor opened); `null` keeps it closed. */
  track: AudioTrackDTO | null
  onClose: () => void
}

const FIELD =
  'mt-1 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-canvas)] p-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none'

function LyricsEditorForm({ track, onClose }: { track: AudioTrackDTO; onClose: () => void }) {
  const t = useMusicMobileT()
  const qc = useQueryClient()
  const originalLyrics = track.lyrics_lrc ?? ''
  const [originalNote] = useState(() => loadTrackNote(track.asset_id))
  const [lyrics, setLyrics] = useState(originalLyrics)
  const [note, setNote] = useState(originalNote)
  const [busy, setBusy] = useState(false)
  const lyricsRef = useRef<HTMLTextAreaElement>(null)

  const lyricsChanged = lyrics !== originalLyrics
  const noteChanged = note !== originalNote

  /** Drops `[mm:ss.xx]` for the current playback position at the start of the caret's line. */
  const insertTimestamp = () => {
    const el = lyricsRef.current
    if (!el) return
    const caret = el.selectionStart ?? lyrics.length
    const lineStart = lyrics.lastIndexOf('\n', caret - 1) + 1
    const stamp = formatLrcTimestamp(useAudioPlayerStore.getState().currentTimeSec)
    setLyrics(`${lyrics.slice(0, lineStart)}${stamp}${lyrics.slice(lineStart)}`)
    const nextCaret = caret + stamp.length
    queueMicrotask(() => {
      el.focus()
      el.setSelectionRange(nextCaret, nextCaret)
    })
  }

  const save = async () => {
    if (busy) return
    if (!lyricsChanged && !noteChanged) {
      onClose()
      return
    }
    setBusy(true)
    const id = track.asset_id
    const writeLyrics = async (value: string) => {
      const updated = await updateAudioTrack(id, { lyrics_lrc: value })
      useAudioPlayerStore.getState().updateTrackInQueue(updated)
      void qc.invalidateQueries({ queryKey: audioQueryKeys.library })
    }
    try {
      if (lyricsChanged) await writeLyrics(lyrics)
      if (noteChanged) saveTrackNote(id, note)
      dispatchRegisterUndo({
        scope: 'audio',
        coalesceKey: `lyrics:${id}`,
        label: t('undoEditLyrics', { title: track.title }),
        undo: async () => {
          if (lyricsChanged) await writeLyrics(originalLyrics)
          if (noteChanged) saveTrackNote(id, originalNote)
        },
        redo: async () => {
          if (lyricsChanged) await writeLyrics(lyrics)
          if (noteChanged) saveTrackNote(id, note)
        },
      })
      useUIStore.getState().pushToast({
        tone: 'success',
        title: t('lyricsSaved', { title: track.title }),
      })
      onClose()
    } catch (error) {
      useUIStore.getState().pushToast({
        tone: 'error',
        title: t('saveFailed'),
        description: error instanceof Error ? error.message : undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      data-testid="lyrics-editor"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
      className="space-y-4"
    >
      <label className="block text-xs font-medium text-[var(--ink-2)]">
        <span className="flex items-center justify-between gap-2">
          {t('lyricsField')}
          <button
            type="button"
            data-testid="insert-timestamp"
            onClick={insertTimestamp}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] px-2.5 py-1 text-[11px] text-[var(--ink)] hover:bg-[var(--bg-hover)]"
          >
            <Clock className="h-3 w-3" />
            {t('insertTimestamp')}
          </button>
        </span>
        <textarea
          ref={lyricsRef}
          data-testid="lyrics-textarea"
          value={lyrics}
          placeholder={t('lyricsPlaceholder')}
          spellCheck={false}
          onChange={(event) => setLyrics(event.target.value)}
          className={`${FIELD} min-h-44 font-mono text-[13px] leading-relaxed`}
        />
      </label>

      <label className="block text-xs font-medium text-[var(--ink-2)]">
        {t('notesField')}
        <textarea
          data-testid="notes-textarea"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className={`${FIELD} min-h-20`}
        />
        <span className="mt-1 block text-[11px] font-normal text-[var(--ink-3)]">
          {t('notesHint')}
        </span>
      </label>

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="h-9 rounded-full px-4 text-sm text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
        >
          {t('cancel')}
        </button>
        <button
          type="submit"
          disabled={busy || (!lyricsChanged && !noteChanged)}
          className="h-9 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-40"
        >
          {t('save')}
        </button>
      </div>
    </form>
  )
}

export function LyricsEditorModal({ track, onClose }: LyricsEditorModalProps) {
  const t = useMusicMobileT()
  return (
    <Modal
      open={track !== null}
      onClose={onClose}
      title={t('editLyrics')}
      subtitle={track?.title}
      widthClass="max-w-xl"
    >
      {track && <LyricsEditorForm key={track.asset_id} track={track} onClose={onClose} />}
    </Modal>
  )
}
