import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, FlipHorizontal2, RotateCcw, RotateCw } from 'lucide-react'
import { ingestAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { triggerBlobDownload } from './batchExportZip'
import { applyTone, type PictureTone } from './pictureTone'

interface ImageQuickAdjustModalProps {
  open: boolean
  onClose: () => void
  asset: AssetDTO
  readOnly?: boolean
  onSavedCopy?: (next: AssetDTO) => void
}

/** Turns, mirrors and tones a picture. The one in the library stays as it is. */
export function ImageQuickAdjustModal({ open, onClose, asset, readOnly = false, onSavedCopy }: ImageQuickAdjustModalProps) {
  const v = useM20VaultT()
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [turned, setTurned] = useState(0)
  const [mirrored, setMirrored] = useState(false)
  const [tone, setTone] = useState<PictureTone>('original')
  const [read, setRead] = useState<{ src: string; ok: boolean } | null>(null)
  const [saving, setSaving] = useState(false)

  const src = asset.content_url || asset.preview_url || resolveAssetMediaUrl(asset.id, 'original')
  const loaded = read?.src === src && read.ok
  const lost = read?.src === src && !read.ok

  useEffect(() => {
    if (!open) return
    let gone = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (gone) return
      imgRef.current = img
      setRead({ src, ok: true })
    }
    img.onerror = () => { if (!gone) setRead({ src, ok: false }) }
    img.src = src
    return () => {
      gone = true
      imgRef.current = null
    }
  }, [open, src])

  useEffect(() => {
    const img = imgRef.current
    const canvas = canvasRef.current
    const ctx = open && loaded && img ? canvas?.getContext('2d') : null
    if (!img || !canvas || !ctx) return
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    const lying = turned % 180 !== 0
    canvas.width = Math.max(1, lying ? h : w)
    canvas.height = Math.max(1, lying ? w : h)
    ctx.save()
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((turned * Math.PI) / 180)
    if (mirrored) ctx.scale(-1, 1)
    ctx.drawImage(img, -w / 2, -h / 2)
    ctx.restore()
    if (tone === 'original') return
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    applyTone(pixels.data, tone)
    ctx.putImageData(pixels, 0, 0)
  }, [loaded, mirrored, open, tone, turned])

  const toBlob = () => new Promise<Blob | null>((resolve) => { if (canvasRef.current) canvasRef.current.toBlob(resolve, 'image/png'); else resolve(null) })
  const download = async () => {
    const blob = await toBlob()
    if (blob) triggerBlobDownload(blob, `${(asset.title || asset.id).replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60)}.png`)
  }
  const saveCopy = async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      const blob = await toBlob()
      if (!blob) throw new Error(v('adjust.loadError'))
      const file = new File([blob], `${asset.id}-adjusted.png`, { type: 'image/png' })
      const made = await ingestAsset({ file, filename: file.name, title: v('adjust.copyTitle', { title: asset.title || asset.id }), stage: asset.stage, source_type: 'local' })
      for (const queryKey of [queryKeys.vaultAssetsAll, queryKeys.vaultFacets]) void qc.invalidateQueries({ queryKey })
      pushToast({ tone: 'success', title: v('adjust.savedCopy') })
      onSavedCopy?.(made.asset)
      onClose()
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setSaving(false)
    }
  }

  const touched = turned !== 0 || mirrored || tone !== 'original'
  return (
    <Modal open={open} onClose={onClose} title={v('adjust.title')} widthClass="max-w-2xl">
      <div data-testid="image-quick-adjust-modal" className="grid gap-4">
        <div className="flex h-[min(360px,46dvh)] items-center justify-center overflow-hidden rounded-[var(--radius-plate)] bg-[var(--bg-tile)]">
          {lost ? <p role="alert" className="text-[13px] leading-5 text-[var(--danger)]">{v('adjust.loadError')}</p> : <canvas ref={canvasRef} data-testid="image-adjust-canvas" className="max-h-full max-w-full object-contain" />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="-ml-2 flex items-center">
            <button type="button" className="weft-icon-btn" data-testid="adjust-rotate-left" aria-label={v('adjust.rotateLeft')} title={v('adjust.rotateLeft')} onClick={() => setTurned((now) => (now + 270) % 360)}><RotateCcw size={16} /></button>
            <button type="button" className="weft-icon-btn" data-testid="adjust-rotate-right" aria-label={v('adjust.rotateRight')} title={v('adjust.rotateRight')} onClick={() => setTurned((now) => (now + 90) % 360)}><RotateCw size={16} /></button>
            <button type="button" className="weft-icon-btn" data-testid="adjust-flip-h" aria-pressed={mirrored} aria-label={v('adjust.flipH')} title={v('adjust.flipH')} onClick={() => setMirrored((now) => !now)}><FlipHorizontal2 size={16} /></button>
          </div>
          <Choice<PictureTone> label={v('adjust.tone')} value={tone} onChange={setTone} options={[
            { value: 'original', label: v('adjust.presetOriginal'), testId: 'adjust-preset-original' }, { value: 'paper', label: v('adjust.presetPaper'), testId: 'adjust-preset-paper' },
            { value: 'bw', label: v('adjust.presetBw'), testId: 'adjust-preset-bw' }, { value: 'contrast', label: v('adjust.presetContrast'), testId: 'adjust-preset-contrast' },
          ]} />
        </div>
        <div className="flex items-center justify-end gap-2">
          <button type="button" className="weft-tool mr-auto -ml-2.5" data-testid="adjust-reset" disabled={!touched} onClick={() => { setTurned(0); setMirrored(false); setTone('original') }}>{v('adjust.reset')}</button>
          <Button data-testid="adjust-download-png" disabled={!loaded} onClick={() => void download()}><Download className="h-3.5 w-3.5" />{v('adjust.downloadPng')}</Button>
          {!readOnly && <Button variant="primary" data-testid="adjust-save-copy" loading={saving} disabled={!loaded || !touched} onClick={() => void saveCopy()}>{v('adjust.saveCopy')}</Button>}
        </div>
      </div>
    </Modal>
  )
}
