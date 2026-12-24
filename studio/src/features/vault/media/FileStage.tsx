import { useState, type CSSProperties } from 'react'
import type { AssetDTO } from '../../../api/types.gen'
import { openAsset, resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import { SegmentedPill } from '../../../components/ui/SegmentedPill'
import { Button } from '../../../components/ui/Button'
import { formats, labelFor, noteText } from '../../../formats/registry'
import { useI18n } from '../../../i18n'
import { factRows, formatCopy } from '../../../i18n/formatCopy'
import { useUIStore } from '../../../state/ui'
import { fileReason, fileSize } from '../FileCard'
import { DocumentStage } from './DocumentStage'
import { isTextFormat, pictureUrl } from './mediaKind'

/**
 * A file no viewer here can play or page through: its cover as large as the stage allows, its text when it has some, and
 * the way to the original. What is known about it stands in the inspector, and here only when there is nothing to see.
 */
export function FileStage({ asset, playback = false, readOnly = false }: {
  asset: AssetDTO; playback?: boolean; readOnly?: boolean
}) {
  const { locale } = useI18n()
  const copy = formatCopy(locale)
  const toast = useUIStore(s => s.pushToast)
  const b = asset.blob
  const [failed, setFailed] = useState('')
  const picture = pictureUrl(asset, 'preview1024') ?? ''
  const cover = picture && failed !== picture ? asset.display_url && b?.media_kind !== 'video' ? asset.display_url : picture : ''
  const hasText = Boolean(b?.has_text && !isTextFormat(b.format))
  const [view, setView] = useState<'cover' | 'text'>('cover')
  const name = asset.original_name || asset.title
  const format = formats[b?.format ?? 'other']
  const canOpen = !readOnly && format?.open && !/\.(docm|xlsm|pptm)$/i.test(name) &&
    (format.extensions.some(ext => name.toLowerCase().endsWith(ext)) || b?.format === 'alac')
  const original = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const download = original + (original.includes('?') ? '&' : '?') + 'download=1'
  const reason = noteText(failed ? 'not_loaded' : fileReason(asset), locale)
  const reading = hasText && (!cover || view === 'text')
  return (
    <div data-testid="file-stage" className="relative flex h-full w-full flex-col items-center gap-4 pb-[max(1.25rem,calc(var(--lightbox-bottom-clear,0px)+0.5rem))]">
      {hasText && cover && (
        <div className="absolute inset-x-0 top-3 z-10 flex justify-center max-md:top-14">
          <SegmentedPill<'cover' | 'text'> value={view} onChange={setView}
            options={[{ value: 'cover', label: copy.cover }, { value: 'text', label: copy.text }]} />
        </div>
      )}
      {reading ? (
        // The line below already keeps clear of the bars at the bottom.
        <div className="min-h-0 w-full flex-1 max-md:pt-14" style={{ '--lightbox-bottom-clear': '0px' } as CSSProperties}>
          <DocumentStage src={resolveAssetMediaUrl(asset.id, 'text')} title={name} mime="text/plain" />
        </div>
      ) : cover ? (
        <div className="flex min-h-0 w-full flex-1 items-center justify-center px-6 pt-14 max-md:px-3 max-md:pt-28">
          <img src={cover} alt={name} draggable={false} onError={() => setFailed(picture)}
            className="max-h-full max-w-full rounded-[6px] object-contain" />
        </div>
      ) : (
        <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-auto px-6 pt-14 max-md:px-3">
          <div className="at-card w-full max-w-md space-y-3 p-6">
            <p className="font-mono text-lg text-[var(--ink-3)]">{labelFor(b?.format)}</p>
            <h2 className="at-title break-all">{name}</h2>
            {reason && <p className="text-sm text-[var(--ink-2)]">{reason}</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              {factRows(b?.facts, locale).map(row => (
                <div key={row.label} className="contents">
                  <dt className="text-[var(--ink-3)]">{row.label}</dt>
                  <dd className="whitespace-pre-wrap break-words">{row.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
      <div className="flex max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 px-3 text-xs text-[var(--ink-2)]">
        {playback && <span className="basis-full text-center">{b?.media_kind === 'video' ? copy.film : copy.playback}</span>}
        <span className="min-w-0 truncate">
          {labelFor(b?.format)} · {fileSize(b?.size ?? 0)}{cover && <> · {name}</>}
        </span>
        <span className="flex items-center gap-2">
          <a className="inline-flex items-center underline underline-offset-2 max-md:min-h-11" href={download} download={name}>{copy.download}</a>
          {canOpen && <Button className="max-md:h-11" onClick={() => void openAsset(asset.id).catch(() => toast({ tone: 'error', title: copy.unavailable }))}>{copy.open}</Button>}
        </span>
      </div>
    </div>
  )
}
