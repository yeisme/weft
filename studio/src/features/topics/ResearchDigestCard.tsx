import { CheckCircle2, ExternalLink, FileText, LayoutDashboard, Sparkles } from 'lucide-react'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { AssetDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { translate } from '../../i18n'
import { useUIStore } from '../../state/ui'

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
  const { st } = useM13SpatialT()
  const pushToast = useUIStore((s) => s.pushToast)
  const isRead = Boolean(digest.read_at)
  const highlights = digest.diff_highlights ?? []
  const attachedIds = digest.attached_asset_ids ?? []
  const sources = digest.sources ?? []

  return (
    <article
      data-testid={`research-digest-${digest.id}`}
      data-highlighted={highlighted ? 'true' : undefined}
      className={`rounded-[14px] border bg-[var(--bg-surface)] p-4 transition-colors ${
        highlighted
          ? 'border-[var(--signal)] ring-2 ring-[var(--signal)]/30 shadow-[var(--shadow-card)]'
          : isRead
            ? 'border-[var(--line)]'
            : 'border-[var(--signal-border)] shadow-[var(--shadow-card)]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {!isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--signal)]" />}
            <h4 className="truncate text-[13px] font-semibold text-[var(--ink)]">{digest.title}</h4>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--ink-3)]">
            <span>{digest.created_at.slice(0, 16).replace('T', ' ')}</span>
            {digest.duration_ms > 0 && <span>· {digest.duration_ms}ms</span>}
            {isRead && (
              <Badge tone="neutral" className="text-[9.5px]">
                {st('research.markedRead')}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isRead && !readOnly && (
            <Button
              size="xs"
              variant="secondary"
              disabled={markingRead}
              data-testid={`digest-mark-read-${digest.id}`}
              onClick={() => onMarkRead(digest)}
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>{st('research.markRead')}</span>
            </Button>
          )}
          {!readOnly && (
            <Button
              size="xs"
              variant="secondary"
              disabled={sendingToCanvas}
              data-testid={`digest-send-canvas-${digest.id}`}
              onClick={() => onSendToCanvas(digest)}
            >
              <LayoutDashboard className="h-3 w-3" />
              <span>{st('research.sendToCanvas')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Diff Highlights vs Previous Run */}
      {highlights.length > 0 && (
        <div className="mt-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2">
          <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold text-[var(--ink-2)]">
            <Sparkles className="h-3 w-3 text-[var(--star)]" />
            <span>{st('research.diffHighlights')}</span>
          </div>
          <ul className="space-y-1 text-[11.5px] leading-relaxed text-[var(--ink)]">
            {highlights.map((line, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--signal)]" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Structured Markdown Summary */}
      {digest.summary_md && (
        <div className="mt-3">
          <WeftMarkdown content={digest.summary_md} showToolbar={false} hideMeta compact />
        </div>
      )}

      {/* Auto-Attached Vault Assets */}
      {attachedIds.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-[var(--line)] pt-2.5">
          <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
            {st('research.attachedAssets')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {attachedIds.map((aid) => {
              const asset = assetsById.get(aid)
              return (
                <button
                  key={aid}
                  type="button"
                  data-testid={`digest-attached-asset-${aid}`}
                  onClick={() => onOpenAsset(aid)}
                  className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--signal-border)] hover:text-[var(--signal)] cursor-pointer"
                >
                  <FileText className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                  <span className="truncate">{asset?.title || aid}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Sources */}
      {sources.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--ink-3)]">
          <span className="font-medium">{st('research.sources')}:</span>
          {sources.slice(0, 4).map((src, idx) => (
            <button
              key={`${src.url}-${idx}`}
              type="button"
              onClick={() => {
                void host.openExternal(src.url).catch(() => {
                  pushToast({ tone: 'error', title: translate('common.actionFailed') })
                })
              }}
              className="inline-flex max-w-[200px] items-center gap-1 text-[var(--signal)] hover:underline cursor-pointer"
            >
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">{src.title || src.url}</span>
            </button>
          ))}
        </div>
      )}
    </article>
  )
}
