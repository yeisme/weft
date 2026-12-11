import { useEffect, useMemo, useState } from 'react'
import { BookmarkPlus, Download } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { ingestAsset } from '../../api/endpoints/vault'
import { Modal } from '../../components/ui/Modal'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useUIStore } from '../../state/ui'
import type { LrcLine } from './lrc'
import {
  buildLyricPosterSvg,
  fetchCoverAsDataUrl,
  renderPosterPngBlob,
} from './lyricPoster'

interface LyricPosterModalProps {
  open: boolean
  track: AudioTrackDTO
  lines: readonly LrcLine[]
  onClose: () => void
}

export function LyricPosterModal({ open, track, lines, onClose }: LyricPosterModalProps) {
  const t = useM18MusicT()
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState<'download' | 'save' | null>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    void fetchCoverAsDataUrl(track.cover_url).then((url) => {
      if (active) setCoverDataUrl(url)
    })
    return () => {
      active = false
    }
  }, [open, track.cover_url])

  const svgMarkup = useMemo(
    () => buildLyricPosterSvg({ track, lines, coverDataUrl }),
    [coverDataUrl, lines, track],
  )
  const previewSrc = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
    [svgMarkup],
  )

  const fileBase = `${track.title || 'lyrics'}-poster`
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff-_]+/gi, '-')
    .replace(/^-|-$/g, '')

  const handleDownload = async () => {
    setBusy('download')
    try {
      const blob = await renderPosterPngBlob(svgMarkup)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${fileBase || 'lyric-poster'}.png`
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      useUIStore.getState().pushToast({
        tone: 'error',
        title: t('savePosterFailed'),
        description: error instanceof Error ? error.message : undefined,
      })
    } finally {
      setBusy(null)
    }
  }

  const handleSaveToLibrary = async () => {
    setBusy('save')
    try {
      const blob = await renderPosterPngBlob(svgMarkup)
      const file = new File([blob], `${fileBase || 'lyric-poster'}.png`, { type: 'image/png' })
      await ingestAsset({
        file,
        title: `${track.title} — ${t('lyricPoster')}`,
        source_label: 'lyric-poster',
        tags: ['lyric-poster'],
      })
      useUIStore.getState().pushToast({
        tone: 'success',
        title: t('savedToLibrary'),
      })
      onClose()
    } catch (error) {
      useUIStore.getState().pushToast({
        tone: 'error',
        title: t('savePosterFailed'),
        description: error instanceof Error ? error.message : undefined,
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t('lyricPoster')} widthClass="max-w-lg">
      <div data-testid="lyric-poster-modal" className="flex flex-col items-center gap-4">
        <div className="w-full max-w-[360px] overflow-hidden rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-well)] shadow-[var(--shadow-card)]">
          <img
            src={previewSrc}
            alt={t('lyricPoster')}
            className="aspect-[4/5] w-full object-contain"
          />
        </div>

        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-full px-4 text-sm text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
          >
            {t('posterClose')}
          </button>
          <button
            type="button"
            data-testid="poster-download-btn"
            disabled={busy !== null}
            onClick={() => void handleDownload()}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {t('downloadPng')}
          </button>
          <button
            type="button"
            data-testid="poster-save-library-btn"
            disabled={busy !== null}
            onClick={() => void handleSaveToLibrary()}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-50"
          >
            <BookmarkPlus className="h-4 w-4" />
            {t('saveToLibrary')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
