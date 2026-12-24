import { useEffect } from 'react'
import { pendingPreviews, resolveAssetMediaUrl, submitPreview } from '../api/endpoints/vault'
import type { AssetDTO } from '../api/types.gen'

const failed = new Set<string>()
let painting = false

function frameEvent(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const stop = () => reject(new Error('Frame unavailable'))
    signal.addEventListener('abort', stop, { once: true })
    video.addEventListener('error', stop, { once: true, signal })
    video.addEventListener(event, () => {
      signal.removeEventListener('abort', stop)
      video.removeEventListener('error', stop)
      resolve()
    }, { once: true, signal })
  })
}

// Fit the ink bounds into the same three rectangles as docFace.specimen.
export function drawSpecimen(ctx: CanvasRenderingContext2D, family: string) {
  ctx.canvas.width = 1200
  ctx.canvas.height = 800
  ctx.fillStyle = '#faf9f5'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = '#161615'
  ctx.font = '100px WeftSpecimen'
  ctx.fontKerning = 'none'
  function line(text: string, centerY: number, width: number, height: number) {
    const m = ctx.measureText(text)
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
    const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
    if (!(w > 0 && h > 0)) return
    const scale = Math.min(width / w, height / h)
    ctx.save()
    ctx.translate(600, centerY)
    ctx.scale(scale, scale)
    ctx.fillText(text, m.actualBoundingBoxLeft - w / 2, m.actualBoundingBoxAscent - h / 2)
    ctx.restore()
  }
  line('Aa', 269, 1020, 410)
  line('Hamburgefonstiv', 590.5, 1008, 111)
  line(family, 723, 1020, 30)
}

async function draw(asset: AssetDTO, signal: AbortSignal) {
  const src = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const facts: Record<string, number> = {}
  if (asset.blob?.format === 'woff2') {
    if (asset.blob.size > 32 * 1024 ** 2) throw new Error('Font too large')
    const response = await fetch(src, { signal })
    if (!response.ok) throw new Error('Font unavailable')
    const face = new FontFace('WeftSpecimen', await response.arrayBuffer())
    await face.load()
    signal.throwIfAborted()
    document.fonts.add(face)
    try {
      drawSpecimen(ctx, asset.blob.facts?.font_family || asset.title)
    } finally {
      document.fonts.delete(face)
    }
  } else {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'metadata'
    try {
      const metadata = frameEvent(video, 'loadedmetadata', signal)
      video.src = src
      await metadata
      if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth || !video.videoHeight) throw new Error('Invalid film')
      const seek = frameEvent(video, 'seeked', signal)
      video.currentTime = video.duration / 10
      await seek
      facts.width = video.videoWidth
      facts.height = video.videoHeight
      facts.duration_ms = Math.round(video.duration * 1000)
      const scale = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    } finally {
      video.removeAttribute('src')
      video.load()
    }
  }
  signal.throwIfAborted()
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('No picture')
  await submitPreview(asset.id, blob, facts, signal)
}

export function usePreviewPainter() {
  useEffect(() => {
    let disposed = false
    let timer = 0
    let idle = 0
    let active: AbortController | undefined
    function schedule(delay = 15000) {
      window.clearTimeout(timer)
      if (disposed || document.visibilityState !== 'visible') return
      timer = window.setTimeout(() => {
        if (window.requestIdleCallback) idle = window.requestIdleCallback(() => void run())
        else void run()
      }, delay)
    }
    async function run() {
      if (disposed || document.visibilityState !== 'visible') return
      if (painting) return schedule()
      painting = true
      const controller = new AbortController()
      active = controller
      const timeout = window.setTimeout(() => controller.abort(), 25000)
      let asset: AssetDTO | undefined
      try {
        const { items } = await pendingPreviews(controller.signal)
        controller.signal.throwIfAborted()
        asset = items.find(a => !failed.has(a.blob_sha256) && (a.blob?.format === 'woff2' || a.blob?.media_kind === 'video'))
        if (asset) await draw(asset, controller.signal)
      } catch {
        if (asset && !disposed && document.visibilityState === 'visible') failed.add(asset.blob_sha256)
      } finally {
        controller.abort()
        window.clearTimeout(timeout)
        active = undefined
        painting = false
        schedule(asset ? 1500 : 15000)
      }
    }
    function deferWhileBusy() {
      if (!active) {
        window.cancelIdleCallback?.(idle)
        schedule(2000)
      }
    }
    function reset() {
      window.cancelIdleCallback?.(idle)
      active?.abort()
      schedule(2000)
    }
    document.addEventListener('visibilitychange', reset)
    document.addEventListener('keydown', deferWhileBusy)
    document.addEventListener('pointerdown', deferWhileBusy)
    document.addEventListener('scroll', deferWhileBusy, true)
    schedule(2000)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', reset)
      document.removeEventListener('keydown', deferWhileBusy)
      document.removeEventListener('pointerdown', deferWhileBusy)
      document.removeEventListener('scroll', deferWhileBusy, true)
      reset()
    }
  }, [])
}
