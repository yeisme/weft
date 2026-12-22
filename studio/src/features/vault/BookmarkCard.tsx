import { useState } from 'react'
import { Check, Copy, ExternalLink, RotateCw } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { stripMarkdownToPlainText } from '../../components/markdown/markdownBlocks'
import { host } from '../../host'
import { useI18n, useI18nStore } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useUIStore } from '../../state/ui'
import { clampAccent } from '../music/musicTint'
import { CardTags } from './AssetCardDocPreviews'
import { extractDomain } from './cardHelpers'

interface BookmarkCardProps {
  asset: AssetDTO
  isHero: boolean
  topTags?: string[]
  extraTagCount?: number
  charCount: number
}

/**
 * Magazine-style web bookmark card (#13): a 3px domain-colour band on top, rounded initial badge,
 * clean formatted excerpt, hover-revealed external-page link and tactile flip for full URL & notes.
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
  const bandColor = clampAccent(asset.blob?.palette?.[0]) ?? 'var(--signal)'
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
        <div className={`weft-flip-face weft-flip-front relative weft-doc-front h-full w-full ${flipped ? 'pointer-events-none' : ''}`}>
          {/* Domain colour band */}
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: bandColor }} />

          <div className="flex h-5 min-w-0 shrink-0 items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span aria-hidden="true" className="hidden h-5 w-5 shrink-0 items-center md:flex justify-center rounded-[6px] bg-[var(--bg-well)] text-[10px] font-semibold text-[var(--ink-2)]">
                {domain.slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate font-mono text-[10px] text-[var(--ink-2)]" title={domain}>{domain}</span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid={`bookmark-flip-btn-${asset.id}`}
                aria-label={zh ? '翻转书签卡片' : 'Flip bookmark card'}
                title={zh ? '翻转书签卡片' : 'Flip bookmark card'}
                onClick={(e) => { e.stopPropagation(); setFlipped(true) }}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--ink-2)] opacity-0 shadow-[var(--shadow-card)] transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:text-[var(--ink)] active:scale-95 focus-visible:opacity-100 group-hover:opacity-100 motion-reduce:transition-none"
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
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--ink-2)] opacity-100 shadow-[var(--shadow-card)] transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:text-[var(--ink)] hover:shadow-[var(--shadow-card-hover)] active:scale-95 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100 motion-reduce:transition-none"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="weft-doc-title line-clamp-2 text-[var(--ink)]">{asset.title || asset.id}</div>
          <div className="weft-doc-body text-[var(--ink-2)]">
            <p className={isHero ? 'line-clamp-4' : 'line-clamp-3'}>{excerpt}</p>
          </div>
          <div className="weft-doc-meta text-[var(--ink-2)]">
            <span className="shrink-0">{lct('card.webLink')}</span>
            {topTags.length > 0 ? (
              <CardTags tags={topTags} extra={extraTagCount} />
            ) : charCount > 0 && (
              <span className="font-mono tabular-nums">{lct('card.charCount', { count: charCount })}</span>
            )}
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
                <span className="truncate font-mono text-[10px] text-[var(--signal)]">{domain}</span>
                <button
                  type="button"
                  data-testid={`bookmark-unflip-btn-${asset.id}`}
                  aria-label={zh ? '翻回正面' : 'Flip back'}
                  onKeyDown={(e) => e.stopPropagation()}
                  onClick={() => setFlipped(false)}
                  className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 text-[10px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)]"
                >
                  <RotateCw className="h-2.5 w-2.5" />
                  <span>{zh ? '正面' : 'Front'}</span>
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto text-[11px] leading-relaxed text-[var(--ink-2)]">
                {url && <div className="break-all rounded-[6px] bg-[var(--bg-well)] px-2 py-1 font-mono text-[10px] text-[var(--ink)]">{url}</div>}
                <p>{excerpt}</p>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--ink-3)]">
                <div className="flex min-w-0 flex-wrap gap-1">
                  {allTags.slice(0, 4).map((tg) => (
                    <span key={tg} className="rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[9.5px] text-[var(--ink-2)]">#{tg}</span>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid={`bookmark-copy-url-${asset.id}`}
                  onKeyDown={(e) => e.stopPropagation()}
                  onClick={handleCopyUrl}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)]"
                >
                  {copied ? <Check className="h-2.5 w-2.5 text-[var(--ok)]" /> : <Copy className="h-2.5 w-2.5" />}
                  <span>{copied ? (zh ? '已复制' : 'Copied') : zh ? '复制链接' : 'Copy URL'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
