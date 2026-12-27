import { useState, type CSSProperties } from 'react'
import { Download, ExternalLink } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { openAsset, resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import { SegmentedPill } from '../../../components/ui/SegmentedPill'
import { formats, labelFor, noteText } from '../../../formats/registry'
import { useI18n } from '../../../i18n'
import { factRows, formatCopy } from '../../../i18n/formatCopy'
import { useUIStore } from '../../../state/ui'
import { fileReason } from '../FileCover'
import { Facts } from '../place/Facts'
import { DocumentStage } from './DocumentStage'
import { isTextFormat, pictureUrl, trashed } from './mediaKind'
import { opensInApp } from './opensInApp'
import '../look/look.css'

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
  // A letter is there to be read; of a deck or a book the cover says more.
  const [view, setView] = useState<'cover' | 'text'>(formats[b?.format ?? '']?.family === 'doc' ? 'text' : 'cover')
  const name = asset.original_name || asset.title
  const canOpen = !readOnly && opensInApp(asset)
  const original = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const download = original + (original.includes('?') ? '&' : '?') + 'download=1'
  const reason = noteText(failed ? 'not_loaded' : fileReason(asset), locale)
  const reading = hasText && (!cover || view === 'text')
  return (
    <div data-testid="file-stage" className="weft-look-player">
      {reading ? (
        // The line below already keeps clear of what stands at the foot.
        <div className="min-h-0 w-full flex-1" style={{ '--lightbox-bottom-clear': '0px' } as CSSProperties}>
          <DocumentStage src={trashed(resolveAssetMediaUrl(asset.id, 'text'), asset)} title={name} mime="text/plain" />
        </div>
      ) : (
        <div className="weft-look-player-body">
          {cover ? <img src={cover} alt={name} draggable={false} onError={() => setFailed(picture)} /> : (
            <div className="weft-look-file">
              <b>{labelFor(b?.format)}</b>
              <h2>{name}</h2>
              {reason && <p>{reason}</p>}
              <Facts rows={factRows(b?.facts, locale).map((row) => [row.label, row.text] as const)} />
            </div>
          )}
        </div>
      )}
      <div className="weft-look-tools">
        {hasText && cover && <SegmentedPill<'cover' | 'text'> value={view} onChange={setView} options={[{ value: 'cover', label: copy.cover }, { value: 'text', label: copy.text }]} />}
        {playback && <span>{b?.media_kind === 'video' ? copy.film : copy.playback}</span>}
        {canOpen && <button type="button" className="weft-tool" data-wide="" onClick={() => void openAsset(asset.id).catch(() => toast({ tone: 'error', title: copy.unavailable }))}><ExternalLink size={15} strokeWidth={1.8} /><span>{copy.open}</span></button>}
        <a className="weft-tool" href={download} download={name}><Download size={15} strokeWidth={1.8} /><span>{copy.download}</span></a>
      </div>
    </div>
  )
}
