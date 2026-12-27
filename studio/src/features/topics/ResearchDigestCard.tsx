import { ExternalLink, FileText } from 'lucide-react'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { AssetDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { host } from '../../host'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { translate, useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { ago } from '../ai/layer/agentNow'

export interface ResearchDigestCardProps {
  digest: ResearchDigestDTO
  highlighted?: boolean
  assetsById: Map<string, AssetDTO>
  readOnly: boolean
  markingRead: boolean
  sendingToCanvas: boolean
  onMarkRead: (digest: ResearchDigestDTO) => void
  onSendToCanvas: (digest: ResearchDigestDTO) => void
  onOpenAsset: (assetId: string) => void
}

/** What one look at the web brought: first what is new, then the whole of it. */
export function ResearchDigestCard({
  digest,
  highlighted = false,
  assetsById,
  readOnly,
  markingRead,
  sendingToCanvas,
  onMarkRead,
  onSendToCanvas,
  onOpenAsset,
}: ResearchDigestCardProps) {
  const zh = useI18n().locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const pushToast = useUIStore((s) => s.pushToast)
  const isRead = Boolean(digest.read_at)
  const highlights = digest.diff_highlights ?? []
  const attachedIds = digest.attached_asset_ids ?? []
  const sources = digest.sources ?? []

  return (
    <article data-testid={`research-digest-${digest.id}`} data-highlighted={highlighted ? 'true' : undefined} data-chosen={highlighted || undefined} className="weft-block weft-digest" data-big="">
      <header>
        {!isRead && <i className="weft-dot" style={{ background: 'var(--signal)' }} title={zh ? '还没读' : 'Unread'} />}
        <h3>{digest.title}</h3>
        <small>{ago(digest.created_at, zh)}</small>
        {!readOnly && (
          <span>
            {!isRead && <button type="button" className="weft-chip" data-size="sm" disabled={markingRead} data-testid={`digest-mark-read-${digest.id}`} onClick={() => onMarkRead(digest)}>{st('research.markRead')}</button>}
            <button type="button" className="weft-chip" data-size="sm" disabled={sendingToCanvas} data-testid={`digest-send-canvas-${digest.id}`} onClick={() => onSendToCanvas(digest)}>{st('research.sendToCanvas')}</button>
          </span>
        )}
      </header>

      {highlights.length > 0 && (
        <div className="weft-digest-new">
          <p>{st('research.diffHighlights')}</p>
          <ul>{highlights.map((line) => <li key={line}>{line}</li>)}</ul>
        </div>
      )}
      {digest.summary_md && <div className="mt-2"><WeftMarkdown content={digest.summary_md} showToolbar={false} hideMeta compact /></div>}

      {(attachedIds.length > 0 || sources.length > 0) && (
        <footer>
          {attachedIds.map((id) => (
            <button key={id} type="button" className="weft-chip" data-size="sm" data-testid={`digest-attached-asset-${id}`} onClick={() => onOpenAsset(id)}><FileText size={13} aria-hidden="true" /><span className="max-w-[200px] truncate">{assetsById.get(id)?.title || id}</span></button>
          ))}
          {sources.slice(0, 4).map((source, i) => (
            <button key={`${source.url}-${i}`} type="button" className="weft-chip" data-size="sm" title={source.url} onClick={() => void host.openExternal(source.url).catch(() => pushToast({ tone: 'error', title: translate('common.actionFailed') }))}><ExternalLink size={13} aria-hidden="true" /><span className="max-w-[200px] truncate">{source.title || source.url}</span></button>
          ))}
        </footer>
      )}
    </article>
  )
}
