import { useState } from 'react'
import { CheckCircle2, FileText, Globe, Music, RotateCcw, Star, Video } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { localizeMediaBadge } from '../../i18n/libraryCraftCopy'
import type { FolderOption } from './folderTree'
import { resolveAssetMediaKind } from './media/mediaKind'
import './triageDeck.css'

export const OPEN_INBOX_TRIAGE_EVENT = 'weft:open-inbox-triage'

export type TriageExitDirection = 'curate' | 'folder' | 'skip' | 'trash' | null

export interface TriageCounts {
  curated: number
  filed: number
  skipped: number
  trashed: number
}

const RING_R = 8
const RING_C = 2 * Math.PI * RING_R

/** An unfiled spark has no collection membership and remains in `spark` stage. */
export function isUnfiledSparkAsset(asset: AssetDTO): boolean {
  return asset.stage === 'spark' && (!asset.collection_ids || asset.collection_ids.length === 0)
}

export function filterUnfiledSparkAssets(assets: readonly AssetDTO[]): AssetDTO[] {
  return assets.filter(isUnfiledSparkAsset)
}

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return ''
  const sec = Math.round(ms / 1000)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

function extractDomain(url?: string): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function TriageProgressRing({ done, total }: { done: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 1
  return (
    <svg
      data-testid="triage-progress-ring"
      data-done={done}
      data-total={total}
      width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"
      className="h-5.5 w-5.5 shrink-0 -rotate-90"
    >
      <circle cx="11" cy="11" r={RING_R} fill="none" stroke="var(--line-strong)" strokeWidth="2.2" />
      <circle
        cx="11" cy="11" r={RING_R} fill="none" stroke="var(--ok)" strokeWidth="2.2"
        strokeLinecap="round" strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - ratio)}
      />
    </svg>
  )
}

