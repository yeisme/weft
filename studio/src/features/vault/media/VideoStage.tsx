import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, Loader2, Repeat, SkipBack, SkipForward } from 'lucide-react'
import { ingestAsset } from '../../../api/endpoints/vault'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'

const SPEEDS = [0.5, 1, 1.5, 2] as const
const FRAME_STEP_SEC = 1 / 24

interface VideoStageProps {
  src: string
  poster?: string
  title: string
  readOnly?: boolean
}

export function VideoStage({ src, poster, title, readOnly = false }: VideoStageProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const videoRef = useRef<HTMLVideoElement>(null)

  const [speed, setSpeed] = useState<number>(1)
  const [loop, setLoop] = useState(true)
  const [capturing, setCapturing] = useState(false)

  const handleSetSpeed = (nextSpeed: number) => {
    setSpeed(nextSpeed)
    if (videoRef.current) {
      videoRef.current.playbackRate = nextSpeed
    }
  }

  const handleStepFrame = (direction: -1 | 1) => {
    const vid = videoRef.current
    if (!vid) return
    vid.pause()
    vid.currentTime = Math.max(0, vid.currentTime + direction * FRAME_STEP_SEC)
  }

  const handleCaptureFrame = async () => {
    const vid = videoRef.current
    if (!vid || readOnly || capturing) return
    setCapturing(true)
    try {
      const width = vid.videoWidth || 1280
      const height = vid.videoHeight || 720
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas 2D context unavailable')
      ctx.drawImage(vid, 0, 0, width, height)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      )
      if (!blob) throw new Error('Failed to encode video frame')
      const stamp = Math.round(vid.currentTime * 1000)
      await ingestAsset({
        file: blob,
        filename: `${title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'frame'}-${stamp}ms.png`,
        title: `${title} · Frame ${(vid.currentTime || 0).toFixed(2)}s`,
        kind: 'reference',
        source_label: 'video-capture',
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({ tone: 'success', title: t('lightbox.frameCapturedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setCapturing(false)
    }
  }

  return (
    <div
      data-testid="media-stage-video"
      className="relative flex h-full w-full flex-col items-center justify-center bg-[#090a0c] p-6 pb-20"
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        controls
        loop={loop}
        playsInline
        crossOrigin="anonymous"
        className="max-h-[74vh] max-w-full rounded-2xl bg-black shadow-2xl"
      />

      <div className="weft-glass absolute bottom-16 left-1/2 flex -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-0.5">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              data-testid={`video-speed-${sp}`}
              onClick={() => handleSetSpeed(sp)}
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                speed === sp
                  ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {sp}x
            </button>
          ))}
        </div>

        <span className="h-3.5 w-px bg-[var(--border-strong)]" />

        <button
          type="button"
          data-testid="video-frame-back"
          title={t('lightbox.frameBack')}
          onClick={() => handleStepFrame(-1)}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <SkipBack className="h-3 w-3" />
          <span className="font-mono text-[10px]">-1f</span>
        </button>
        <button
          type="button"
          data-testid="video-frame-forward"
          title={t('lightbox.frameForward')}
          onClick={() => handleStepFrame(1)}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <span className="font-mono text-[10px]">+1f</span>
          <SkipForward className="h-3 w-3" />
        </button>

        <button
          type="button"
          data-testid="video-loop-toggle"
          aria-pressed={loop}
          onClick={() => setLoop((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 transition-colors cursor-pointer ${
            loop
              ? 'bg-[var(--emerald-bg)] text-[var(--emerald)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Repeat className="h-3 w-3" />
          <span>{t('lightbox.loopToggle')}</span>
        </button>

        {!readOnly && (
          <>
            <span className="h-3.5 w-px bg-[var(--border-strong)]" />
            <button
              type="button"
              data-testid="video-capture-frame-btn"
              disabled={capturing}
              onClick={() => void handleCaptureFrame()}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {capturing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Camera className="h-3 w-3" />
              )}
              <span>{capturing ? t('lightbox.capturingFrame') : t('lightbox.captureFrame')}</span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}
