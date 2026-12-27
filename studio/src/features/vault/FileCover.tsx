import { useState } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { noteText } from '../../formats/registry'
import { useI18n } from '../../i18n'
import { pictureUrl } from './media/mediaKind'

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
      <strong className="line-clamp-2 break-all text-[13px] font-medium">{asset.original_name || asset.title}</strong>
      {reason && <p className="text-[12px] leading-relaxed text-[var(--ink-2)]">{reason}</p>}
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
