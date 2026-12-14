import { useState } from 'react'
import { Copy, FolderOpen, Maximize2, QrCode, SlidersHorizontal, Star, Trash2 } from 'lucide-react'
import { formatWeftAssetRef, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { AssetShareQrModal } from './AssetShareQrModal'
import { ColorSwatchCopy } from './ColorSwatchCopy'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { resolveAssetMediaKind } from './media/mediaKind'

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
  const palette = asset.blob?.palette ?? []
  const iconBtn =
    'cursor-pointer rounded-[5px] p-1.5 text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'

  return (
    <>
      <div
        onClick={() => onOpenLightbox?.(asset)}
        className="group relative mb-3 shrink-0 cursor-pointer overflow-hidden rounded-[8px] bg-[var(--bg-well)]"
      >
        {kind === 'image' || kind === 'video' ? (
          <img
            src={asset.preview_url || resolveAssetMediaUrl(asset.id, 'preview1024')}
            alt={asset.title}
            className="aspect-[16/10] w-full object-cover"
          />
        ) : (
          <div className="p-3">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {asset.language || asset.blob?.mime || kind}
            </div>
            <p className="mt-1 line-clamp-4 text-[11px] leading-relaxed text-[var(--ink-2)]">
              {asset.summary || asset.excerpt || asset.note || asset.title}
            </p>
          </div>
        )}
        <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-[5px] bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Maximize2 className="h-3 w-3" />
        </span>
      </div>

      <ColorSwatchCopy palette={palette} onFilterByColor={onFilterByColor} />

      <input
        value={titleDraft}
        disabled={readOnly}
        aria-label={g('inspector.title')}
        onChange={(e) => onTitleChange(e.target.value)}
        onBlur={onTitleCommit}
        className="w-full rounded-[5px] border border-transparent bg-transparent px-1 py-0.5 text-[13px] font-semibold text-[var(--ink)] hover:border-[var(--line)] focus:border-[var(--line-strong)] focus:bg-[var(--bg-surface)] focus:outline-none"
      />
      <div className="mt-0.5 px-1 font-mono text-[10px] text-[var(--ink-3)]">
        {(asset.blob?.mime?.split('/')[1] || kind).toUpperCase()}
        {asset.blob?.width && asset.blob?.height ? ` · ${asset.blob.width}×${asset.blob.height}` : ''}
        {` · ${formatBytes(asset.blob?.size)}`}
      </div>

      <div className="mt-2.5 flex items-center justify-between border-b border-[var(--line)] pb-3">
        <div role="group" aria-label={g('inspector.rating')} className="flex items-center gap-0.5">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              disabled={readOnly}
              aria-pressed={star <= asset.rating}
              aria-label={g('inspector.rate', { rating: star })}
              onClick={() => onRate(asset.rating === star ? 0 : star)}
              className="cursor-pointer p-0.5 disabled:opacity-40"
            >
              <Star
                className={`h-3.5 w-3.5 ${
                  star <= asset.rating
                    ? 'fill-[var(--star)] text-[var(--star)]'
                    : 'text-[var(--line-strong)] hover:text-[var(--star)]'
                }`}
              />
            </button>
          ))}
        </div>

        <div className="flex items-center gap-0.5">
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
              } catch {
                pushToast({ tone: 'error', title: t('common.actionFailed') })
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
                void Promise.resolve(host.reveal?.({ kind: 'asset', assetId: asset.id })).catch(() => {
                  pushToast({ tone: 'error', title: t('common.actionFailed') })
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
