import { useState } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { formatTagLabel } from '../../api/endpoints/vault'
import { labelFor, noteText } from '../../formats/registry'
import { useI18n } from '../../i18n'
import { AssetMediaCaption } from './AssetMediaCaption'
import { pictureUrl, resolveAssetMediaKind } from './media/mediaKind'
import { CardHeader, CardFooter, MediaMat } from './CardChrome'

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}

/** Why there is no cover: the note, or the state it is in. Empty when nothing is missing. */
export function fileReason(asset: AssetDTO) {
  const b = asset.blob
  return b?.preview === 'none' ? b.preview_note : b?.preview === 'ready' ? '' : b?.preview
}

/** Name and reason, where a cover would be. */
function FileName({ asset, failed }: { asset: AssetDTO; failed: boolean }) {
  const { locale } = useI18n()
  const reason = noteText(failed ? 'not_loaded' : fileReason(asset), locale)
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden p-3 text-left">
      <strong className="line-clamp-2 break-all text-xs font-medium">{asset.original_name || asset.title}</strong>
      {reason && <p className="text-[11px] leading-relaxed text-[var(--ink-2)]">{reason}</p>}
    </div>
  )
}

/** The cover alone, whole, for a hover preview or a popover. */
export function FileCover({ asset }: { asset: AssetDTO }) {
  const [failed, setFailed] = useState('')
  const src = pictureUrl(asset, 'preview1024')
  if (!src || failed === src) return <FileName asset={asset} failed={!!failed} />
  return (
    <img className="h-full w-full object-contain" src={src} alt={asset.title} loading="lazy" onError={() => setFailed(src)} />
  )
}

/** A gallery card for a format without a card of its own. */
export function FileCard({ asset }: { asset: AssetDTO }) {
  const [failed, setFailed] = useState('')
  const src = pictureUrl(asset, 'thumb256')
  const kind = resolveAssetMediaKind(asset)
  const fill = kind === 'image' || kind === 'video'
  const tags = (asset.tags ?? []).filter(tag => tag.ns !== 'lang').map(formatTagLabel)
  return (
    <div className="weft-doc-sheet flex h-full w-full flex-col overflow-hidden">
      <div className="px-3 pt-2"><CardHeader asset={asset} icon="file" label={labelFor(asset.blob?.format)} /></div>
      {src && failed !== src ? (
        <MediaMat>
          <img className={fill ? 'weft-tile-media h-full w-full object-cover' : 'h-full w-full object-contain'}
            src={src} alt={asset.title} loading="lazy" onError={() => setFailed(src)} />
          <AssetMediaCaption asset={asset} variant={kind === 'video' ? 'video' : 'image'}
            palette={(asset.blob?.palette ?? []).slice(0, 5)} tone="scrim" />
        </MediaMat>
      ) : <FileName asset={asset} failed={!!failed} />}
      <div className="px-3 pb-2">
        <CardFooter asset={asset} tags={tags.slice(0, 2)} extra={Math.max(0, tags.length - 2)} detail={fileSize(asset.blob?.size ?? 0)} />
      </div>
    </div>
  )
}
