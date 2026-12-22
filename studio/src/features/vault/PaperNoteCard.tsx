import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, RotateCw } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { MarkdownCardPreview, paginateMarkdownCard } from '../../components/markdown/MarkdownCardPreview'
import { host } from '../../host'
import { useI18n, useI18nStore } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useUIStore } from '../../state/ui'
import { CARD_BUTTON_CLASS, CARD_BUTTON_TOUCH_CLASS, CardBack, CardFooter, CardHeader } from './CardChrome'
import { useSourceBadge } from './cardHelpers'
import { dropRepeatedTitle } from './cardText'
import { EDITORIAL_SERIF } from './cardTokens'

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

  const pages = useMemo(
    () => paginateMarkdownCard(dropRepeatedTitle(body, asset.title || ''), isHero ? 260 : 195),
    [asset.title, body, isHero],
  )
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
    <div className="weft-doc-sheet weft-flip-scene h-full w-full">
      <div data-testid={`paper-note-flip-${asset.id}`} data-flipped={flipped ? 'true' : 'false'} className="weft-flip-card">
        <div inert={flipped} className={`weft-flip-face weft-flip-front weft-doc-front at-fold h-full w-full ${flipped ? 'pointer-events-none' : ''}`}>
          <CardHeader asset={asset} icon={badge.icon} label={badge.label} mono={badge.mono}>
            <button
              type="button"
              data-testid={`paper-note-flip-btn-${asset.id}`}
              aria-label={zh ? '翻转卡片背面' : 'Flip card'}
              title={zh ? '翻转卡片背面' : 'Flip card'}
              onClick={(e) => { e.stopPropagation(); setFlipped(true) }}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className={`${CARD_BUTTON_CLASS} ${CARD_BUTTON_TOUCH_CLASS}`}
            >
              <RotateCw className="h-3 w-3" />
            </button>
          </CardHeader>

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

          <CardFooter
            asset={asset}
            tags={topTags}
            extra={extraTagCount}
            detail={pages.length === 1 && charCount > 0 ? lct('card.charCount', { count: charCount }) : undefined}
            lead={pages.length > 1 && (
              <div
                className="-ml-1 inline-flex shrink-0 items-center gap-0.5"
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <button type="button" data-testid={`paper-note-prev-${asset.id}`} aria-label={zh ? '上一页' : 'Previous page'} onKeyDown={(e) => e.stopPropagation()} onClick={() => handleTurn(-1)} className="rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer">
                  <ChevronLeft className="h-3 w-3" />
                </button>
                <span data-testid={`paper-note-pager-${asset.id}`} className="tabular-nums">
                  {safeIdx + 1}/{pages.length}
                </span>
                <button type="button" data-testid={`paper-note-next-${asset.id}`} aria-label={zh ? '下一页' : 'Next page'} onKeyDown={(e) => e.stopPropagation()} onClick={() => handleTurn(1)} className="rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer">
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            )}
          />
        </div>

        <CardBack
          flipped={flipped}
          onReturn={() => setFlipped(false)}
          returnTestId={`paper-note-unflip-btn-${asset.id}`}
          copyTestId={`paper-note-copy-btn-${asset.id}`}
          copied={copied}
          copyLabel={zh ? '复制全文' : 'Copy'}
          onCopy={handleCopy}
          meta={t(`stage.${asset.stage || 'spark'}`)}
          detail={lct('card.charCount', { count: charCount })}
          tags={allTags.slice(0, 6)}
          date={asset.created_at?.slice(0, 10)}
        >
          <MarkdownCardPreview content={body} compact />
        </CardBack>
      </div>
    </div>
  )
}
