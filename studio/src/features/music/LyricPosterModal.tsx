import { useEffect, useMemo, useState } from 'react'
import { BookmarkPlus, Download } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { ingestAsset } from '../../api/endpoints/vault'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { Modal } from '../../components/ui/Modal'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useUIStore } from '../../state/ui'
import type { LrcLine } from './lrc'
import './lyrics.css'
import { largeCover } from './musicFormat'
import {
  buildLyricPosterSvg,
  fetchCoverAsDataUrl,
  renderPosterPngBlob,
  type PosterLayout,
} from './lyricPoster'

interface LyricPosterModalProps {
  open: boolean
  track: AudioTrackDTO
  lines: readonly LrcLine[]
  onClose: () => void
}

export function LyricPosterModal({ open, track, lines, onClose }: LyricPosterModalProps) {
  const t = useM18MusicT()
  const [fetched, setFetched] = useState<{ url: string; data: string | null }>()
  const [layout, setLayout] = useState<PosterLayout>('cover')
  const [busy, setBusy] = useState<'download' | 'save' | null>(null)
  const [failed, setFailed] = useState(false)
  const url = largeCover(track.cover_url)

  useEffect(() => {
    if (!open || !url) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    let active = true
    void fetchCoverAsDataUrl(url, controller.signal).then((data) => {
      clearTimeout(timer)
      if (active) setFetched({ url, data })
    })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, url])

  // Until the cover has arrived the picture is not the one that will be kept.
  const waiting = Boolean(url) && fetched?.url !== url
  const coverDataUrl = fetched && fetched.url === url ? fetched.data : null
  const svgMarkup = useMemo(
    () => (open ? buildLyricPosterSvg({ track, lines, coverDataUrl, layout }) : ''),
    [open, coverDataUrl, layout, lines, track],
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
    setFailed(false)
    try {
      const blob = await renderPosterPngBlob(svgMarkup)
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = `${fileBase || 'lyric-poster'}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  const handleSaveToLibrary = async () => {
    setBusy('save')
    setFailed(false)
    try {
      const blob = await renderPosterPngBlob(svgMarkup)
      const file = new File([blob], `${fileBase || 'lyric-poster'}.png`, { type: 'image/png' })
      await ingestAsset({
        file,
        title: `${track.title} — ${t('lyricPoster')}`,
        source_label: 'lyric-poster',
        tags: ['lyric-poster'],
      })
      // The library is not in sight from here, so this is said.
      useUIStore.getState().pushToast({
        tone: 'success',
        title: t('savedToLibrary'),
      })
      onClose()
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal open={open} onClose={() => { if (!busy) onClose() }} title={t('lyricPoster')} widthClass="max-w-md">
      <div data-testid="lyric-poster-modal" className="weft-lyric-poster flex min-h-0 flex-col items-center gap-3">
        {waiting ? <Skeleton shape="block" h="auto" className="aspect-[4/5] w-full max-w-[340px]" /> : <img
          src={previewSrc}
          alt={t('lyricPoster')}
          className="aspect-[4/5] w-full max-w-[340px] shrink-0"
        />}
        {url && !waiting && !coverDataUrl && <p role="status" className="text-[13px] text-[var(--ink-2)]">{t('posterNoCover')}</p>}
        {coverDataUrl && (
          <Choice<PosterLayout> label={t('lyricPoster')} value={layout} onChange={(value) => { if (!busy) setLayout(value) }} options={[
            { value: 'cover', label: t('posterWithCover'), testId: 'poster-layout-cover' },
            { value: 'words', label: t('posterWordsOnly'), testId: 'poster-layout-words' },
          ]} />
        )}
        {failed && <p role="alert" className="weft-say" data-tone="bad">{t('savePosterFailed')}</p>}

        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" size="md" data-testid="poster-download-btn" loading={busy === 'download'} disabled={waiting || busy !== null} onClick={() => void handleDownload()}>
            <Download size={15} aria-hidden="true" />
            {t('downloadPng')}
          </Button>
          <Button variant="primary" size="md" data-testid="poster-save-library-btn" loading={busy === 'save'} disabled={waiting || busy !== null} onClick={() => void handleSaveToLibrary()}>
            <BookmarkPlus size={15} aria-hidden="true" />
            {t('saveToLibrary')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
