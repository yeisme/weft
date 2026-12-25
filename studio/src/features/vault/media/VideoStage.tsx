import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, Repeat, StepBack, StepForward } from 'lucide-react'
import { ingestAsset } from '../../../api/endpoints/vault'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { SpeedPicker } from '../look/SpeedPicker'
import '../look/look.css'

const FRAME_STEP_SEC = 1 / 24

interface VideoStageProps {
  src: string
  onError?: () => void
  poster?: string
  title: string
  readOnly?: boolean
}

/** A film, with what is needed to look at it closely: slower, frame by frame, and a frame as a picture of its own. */
export function VideoStage({ onError, src, poster, title, readOnly = false }: VideoStageProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const videoRef = useRef<HTMLVideoElement>(null)

  const [speed, setSpeed] = useState<number>(1)
  const [loop, setLoop] = useState(true)
  const [capturing, setCapturing] = useState(false)

  const handleSetSpeed = (nextSpeed: number) => {
    setSpeed(nextSpeed)
    if (videoRef.current) videoRef.current.playbackRate = nextSpeed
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
        title: `${title} · ${(vid.currentTime || 0).toFixed(2)}s`,
        stage: 'spark',
        source_type: 'local',
        source_label: 'video-capture',
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({ tone: 'success', title: t('lightbox.frameCapturedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setCapturing(false)
    }
  }

  return (
    <div data-testid="media-stage-video" className="weft-look-player">
      <div className="weft-look-player-body">
        <video ref={videoRef} src={src} onError={onError} poster={poster} controls loop={loop} playsInline crossOrigin="anonymous" />
      </div>
      <div className="weft-look-tools" role="group" aria-label={zh ? '播放' : 'Playback'}>
        <SpeedPicker value={speed} onChange={handleSetSpeed} testId="video-speed" />
        <button type="button" className="weft-icon-btn" data-testid="video-frame-back" aria-label={t('lightbox.frameBack')} title={t('lightbox.frameBack')} onClick={() => handleStepFrame(-1)}><StepBack size={16} strokeWidth={1.8} /></button>
        <button type="button" className="weft-icon-btn" data-testid="video-frame-forward" aria-label={t('lightbox.frameForward')} title={t('lightbox.frameForward')} onClick={() => handleStepFrame(1)}><StepForward size={16} strokeWidth={1.8} /></button>
        <button type="button" className="weft-icon-btn" data-testid="video-loop-toggle" aria-pressed={loop} aria-label={t('lightbox.loopToggle')} title={t('lightbox.loopToggle')} onClick={() => setLoop((v) => !v)}><Repeat size={16} strokeWidth={1.8} /></button>
        {!readOnly && (
          <button type="button" className="weft-tool" data-testid="video-capture-frame-btn" disabled={capturing} onClick={() => void handleCaptureFrame()}>
            <Camera size={16} strokeWidth={1.8} /><span>{capturing ? t('lightbox.capturingFrame') : t('lightbox.captureFrame')}</span>
          </button>
        )}
      </div>
    </div>
  )
}
