import { useMemo, useState, type CSSProperties } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, RotateCw, Star } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { MarkdownCardPreview, paginateMarkdownCard } from '../../components/markdown/MarkdownCardPreview'
import { getStageColor } from '../../design/stageColors'
import { host } from '../../host'
import { useI18n, useI18nStore } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useUIStore } from '../../state/ui'
import { CardTags } from './AssetCardDocPreviews'
import { SourceBadge, useSourceBadge } from './cardHelpers'
import { DOG_EAR_GRADIENT, EDITORIAL_SERIF, PAPER_NOTE_BG } from './cardTokens'

interface PaperNoteCardProps {
  asset: AssetDTO
  isHero: boolean
  topTags: string[]
  extraTagCount: number
  charCount: number
}

export function PaperNoteCard({ asset, isHero, topTags, extraTagCount, charCount }: PaperNoteCardProps) {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const badge = useSourceBadge(asset, 'document', false)
  const body = asset.note || asset.excerpt || asset.summary || lct('card.emptySnippet')

  const pages = useMemo(() => paginateMarkdownCard(body, isHero ? 260 : 195), [body, isHero])
  const [pageIdx, setPageIdx] = useState(0)
  const [turnDir, setTurnDir] = useState<'none' | 'next' | 'prev'>('none')
  const [flipped, setFlipped] = useState(false)
  const [copied, setCopied] = useState(false)
  const safeIdx = Math.min(pageIdx, pages.length - 1)
  const allTags = (asset.tags ?? []).map((t) => (typeof t === 'string' ? t : t.value)).filter(Boolean)

  const handleTurn = (delta: number) => {
    setTurnDir(delta > 0 ? 'next' : 'prev')
    setPageIdx((prev) => (prev + delta + pages.length) % pages.length)
  }

  const handleCopy = () => {
    void host.copyText(body).then(
      () => {
        setCopied(true)
        pushToast({ tone: 'success', title: zh ? '已复制卡片文本' : 'Copied note text' })
        setTimeout(() => setCopied(false), 1400)
      },
      () => pushToast({ tone: 'error', title: zh ? '复制失败' : 'Copy failed' }),
    )
  }

  return (
    <div className="weft-doc-sheet weft-flip-scene at-fold h-full w-full" style={{ '--fold': '22px' } as CSSProperties}>
      <div data-testid={`paper-note-flip-${asset.id}`} data-flipped={flipped ? 'true' : 'false'} className="weft-flip-card">
        <div
          className={`weft-flip-face weft-flip-front weft-doc-front h-full w-full ${flipped ? 'pointer-events-none' : ''}`}
          style={{ backgroundColor: PAPER_NOTE_BG }}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-3.5 w-3.5 rounded-br-[inherit] weft-paper-corner"
            style={{ backgroundImage: DOG_EAR_GRADIENT }}
          />
          <div className="flex min-w-0 items-center justify-between gap-2">
            <SourceBadge icon={badge.icon} label={badge.label} mono={badge.mono} />
            <div className="flex shrink-0 items-center gap-1">
              {asset.rating > 0 && (
                <span data-testid={`tile-rating-${asset.id}`} className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]">
                  <Star className="h-2.5 w-2.5 fill-current" />
                  {asset.rating}
                </span>
              )}
              <button
                type="button"
                data-testid={`paper-note-flip-btn-${asset.id}`}
                aria-label={zh ? '翻转卡片背面' : 'Flip card'}
                title={zh ? '翻转卡片背面' : 'Flip card'}
                onClick={(e) => { e.stopPropagation(); setFlipped(true) }}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--bg-well)]/80 text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] group-hover:opacity-100 group-focus-within:opacity-100 cursor-pointer"
              >
                <RotateCw className="h-2.5 w-2.5" />
              </button>
            </div>
          </div>

          <div className="weft-doc-title line-clamp-2 text-[var(--ink)]" style={{ fontFamily: `var(--font-serif, ${EDITORIAL_SERIF})` }}>
            {asset.title || asset.id}
          </div>

          <div
            key={`${safeIdx}-${turnDir}`}
            data-testid={`paper-note-page-${asset.id}`}
            data-turn-dir={turnDir}
            className="weft-page-sheet weft-doc-body text-[var(--ink-2)]"
          >
            <MarkdownCardPreview content={pages[safeIdx] ?? ''} maxBlocks={isHero ? 5 : 4} />
          </div>

          <div className="weft-doc-meta text-[var(--ink-2)]">
            {pages.length > 1 && (
              <div
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)]/90 px-1.5 py-0.5"
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <button type="button" data-testid={`paper-note-prev-${asset.id}`} aria-label={zh ? '上一页' : 'Previous page'} onKeyDown={(e) => e.stopPropagation()} onClick={() => handleTurn(-1)} className="rounded-full p-0.5 text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer">
                  <ChevronLeft className="h-2.5 w-2.5" />
                </button>
                <span data-testid={`paper-note-pager-${asset.id}`} className="font-mono text-[9.5px] tabular-nums text-[var(--ink-2)]">
                  {safeIdx + 1}/{pages.length}
                </span>
                <button type="button" data-testid={`paper-note-next-${asset.id}`} aria-label={zh ? '下一页' : 'Next page'} onKeyDown={(e) => e.stopPropagation()} onClick={() => handleTurn(1)} className="rounded-full p-0.5 text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer">
                  <ChevronRight className="h-2.5 w-2.5" />
                </button>
              </div>
            )}
            <div className="relative min-w-0 flex-1">
              <div className="flex items-center gap-2 group-hover:opacity-0 group-focus-within:opacity-0">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: getStageColor(asset.stage) }} />
                <span className="shrink-0">{t(`stage.${asset.stage}`)}</span>
                {pages.length === 1 && <time className="truncate font-mono">{asset.created_at?.slice(0, 10)}</time>}
              </div>
              <div className="absolute inset-0 flex items-center gap-2 opacity-0 transition-opacity duration-[var(--dur-micro)] group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none">
                {pages.length === 1 && charCount > 0 && (
                  <span className="shrink-0 font-mono tabular-nums">{lct('card.charCount', { count: charCount })}</span>
                )}
                <CardTags tags={topTags} extra={extraTagCount} />
              </div>
            </div>
          </div>
        </div>

        <div
          className={`weft-flip-face weft-flip-back flex h-full w-full flex-col justify-between gap-2 bg-[var(--bg-surface)] p-3 ${flipped ? '' : 'pointer-events-none'}`}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {flipped && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--signal)]">
                  {asset.stage || 'spark'} · {charCount} {zh ? '字' : 'chars'}
                </span>
                <button type="button" data-testid={`paper-note-unflip-btn-${asset.id}`} aria-label={zh ? '翻回正面' : 'Flip back'} onKeyDown={(e) => e.stopPropagation()} onClick={() => setFlipped(false)} className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 text-[10px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer">
                  <RotateCw className="h-2.5 w-2.5" />
                  <span>{zh ? '正面' : 'Front'}</span>
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto pr-0.5 text-[11px] leading-relaxed text-[var(--ink-2)]">
                <MarkdownCardPreview content={body} compact />
              </div>
              <div className="space-y-1.5 pt-1">
                {allTags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {allTags.slice(0, 6).map((tag) => (
                      <span key={tag} className="rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[9.5px] text-[var(--ink-2)]">#{tag}</span>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)]">
                  <span className="font-mono tabular-nums">{asset.created_at?.slice(0, 10) || ''}</span>
                  <button type="button" data-testid={`paper-note-copy-btn-${asset.id}`} onKeyDown={(e) => e.stopPropagation()} onClick={handleCopy} className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer">
                    {copied ? <Check className="h-2.5 w-2.5 text-[var(--ok)]" /> : <Copy className="h-2.5 w-2.5" />}
                    <span>{copied ? (zh ? '已复制' : 'Copied') : zh ? '复制全文' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
