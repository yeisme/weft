import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, FlipHorizontal2, Loader2, RotateCcw, RotateCw, Save } from 'lucide-react'
import { ingestAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { triggerBlobDownload } from './batchExportZip'

export type ImageAdjustPreset = 'original' | 'paper' | 'bw' | 'contrast'

const PRESET_FILTER: Record<ImageAdjustPreset, string> = {
  original: 'none',
  paper: 'sepia(0.28) contrast(1.04) saturate(0.9) brightness(1.03)',
  bw: 'grayscale(1) contrast(1.12)',
  contrast: 'contrast(1.32) saturate(1.12)',
}

interface ImageQuickAdjustModalProps {
  open: boolean
  onClose: () => void
  asset: AssetDTO
  readOnly?: boolean
  onSavedCopy?: (next: AssetDTO) => void
}

export function ImageQuickAdjustModal({
  open,
  onClose,
  asset,
  readOnly = false,
  onSavedCopy,
}: ImageQuickAdjustModalProps) {
  const v = useM20VaultT()
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)

  const [rotation, setRotation] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [preset, setPreset] = useState<ImageAdjustPreset>('original')
  const [imgStatus, setImgStatus] = useState<{ src: string; status: 'loaded' | 'error' } | null>(null)
  const [saving, setSaving] = useState(false)

  const src = asset.content_url || asset.preview_url || resolveAssetMediaUrl(asset.id, 'original')
  const loaded = imgStatus?.src === src && imgStatus.status === 'loaded'
  const loadError = imgStatus?.src === src && imgStatus.status === 'error'

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (cancelled) return
      imgRef.current = img
      setImgStatus({ src, status: 'loaded' })
    }
    img.onerror = () => {
      if (cancelled) return
      setImgStatus({ src, status: 'error' })
    }
    img.src = src
    return () => {
      cancelled = true
      imgRef.current = null
    }
  }, [open, src])

  useEffect(() => {
    if (!open || !loaded || !imgRef.current || !canvasRef.current) return
    const img = imgRef.current
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const rad = (rotation * Math.PI) / 180
    const swapped = rotation === 90 || rotation === 270
    const w = swapped ? img.naturalHeight || img.height : img.naturalWidth || img.width
    const h = swapped ? img.naturalWidth || img.width : img.naturalHeight || img.height
    canvas.width = Math.max(1, w)
    canvas.height = Math.max(1, h)

    ctx.save()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.filter = PRESET_FILTER[preset]
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate(rad)
    if (flipH) ctx.scale(-1, 1)
    ctx.drawImage(img, -img.naturalWidth / 2 || -img.width / 2, -img.naturalHeight / 2 || -img.height / 2)
    ctx.restore()
  }, [flipH, loaded, open, preset, rotation])

  const resetAll = () => {
    setRotation(0)
    setFlipH(false)
    setPreset('original')
  }

  const exportBlob = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      if (!canvasRef.current) return resolve(null)
      canvasRef.current.toBlob((blob) => resolve(blob), 'image/png')
    })

  const handleDownload = async () => {
    const blob = await exportBlob()
    if (!blob) return
    const safeName = (asset.title || asset.id).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40)
    triggerBlobDownload(blob, `${safeName}-adjusted.png`)
  }

  const handleSaveCopy = async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      const blob = await exportBlob()
      if (!blob) throw new Error(v('adjust.loadError'))
      const file = new File([blob], `${asset.id}-adjusted.png`, { type: 'image/png' })
      const res = await ingestAsset({
        file,
        filename: file.name,
        title: `${asset.title || asset.id} (edited)`,
        stage: asset.stage,
        source_type: 'local',
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({ tone: 'success', title: v('adjust.savedCopy') })
      onSavedCopy?.(res.asset)
      onClose()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSaving(false)
    }
  }

  const presets: readonly { id: ImageAdjustPreset; label: string }[] = [
    { id: 'original', label: v('adjust.presetOriginal') },
    { id: 'paper', label: v('adjust.presetPaper') },
    { id: 'bw', label: v('adjust.presetBw') },
    { id: 'contrast', label: v('adjust.presetContrast') },
  ]

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={v('adjust.title')}
      subtitle={v('adjust.subtitle')}
      widthClass="max-w-2xl"
    >
      <div data-testid="image-quick-adjust-modal" className="space-y-3 text-xs">
        <div className="flex h-[320px] w-full items-center justify-center overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2">
          {loadError ? (
            <span className="text-[11px] text-[var(--danger)]">{v('adjust.loadError')}</span>
          ) : (
            <canvas
              ref={canvasRef}
              data-testid="image-adjust-canvas"
              className="max-h-full max-w-full rounded-[6px] object-contain"
            />
          )}
        </div>

        {/* Transform & Preset controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              data-testid="adjust-rotate-left"
              onClick={() => setRotation((r) => (r + 270) % 360)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{v('adjust.rotateLeft')}</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              data-testid="adjust-rotate-right"
              onClick={() => setRotation((r) => (r + 90) % 360)}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>{v('adjust.rotateRight')}</span>
            </Button>
            <Button
              size="sm"
              variant={flipH ? 'primary' : 'secondary'}
              data-testid="adjust-flip-h"
              onClick={() => setFlipH((f) => !f)}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span>{v('adjust.flipH')}</span>
            </Button>
            <Button size="sm" variant="ghost" data-testid="adjust-reset" onClick={resetAll}>
              {v('adjust.reset')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`adjust-preset-${p.id}`}
                onClick={() => setPreset(p.id)}
                className={`h-7 cursor-pointer rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                  preset === p.id
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
                    : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-2">
          <Button
            size="sm"
            variant="secondary"
            data-testid="adjust-download-png"
            disabled={!loaded || loadError}
            onClick={() => void handleDownload()}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{v('adjust.downloadPng')}</span>
          </Button>
          {!readOnly && (
            <Button
              size="sm"
              variant="primary"
              data-testid="adjust-save-copy"
              disabled={!loaded || loadError || saving}
              onClick={() => void handleSaveCopy()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>{saving ? v('adjust.savingCopy') : v('adjust.saveCopy')}</span>
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
