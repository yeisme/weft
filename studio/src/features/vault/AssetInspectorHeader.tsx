import { useState } from 'react'
import { Copy, FolderOpen, Maximize2, QrCode, SlidersHorizontal, Star, Trash2 } from 'lucide-react'
import { formatWeftAssetRef } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { GrowingLine } from '../../components/ui/GrowingLine'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { AssetShareQrModal } from './AssetShareQrModal'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { ObjectStand, PaintChips } from './objects/InspectorParts'
import { resolveAssetMediaKind } from './media/mediaKind'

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
  const iconBtn =
    'cursor-pointer rounded-[5px] p-1.5 text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'

  return (
    <>
      <ObjectStand asset={asset} onOpen={onOpenLightbox && (() => onOpenLightbox(asset))} />

      <GrowingLine
        value={titleDraft}
        disabled={readOnly}
        aria-label={g('inspector.title')}
        onChange={onTitleChange}
        onBlur={onTitleCommit}
        className="-mx-1.5 block w-[calc(100%+12px)] resize-none overflow-hidden rounded-[8px] border border-transparent bg-transparent px-1.5 py-0.5 text-[16px] leading-6 font-semibold break-words text-[var(--ink)] hover:bg-[var(--bg-hover)] focus:border-[var(--line-control)] focus:bg-[var(--bg-surface)] focus:outline-none"
      />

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

      <PaintChips asset={asset} onFilterByColor={onFilterByColor} />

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
