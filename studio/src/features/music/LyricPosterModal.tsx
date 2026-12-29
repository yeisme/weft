import { useEffect, useMemo, useState } from 'react'
import { BookmarkPlus, Copy, Download, Loader2 } from 'lucide-react'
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
  type PosterPaper,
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
  const [paper, setPaper] = useState<PosterPaper>('warm')
  const [busy, setBusy] = useState<'download' | 'save' | 'copy' | null>(null)
  const [notice, setNotice] = useState<'copied' | 'copyFailed' | 'saveFailed' | null>(null)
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
    () => (open ? buildLyricPosterSvg({ track, lines, coverDataUrl, layout, paper }) : ''),
    [open, coverDataUrl, layout, paper, lines, track],
  )
  const previewSrc = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
    [svgMarkup],
  )

  const fileBase = `${track.title || 'lyrics'}-poster`
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff-_]+/gi, '-')
    .replace(/^-|-$/g, '')

  const handleCopy = async () => {
    setBusy('copy')
    setNotice(null)
    let png: Promise<Blob> | undefined
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        setNotice('copyFailed')
        return
      }
      // Start the write in the click. Some browsers check activation before encoding finishes.
      png = renderPosterPngBlob(svgMarkup)
      const item = new ClipboardItem({ 'image/png': png })
      await Promise.all([navigator.clipboard.write([item]), png])
      setNotice('copied')
    } catch {
      // The browser can refuse the item before taking ownership of the promise.
      void png?.catch(() => {})
      setNotice('copyFailed')
    } finally {
      setBusy(null)
    }
  }

  const handleDownload = async () => {
    setBusy('download')
    setNotice(null)
    try {
      const blob = await renderPosterPngBlob(svgMarkup)
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = `${fileBase || 'lyric-poster'}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch {
      setNotice('saveFailed')
    } finally {
      setBusy(null)
    }
  }

  const handleSaveToLibrary = async () => {
    setBusy('save')
    setNotice(null)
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
      setNotice('saveFailed')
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
          <Choice<PosterLayout> label={t('lyricPoster')} value={layout} onChange={(value) => { if (!busy) { setLayout(value); setNotice(null) } }} options={[
            { value: 'cover', label: t('posterWithCover'), testId: 'poster-layout-cover' },
            { value: 'words', label: t('posterWordsOnly'), testId: 'poster-layout-words' },
          ]} />
        )}
        <Choice<PosterPaper> label={t('posterPaper')} value={paper} onChange={(value) => {
          if (!busy) { setPaper(value); setNotice(null) }
        }} options={[
          { value: 'warm', label: t('posterWarm'), testId: 'poster-paper-warm' },
          { value: 'darkroom', label: t('posterDarkroom'), testId: 'poster-paper-darkroom' },
        ]} />
        {notice === 'copied' && <p role="status" className="text-[13px] text-[var(--ink-2)]">{t('posterCopied')}</p>}
        {notice && notice !== 'copied' && <p role="alert" className="weft-say" data-tone="bad">{t(notice === 'copyFailed' ? 'posterCopyFailed' : 'savePosterFailed')}</p>}

        <div className="grid w-full grid-cols-2 items-center gap-2 md:flex md:justify-end">
          <Button variant="ghost" size="md" data-testid="poster-copy-btn" aria-busy={busy === 'copy' || undefined} aria-disabled={busy === 'copy' || undefined}
            disabled={waiting || (busy !== null && busy !== 'copy')} onClick={busy ? undefined : () => void handleCopy()}>
            {busy === 'copy' ? <Loader2 size={15} className="motion-safe:animate-spin" aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {t('posterCopy')}
          </Button>
          <Button variant="ghost" size="md" data-testid="poster-download-btn" loading={busy === 'download'} disabled={waiting || busy !== null} onClick={() => void handleDownload()}>
            {busy !== 'download' && <Download size={15} aria-hidden="true" />}
            {t('downloadPng')}
          </Button>
          <Button variant="primary" size="md" className="col-span-2" data-testid="poster-save-library-btn" loading={busy === 'save'} disabled={waiting || busy !== null} onClick={() => void handleSaveToLibrary()}>
            {busy !== 'save' && <BookmarkPlus size={15} aria-hidden="true" />}
            {t('saveToLibrary')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
