import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { audioQueryKeys, updateAudioTrack, type AudioTrackDTO } from '../../api/endpoints/audio'
import { Question } from '../../components/page/Question'
import { Button } from '../../components/ui/Button'
import { Field, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { dispatchRegisterUndo } from '../../state/undoStore'
import './lyrics.css'
import { formatLrcTimestamp } from './musicFormat'
import { loadTrackNote, saveTrackNote } from './trackNotes'

interface LyricsEditorModalProps {
  /** The track being edited (a snapshot taken when the editor opened); `null` keeps it closed. */
  track: AudioTrackDTO | null
  onClose: () => void
}

/** The button names the time it will write, which moves while the song plays. */
function Stamp({ playing, busy, onInsert }: { playing: boolean; busy: boolean; onInsert: () => void }) {
  const t = useMusicMobileT()
  const time = useAudioPlayerStore((s) => s.currentTimeSec)
  return (
    <button type="button" data-testid="insert-timestamp" className="weft-tool ml-auto" disabled={busy || !playing} onClick={onInsert}>
      <span>{t('insertTimestamp')}</span>
      {playing && <small>{formatLrcTimestamp(time).slice(1, -1)}</small>}
    </button>
  )
}

function LyricsEditor({ track, onClose }: { track: AudioTrackDTO; onClose: () => void }) {
  const t = useMusicMobileT()
  const qc = useQueryClient()
  const originalLyrics = track.lyrics_lrc ?? ''
  const [originalNote] = useState(() => loadTrackNote(track.asset_id))
  const [lyrics, setLyrics] = useState(originalLyrics)
  const [note, setNote] = useState(originalNote)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const lyricsRef = useRef<HTMLTextAreaElement>(null)
  // A long song opens at its beginning rather than scrolled to where the text ends, and comes back where it was left.
  const caret = useRef(0)
  useLayoutEffect(() => {
    if (!leaving) lyricsRef.current?.setSelectionRange(caret.current, caret.current)
  }, [leaving])
  // The keyboard goes back to what opened the editor, also when the question stood in its place in between.
  const [opener] = useState(() => document.activeElement)
  useEffect(() => () => {
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
  }, [opener])
  /** Another song may have begun since the editor was opened; its time has no place in these words. */
  const playing = useAudioPlayerStore((s) => s.currentTrack()?.asset_id === track.asset_id)

  const lyricsChanged = lyrics !== originalLyrics
  const noteChanged = note !== originalNote
  const changed = lyricsChanged || noteChanged

  /** Drops `[mm:ss.xx]` for the current playback position at the start of the caret's line. */
  const insertTimestamp = () => {
    const el = lyricsRef.current
    if (!el || busy || useAudioPlayerStore.getState().currentTrack()?.asset_id !== track.asset_id) return
    const caret = el.selectionStart ?? lyrics.length
    const lineStart = lyrics.slice(0, caret).lastIndexOf('\n') + 1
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
    if (!changed) {
      onClose()
      return
    }
    setBusy(true)
    setFailed(false)
    const id = track.asset_id
    const writeLyrics = async (value: string) => {
      const updated = await updateAudioTrack(id, { lyrics_lrc: value })
      useAudioPlayerStore.getState().updateTrackInQueue(updated)
      void qc.invalidateQueries({ queryKey: audioQueryKeys.library })
    }
    const write = async (text: string, memo: string) => {
      const previous = noteChanged && loadTrackNote(id)
      if (noteChanged) saveTrackNote(id, memo)
      try {
        if (lyricsChanged) await writeLyrics(text)
      } catch (err) {
        // Keep a failed server write from changing the note or overwriting a later edit in another tab.
        if (previous !== false && loadTrackNote(id) === (memo.trim() ? memo : '')) saveTrackNote(id, previous)
        throw err
      }
    }
    try {
      await write(lyrics, note)
      dispatchRegisterUndo({
        scope: 'audio',
        coalesceKey: `lyrics:${id}`,
        label: t('undoEditLyrics', { title: track.title }),
        undo: () => write(originalLyrics, originalNote),
        redo: () => write(lyrics, note),
      })
      useUIStore.getState().pushToast({
        tone: 'success',
        title: t('lyricsSaved', { title: track.title }),
      })
      onClose()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  /** What was typed is not to be lost by a key or a click beside the sheet. */
  const leave = () => {
    if (busy) return
    if (!changed) return onClose()
    caret.current = lyricsRef.current?.selectionStart ?? 0
    setLeaving(true)
  }

  const onKeys = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return
    event.preventDefault()
    void save()
  }

  // The question takes the place of the sheet: two sheets at once would fight over the keyboard.
  if (leaving) {
    return <Question testId="lyrics-discard" title={t('discardAsk')} body={t('discardBody')} yes={t('discard')} onNo={() => setLeaving(false)} onYes={onClose} />
  }

  return (
    <Modal open onClose={leave} title={t('editLyrics')} subtitle={track.title} widthClass="max-w-xl">
      <form
        data-testid="lyrics-editor"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
        onKeyDown={onKeys}
        className="weft-lyrics-edit grid min-h-0 grid-cols-[minmax(0,1fr)] gap-4"
      >
        <Field label={t('lyricsField')} htmlFor="lyrics-field" className="max-md:gap-2">
          <Textarea
            id="lyrics-field"
            ref={lyricsRef}
            mono
            data-testid="lyrics-textarea"
            readOnly={busy}
            value={lyrics}
            placeholder={t('lyricsPlaceholder')}
            spellCheck={false}
            onChange={(event) => setLyrics(event.target.value)}
            className="min-h-48"
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 basis-[220px] text-[12px] leading-[18px] text-[var(--ink-3)]">{playing ? t('lyricsHint') : t('insertOther')}</p>
            <Stamp playing={playing} busy={busy} onInsert={insertTimestamp} />
          </div>
        </Field>

        <Field label={t('notesField')} htmlFor="lyrics-note" hint={t('notesHint')}>
          <Textarea
            id="lyrics-note"
            readOnly={busy}
            data-testid="notes-textarea"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-20"
          />
        </Field>

        {failed && <p role="alert" className="weft-say" data-tone="bad">{t('saveFailed')}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="md" disabled={busy} onClick={leave}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" size="md" loading={busy} disabled={!changed} title="⌘↵" aria-keyshortcuts="Meta+Enter Control+Enter">
            {t('save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function LyricsEditorModal({ track, onClose }: LyricsEditorModalProps) {
  return track ? <LyricsEditor key={track.asset_id} track={track} onClose={onClose} /> : null
}