export function TriageFolderPicker({
  query,
  cursor,
  options,
  onChangeQuery,
  onChangeCursor,
  onSelect,
}: {
  query: string
  cursor: number
  options: readonly FolderOption[]
  onChangeQuery: (q: string) => void
  onChangeCursor: (next: number) => void
  onSelect: (folderId: string, label: string) => void
}) {
  const gc = useGalleryCraftT()
  return (
    <div data-testid="triage-folder-picker" className="rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-popover)]">
      <input
        autoFocus data-testid="triage-folder-search" value={query}
        onChange={(e) => { onChangeQuery(e.target.value); onChangeCursor(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); onChangeCursor(Math.min(options.length - 1, cursor + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); onChangeCursor(Math.max(0, cursor - 1)) }
          else if (e.key === 'Enter' && options[cursor]) {
            e.preventDefault()
            onSelect(options[cursor].value, options[cursor].pathLabel)
          }
        }}
        placeholder={gc('triage.folderPlaceholder')}
        className="h-8 w-full rounded-[var(--radius-control-sm,8px)] border border-[var(--line-control)] bg-[var(--bg-canvas)] px-2.5 text-[length:var(--text-ui)] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--focus-ring)] focus:outline-none"
      />
      <div className="mt-1.5 max-h-36 overflow-y-auto">
        {options.length === 0 ? (
          <div className="px-2 py-2 text-[length:var(--text-meta)] text-[var(--ink-3)]">{gc('triage.folderEmpty')}</div>
        ) : options.map((opt, idx) => (
          <button
            key={opt.value} type="button" data-testid={`triage-folder-opt-${opt.value}`}
            onClick={() => onSelect(opt.value, opt.pathLabel)}
            className={`flex w-full items-center rounded-[var(--radius-chip,6px)] px-2.5 py-1.5 text-left text-[length:var(--text-ui)] cursor-pointer ${
              idx === cursor ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="truncate">{opt.pathLabel}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function TriageTagPicker({
  draft,
  busy,
  onChangeDraft,
  onSubmit,
}: {
  draft: string
  busy: boolean
  onChangeDraft: (next: string) => void
  onSubmit: (tag: string) => void
}) {
  const gc = useGalleryCraftT()
  return (
    <form
      data-testid="triage-tag-picker"
      onSubmit={(e) => { e.preventDefault(); onSubmit(draft) }}
      className="flex items-center gap-2 rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-popover)]"
    >
      <input
        autoFocus data-testid="triage-tag-input" value={draft}
        onChange={(e) => onChangeDraft(e.target.value)}
        placeholder={gc('triage.tagPlaceholder')}
        className="h-8 min-w-0 flex-1 rounded-[var(--radius-control-sm,8px)] border border-[var(--line-control)] bg-[var(--bg-canvas)] px-2.5 text-[length:var(--text-ui)] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--focus-ring)] focus:outline-none"
      />
      <Button size="sm" variant="primary" type="submit" data-testid="triage-tag-submit" disabled={!draft.trim() || busy}>
        {gc('triage.tagApply')}
      </Button>
    </form>
  )
}

export function TriageZeroState({
  counts,
  canUndo,
  busy,
  onUndo,
  onClose,
}: {
  counts: TriageCounts
  canUndo: boolean
  busy: boolean
  onUndo: () => void
  onClose: () => void
}) {
  const gc = useGalleryCraftT()
  return (
    <div data-testid="triage-inbox-zero" className="flex flex-col items-center justify-center gap-3 py-10 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--ok-bg)] text-[var(--ok)]">
        <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
      </span>
      <h3 className="text-[length:var(--text-title)] leading-[var(--leading-title)] font-semibold text-[var(--ink)]">
        {gc('triage.zeroTitle')}
      </h3>
      <p className="max-w-sm text-[length:var(--text-body)] leading-[var(--leading-body)] text-[var(--ink-2)]">
        {gc('triage.zeroDesc')}
      </p>
      <p data-testid="triage-zero-summary" className="font-mono text-[length:var(--text-meta)] leading-[var(--leading-meta)] tabular-nums text-[var(--ink-3)]">
        {gc('triage.zeroSummary', { ...counts })}
      </p>
      <div className="mt-2 flex items-center gap-2">
        {canUndo && (
          <Button size="sm" variant="secondary" data-testid="triage-zero-undo-btn" disabled={busy} onClick={onUndo}>
            <RotateCcw className="h-3.5 w-3.5" /><span>{gc('triage.undo')}</span>
          </Button>
        )}
        <Button size="sm" variant="primary" data-testid="triage-done-btn" onClick={onClose}>
          {gc('triage.doneBtn')}
        </Button>
      </div>
    </div>
  )
}

function AssetStagePreview({ asset }: { asset: AssetDTO }) {
  const { locale } = useI18n()
  const [imgFailed, setImgFailed] = useState(false)
  const kind = resolveAssetMediaKind(asset)
  const domain = extractDomain(asset.source_url)

  if (kind === 'image' && !imgFailed) {
    const src = asset.preview_url || asset.content_url || resolveAssetMediaUrl(asset.id, 'preview1024')
    return (
      <div className="flex h-[240px] w-full items-center justify-center overflow-hidden rounded-[var(--radius-control,10px)] bg-[var(--bg-well)]">
        <img src={src} alt={asset.title || asset.id} draggable={false} onError={() => setImgFailed(true)} className="max-h-full max-w-full object-contain" />
      </div>
    )
  }

  if (kind === 'video') {
    return (
      <div className="relative flex h-[240px] w-full items-center justify-center overflow-hidden rounded-[var(--radius-control,10px)] bg-[var(--bg-well)]">
        <video
          src={asset.content_url || resolveAssetMediaUrl(asset.id, 'original')}
          poster={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
          controls muted playsInline preload="metadata" className="max-h-full max-w-full object-contain"
        />
        <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-[var(--bg-glass-strong)] px-2 py-0.5 text-[length:var(--text-micro)] leading-[var(--leading-micro)] font-semibold text-[var(--ink)]">
          <Video className="h-3 w-3" aria-hidden="true" />{localizeMediaBadge(locale, kind)}
        </span>
      </div>
    )
  }

  if (kind === 'audio') {
    const dur = formatDuration(asset.blob?.duration_ms)
    return (
      <div className="flex h-[200px] w-full flex-col items-center justify-center gap-4 rounded-[var(--radius-control,10px)] bg-[var(--bg-well)] px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--signal)] shadow-[var(--shadow-card)]">
            <Music className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-[length:var(--text-emph)] leading-[var(--leading-emph)] font-semibold text-[var(--ink)]">{asset.title || asset.id}</div>
            {dur && <div className="font-mono text-[length:var(--text-meta)] leading-[var(--leading-meta)] tabular-nums text-[var(--ink-3)]">{dur}</div>}
          </div>
        </div>
        <audio src={asset.content_url || resolveAssetMediaUrl(asset.id, 'original')} controls preload="metadata" className="w-full max-w-md" />
      </div>
    )
  }

  const body = asset.excerpt || asset.summary || asset.note || ''
  const isCode = Boolean(asset.language) && !['markdown', 'md', 'text'].includes((asset.language ?? '').toLowerCase())
  return (
    <div className={`flex h-[220px] w-full flex-col justify-between overflow-hidden rounded-[var(--radius-control,10px)] p-4 ${isCode ? 'bg-[var(--code-stage)] text-[var(--code-ink)]' : 'bg-[var(--bg-well)] text-[var(--ink)]'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[length:var(--text-meta)] leading-[var(--leading-meta)] font-medium text-[var(--ink-2)]">
          {domain ? <Globe className="h-3.5 w-3.5" aria-hidden="true" /> : <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
          <span className={isCode ? 'text-[var(--code-syn-comment)]' : ''}>{domain || asset.language || localizeMediaBadge(locale, kind)}</span>
        </span>
        <span className="rounded-full bg-[var(--bg-surface)]/80 px-2 py-0.5 text-[length:var(--text-micro)] leading-[var(--leading-micro)] font-semibold uppercase tracking-[0.06em] text-[var(--ink-2)]">
          {localizeMediaBadge(locale, kind)}
        </span>
      </div>
      <div className="my-2 min-h-0 flex-1 overflow-y-auto">
        <p className={isCode ? 'whitespace-pre-wrap font-mono text-[length:var(--text-ui)] leading-[var(--leading-ui)]' : 'whitespace-pre-wrap text-[length:var(--text-body)] leading-[var(--leading-body)] text-[var(--ink-2)]'}>
          {body ? body.slice(0, 480) : (asset.title || asset.id)}
        </p>
      </div>
    </div>
  )
}

export interface TriageCardDeckProps {
  queue: readonly AssetDTO[]
  exiting: TriageExitDirection
  busy?: boolean
  onRate: (rating: number) => void
}

/**
 * Centered stacked-card deck displaying the active unfiled asset above up to 2 peeking cards.
 * Obeys Editorial Atelier L1 (<= 1 border on card outer edge; 0 inner borders).
 */
export function TriageCardDeck({ queue, exiting, busy = false, onRate }: TriageCardDeckProps) {
  const gc = useGalleryCraftT()
  const current = queue[0]
  if (!current) return null

  const behind = queue.slice(1, 3)
  const tags = (current.tags ?? []).slice(0, 6).map(formatTagLabel)

  return (
    <div className="weft-triage-stage pb-6" data-testid="triage-card-deck">
      {behind.map((item, idx) => (
        <div key={item.id} aria-hidden="true" data-testid={`triage-behind-card-${idx + 1}`} data-deck-depth={idx + 1} className="weft-triage-behind" />
      ))}

      <article key={current.id} data-testid={`triage-active-card-${current.id}`} data-exit={exiting ?? undefined} className="weft-triage-card weft-triage-front flex flex-col gap-3 p-3.5">
        <AssetStagePreview key={current.id} asset={current} />
        <div className="flex flex-wrap items-start justify-between gap-2 px-0.5">
          <div className="min-w-0 flex-1">
            <h3 data-testid="triage-card-title" className="truncate text-[length:var(--text-emph)] leading-[var(--leading-emph)] font-semibold text-[var(--ink)]">
              {current.title || current.id}
            </h3>
            {tags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1" data-testid="triage-card-tags">
                {tags.map((tg) => (
                  <span key={tg} className="rounded-[var(--radius-chip,6px)] bg-[var(--bg-well)] px-2 py-0.5 text-[length:var(--text-meta)] leading-[var(--leading-meta)] font-medium text-[var(--ink-2)]">
                    #{tg}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label={gc('triage.rateAria', { rating: current.rating })}>
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = star <= current.rating
              return (
                <button
                  key={star} type="button" disabled={busy} data-testid={`triage-rate-${star}`}
                  aria-label={gc('triage.rateAria', { rating: star })} aria-pressed={filled}
                  onClick={() => onRate(star === current.rating ? 0 : star)}
                  className={`flex h-7 w-7 items-center justify-center rounded-[var(--radius-control-sm,8px)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${filled ? 'text-[var(--star)]' : 'text-[var(--ink-3)]'}`}
                >
                  <Star className="h-3.5 w-3.5" fill={filled ? 'currentColor' : 'none'} />
                </button>
              )
            })}
          </div>
        </div>
      </article>
    </div>
  )
}
