import { useState } from 'react'
import { ArrowUpRight, Library } from 'lucide-react'
import { host as hostAdapter } from '../../host'
import { pictureUrl } from '../../features/vault/media/mediaKind'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useUIStore } from '../../state/ui'
import type { AssetPreviewMeta } from './AssetRefChip'
import { stripMarkdownToPlainText } from './markdownBlocks'
import { EmbedAction, EmbedNote } from './MarkdownEmbedFrame'
import { useNamedAsset } from './useNamedAsset'

export function hostOf(url: string | undefined): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0]
  }
}

interface BookmarkBlockProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
}

/**
 * A saved web page (#30): its title, how it begins and where it is from, and its picture when it has one. All of it opens the page
 * itself; the copy in the library is one press further. An asset that is no saved page gets a sentence instead.
 */
export function BookmarkBlock({ assetId, title, meta, onInspect }: BookmarkBlockProps) {
  const { t } = useI18n()
  const dt = useDocsT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [failed, setFailed] = useState<string | null>(null)

  const { data: asset } = useNamedAsset(assetId, !(meta?.title && meta.source_url))
  const sourceUrl = meta?.source_url || asset?.source_url
  const sourceType = meta?.source_type || asset?.source_type
  const name = meta?.title?.trim() || title?.trim() || asset?.title?.trim() || assetId
  const excerpt = stripMarkdownToPlainText(meta?.excerpt || meta?.summary || asset?.excerpt || asset?.summary || '').replace(/\s+/g, ' ')
  const picture = meta?.preview_url || pictureUrl(asset, 'preview1024')
  const isWebClip = sourceType === 'web' || (sourceType === undefined && Boolean(sourceUrl))

  if (!isWebClip) return <div className="weft-embed"><EmbedNote testId={`weft-bookmark-hint-${assetId}`}>{dt('bookmarkClipHintShort')}</EmbedNote></div>

  const open = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (sourceUrl) {
      void hostAdapter.openExternal(sourceUrl).catch(() => {
        pushToast({ tone: 'error', title: t('common.actionFailed') })
      })
    } else onInspect?.(assetId)
  }

  return (
    <div data-testid={`weft-bookmark-${assetId}`} className="weft-embed weft-embed-row weft-link">
      <div className="weft-link-words">
        <button type="button" data-testid={`weft-bookmark-open-${assetId}`} title={dt('bookmarkOpen')} onClick={open} className="weft-link-name">{name}</button>
        {excerpt && <span className="weft-link-excerpt">{excerpt}</span>}
        <div className="weft-link-host">
          {hostOf(sourceUrl) || t('media.interactive')}
          {sourceUrl && <ArrowUpRight size={13} aria-hidden="true" />}
          {sourceUrl && onInspect && (
            <div className="weft-embed-acts">
              <EmbedAction testId={`weft-bookmark-inspect-${assetId}`} label={dt('bookmarkInLibrary')} icon={<Library size={14} />} onClick={() => onInspect(assetId)} />
            </div>
          )}
        </div>
      </div>
      {picture && failed !== picture && <img src={picture} alt="" loading="lazy" decoding="async" onError={() => setFailed(picture)} />}
    </div>
  )
}
