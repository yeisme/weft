import { useState } from 'react'
import { ExternalLink, RotateCw } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { stripMarkdownToPlainText } from '../../components/markdown/markdownBlocks'
import { host } from '../../host'
import { useI18n, useI18nStore } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useUIStore } from '../../state/ui'
import { clampAccent } from '../music/musicTint'
import { CARD_BUTTON_CLASS, CARD_BUTTON_TOUCH_CLASS, CardBack, CardFooter, CardHeader } from './CardChrome'
import { extractDomain } from './cardHelpers'

interface BookmarkCardProps {
  asset: AssetDTO
  isHero: boolean
  topTags?: string[]
  extraTagCount?: number
  charCount: number
}

/**
 * Web bookmark card (#13): the site's initial on its own colour in the badge, a clean excerpt, a hover-revealed
 * link to the original page and a flip side with the full URL and notes.
 */
export function BookmarkCard({ asset, isHero, charCount, topTags = [], extraTagCount }: BookmarkCardProps) {
  const g = useGalleryT()
  const { lct } = useLibraryCraftT()
  const { t } = useI18n()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const [flipped, setFlipped] = useState(false)
  const [copied, setCopied] = useState(false)
  const domain = extractDomain(asset.source_url, asset.source_label)
  const siteColor = clampAccent(asset.blob?.palette?.[0]) ?? 'var(--ink-3)'
  const rawExcerpt = asset.summary || asset.excerpt || asset.note || ''
  const excerpt = stripMarkdownToPlainText(rawExcerpt) || g('card.noExcerpt')
  const url = asset.source_url
  const allTags = (asset.tags ?? []).map((tg) => (typeof tg === 'string' ? tg : tg.value)).filter(Boolean)

  const handleCopyUrl = (e: React.MouseEvent) => {
    e.stopPropagation()
    const target = url || excerpt
    void host.copyText(target).then(
      () => {
        setCopied(true)
        pushToast({ tone: 'success', title: zh ? '已复制链接' : 'Link copied' })
        setTimeout(() => setCopied(false), 1400)
      },
      () => pushToast({ tone: 'error', title: t('common.actionFailed') }),
    )
  }

  return (
    <div className="weft-doc-sheet weft-flip-scene h-full w-full">
      <div data-testid={`bookmark-flip-${asset.id}`} data-flipped={flipped ? 'true' : 'false'} className="weft-flip-card">
        <div inert={flipped} className={`weft-flip-face weft-flip-front weft-doc-front at-fold h-full w-full ${flipped ? 'pointer-events-none' : ''}`}>
          <CardHeader
            asset={asset}
            icon="web"
            label={domain}
            mono
            glyph={
              <span
                aria-hidden="true"
                className="-ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-[var(--ink)]"
                style={{ backgroundColor: `color-mix(in srgb, ${siteColor} 30%, var(--bg-surface))` }}
              >
                {domain.slice(0, 1).toUpperCase()}
              </span>
            }
          >
            <button
              type="button"
              data-testid={`bookmark-flip-btn-${asset.id}`}
              aria-label={zh ? '翻转书签卡片' : 'Flip bookmark card'}
              title={zh ? '翻转书签卡片' : 'Flip bookmark card'}
              onClick={(e) => { e.stopPropagation(); setFlipped(true) }}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className={CARD_BUTTON_CLASS}
            >
              <RotateCw className="h-3 w-3" />
            </button>
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={g('card.openOriginalAria', { domain })}
                title={g('card.openOriginal')}
                onClick={(e) => {
                  e.stopPropagation()
                  e.preventDefault()
                  void host.openExternal(url).catch(() => {
                    pushToast({ tone: 'error', title: t('common.actionFailed') })
                  })
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className={`${CARD_BUTTON_CLASS} ${CARD_BUTTON_TOUCH_CLASS}`}
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </CardHeader>

          <div className="weft-doc-title line-clamp-2 text-[var(--ink)]">{asset.title || asset.id}</div>
          <div className="weft-doc-body text-[var(--ink-2)]">
            <p className={isHero ? 'line-clamp-4' : 'line-clamp-3'}>{excerpt}</p>
          </div>
          <CardFooter asset={asset} tags={topTags} extra={extraTagCount}
            detail={charCount > 0 ? lct('card.charCount', { count: charCount }) : undefined} />
        </div>

        <CardBack
          flipped={flipped}
          onReturn={() => setFlipped(false)}
          returnTestId={`bookmark-unflip-btn-${asset.id}`}
          copyTestId={`bookmark-copy-url-${asset.id}`}
          copied={copied}
          copyLabel={zh ? '复制链接' : 'Copy URL'}
          onCopy={handleCopyUrl}
          meta={domain}
          tags={allTags.slice(0, 4)}
        >
          {url && <div className="mb-1.5 break-all rounded-[6px] bg-[var(--bg-well)] px-2 py-1 font-mono text-[10px] text-[var(--ink)]">{url}</div>}
          <p>{excerpt}</p>
        </CardBack>
      </div>
    </div>
  )
}
