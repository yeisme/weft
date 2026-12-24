import { useState } from 'react'
import { Copy, FolderOpen, Maximize2, QrCode, SlidersHorizontal, Star, Trash2 } from 'lucide-react'
import { formatWeftAssetRef } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useNextLook } from '../../look/nextLook'
import { useUIStore } from '../../state/ui'
import { AssetShareQrModal } from './AssetShareQrModal'
import { ColorSwatchCopy } from './ColorSwatchCopy'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { ObjectStand, PaintChips } from './objects/InspectorParts'
import { pictureUrl, formatDurationMs, resolveAssetMediaKind } from './media/mediaKind'

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface AssetInspectorHeaderProps {
  asset: AssetDTO
  titleDraft: string
  readOnly: boolean
  confirmDel: boolean
  onTitleChange: (val: string) => void
  onTitleCommit: () => void
  onRate: (rating: number) => void
  onOpenLightbox?: (asset: AssetDTO) => void
  onFilterByColor?: (hex: string) => void
  onDelete: () => void
}

export function AssetInspectorHeader({
  asset,
  titleDraft,
  readOnly,
  confirmDel,
  onTitleChange,
  onTitleCommit,
  onRate,
  onOpenLightbox,
  onFilterByColor,
  onDelete,
}: AssetInspectorHeaderProps) {
  const { t } = useI18n()
  const g = useGalleryT()
  const v = useM20VaultT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [qrOpen, setQrOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const kind = resolveAssetMediaKind(asset)
  const next = useNextLook()
  const previewUrl = pictureUrl(asset, 'preview1024')
  const [failedPreview, setFailedPreview] = useState<string>()
  const metadata = [
    (asset.blob?.mime?.split('/')[1] || kind).toUpperCase(),
    asset.blob?.width && asset.blob.height ? `${asset.blob.width}×${asset.blob.height}` : null,
    asset.blob?.duration_ms ? formatDurationMs(asset.blob.duration_ms) : null,
    asset.blob?.size ? formatBytes(asset.blob.size) : null,
  ].filter(Boolean).join(' · ')
  const palette = asset.blob?.palette ?? []
  const iconBtn =
    'cursor-pointer rounded-[5px] p-1.5 text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'

  return (
    <>
      {next ? <ObjectStand asset={asset} onOpen={onOpenLightbox && (() => onOpenLightbox(asset))} /> : <button
        type="button"
        disabled={!onOpenLightbox}
        aria-label={onOpenLightbox ? `${t('inspector.openLightbox')} · ${asset.title}` : asset.title}
        onClick={() => onOpenLightbox?.(asset)}
        className="group relative mb-2.5 block w-full overflow-hidden rounded-[var(--radius-control)] bg-[var(--bg-well)] text-left enabled:cursor-pointer"
      >
        {previewUrl && failedPreview !== previewUrl ? (
          <img
            src={previewUrl}
            onError={() => setFailedPreview(previewUrl)}
            alt={asset.title}
            className="aspect-[16/10] max-h-[32vh] w-full object-contain"
          />
        ) : (
          <span className="block p-4 [overflow-wrap:anywhere]">
            <span className="block pr-6 font-mono text-[11px] uppercase tracking-wider text-[var(--signal)]">
              {asset.language || asset.blob?.mime || kind}
            </span>
            <span className="mt-2 line-clamp-4 text-[13px] leading-relaxed text-[var(--ink-2)]">
              {asset.summary || asset.excerpt || asset.note || asset.title}
            </span>
          </span>
        )}
        {onOpenLightbox && (
          <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-[5px] bg-black/55 text-white opacity-75 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Maximize2 className="h-3 w-3" />
          </span>
        )}
      </button>}

      <input
        value={titleDraft}
        title={titleDraft}
        disabled={readOnly}
        aria-label={g('inspector.title')}
        onChange={(e) => onTitleChange(e.target.value)}
        onBlur={onTitleCommit}
        className="w-full rounded-[5px] border border-transparent bg-transparent px-1 py-0.5 text-[16px] leading-6 font-semibold text-[var(--ink)] hover:border-[var(--line)] focus:border-[var(--line-strong)] focus:bg-[var(--bg-surface)] focus:outline-none"
      />
      {!next && <div className="mt-0.5 px-1 font-mono text-[11px] text-[var(--ink-2)] [overflow-wrap:anywhere]">
        {metadata}
      </div>}

      <div className="my-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div role="group" aria-label={g('inspector.rating')} className="flex items-center gap-0.5">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              disabled={readOnly}
              aria-pressed={star <= asset.rating}
              aria-label={g('inspector.rate', { rating: star })}
              onClick={() => onRate(asset.rating === star ? 0 : star)}
              className="cursor-pointer py-1.5 px-0.5 disabled:opacity-60"
            >
              <Star
                className={`h-3.5 w-3.5 ${
                  star <= asset.rating
                    ? 'fill-[var(--star)] text-[var(--star)]'
                    : 'text-[var(--ink-3)] hover:text-[var(--star)]'
                }`}
              />
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-0.5">
          <button
            type="button"
            data-testid="inspector-qr-btn"
            title={v('qr.trigger')}
            aria-label={v('qr.trigger')}
            onClick={() => setQrOpen(true)}
            className={iconBtn}
          >
            <QrCode className="h-3.5 w-3.5" />
          </button>
          {kind === 'image' && (
            <button
              type="button"
              data-testid="inspector-adjust-btn"
              title={v('adjust.trigger')}
              aria-label={v('adjust.trigger')}
              onClick={() => setAdjustOpen(true)}
              className={iconBtn}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            title={t('inspector.copyRef')}
            aria-label={t('inspector.copyRef')}
            onClick={async () => {
              try {
                await host.copyText(formatWeftAssetRef(asset.id))
                pushToast({ tone: 'success', title: t('common.copied') })
              } catch (err) {
                pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
              }
            }}
            className={iconBtn}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          {onOpenLightbox && (
            <button
              type="button"
              title={t('inspector.openLightbox')}
              aria-label={t('inspector.openLightbox')}
              onClick={() => onOpenLightbox(asset)}
              className={iconBtn}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
          {host.caps.reveal && host.reveal && (
            <button
              type="button"
              title={t('inspector.reveal')}
              aria-label={t('inspector.reveal')}
              onClick={() => {
                void Promise.resolve(host.reveal?.({ kind: 'asset', assetId: asset.id })).catch((err) => {
                  pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
                })
              }}
              className={iconBtn}
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              title={confirmDeleteLabel(confirmDel, t)}
              aria-label={confirmDeleteLabel(confirmDel, t)}
              onClick={onDelete}
              className={`cursor-pointer rounded-[5px] p-1.5 ${
                confirmDel
                  ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                  : 'text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {next && <PaintChips asset={asset} onFilterByColor={onFilterByColor} />}
      {!next && palette.length > 0 && (
        <div className="[&>div>div:first-child]:flex-wrap [&>div>div:first-child>div]:flex-wrap">
          <ColorSwatchCopy palette={palette} onFilterByColor={onFilterByColor} />
        </div>
      )}

      {qrOpen && (
        <AssetShareQrModal
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          assetId={asset.id}
          title={asset.title}
        />
      )}
      {kind === 'image' && adjustOpen && (
        <ImageQuickAdjustModal
          open={adjustOpen}
          onClose={() => setAdjustOpen(false)}
          asset={asset}
          readOnly={readOnly}
        />
      )}
    </>
  )
}

function confirmDeleteLabel(confirmDel: boolean, t: ReturnType<typeof useI18n>['t']): string {
  return confirmDel ? t('common.confirmDelete') : t('common.delete')
}
