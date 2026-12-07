import { Copy, FolderOpen, Maximize2, Star, Trash2 } from 'lucide-react'
import { formatWeftAssetRef, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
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
  const pushToast = useUIStore((s) => s.pushToast)
  const kind = resolveAssetMediaKind(asset)
  const palette = asset.blob?.palette ?? []

  return (
    <>
      <div
        onClick={() => onOpenLightbox?.(asset)}
        className="group relative mb-3 shrink-0 overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] cursor-pointer"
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

      {palette.length > 0 && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {palette.slice(0, 6).map((hex) => (
              <button
                key={hex}
                type="button"
                title={hex}
                onClick={() => onFilterByColor?.(hex)}
                style={{ backgroundColor: hex }}
                className="h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer"
              />
            ))}
          </div>
          <span className="font-mono text-[10px] text-[var(--ink-3)]">{palette[0]}</span>
        </div>
      )}

      <input
        value={titleDraft}
        disabled={readOnly}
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
        <div className="flex items-center gap-0.5" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              disabled={readOnly}
              aria-label={`Rate ${star}`}
              onClick={() => onRate(asset.rating === star ? 0 : star)}
              className="p-0.5 cursor-pointer disabled:opacity-40"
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
            title={t('inspector.copyRef')}
            onClick={async () => {
              await host.copyText(formatWeftAssetRef(asset.id))
              pushToast({ tone: 'success', title: t('common.copied') })
            }}
            className="rounded-[5px] p-1.5 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          {onOpenLightbox && (
            <button
              type="button"
              title={t('inspector.openLightbox')}
              onClick={() => onOpenLightbox(asset)}
              className="rounded-[5px] p-1.5 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
          {host.caps.reveal && host.reveal && (
            <button
              type="button"
              title={t('inspector.reveal')}
              onClick={() => void host.reveal?.({ kind: 'asset', assetId: asset.id })}
              className="rounded-[5px] p-1.5 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              title={confirmDel ? t('common.confirmDelete') : t('common.delete')}
              onClick={onDelete}
              className={`rounded-[5px] p-1.5 cursor-pointer ${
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
    </>
  )
}
