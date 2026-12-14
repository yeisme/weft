import { ExternalLink } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { clampAccent } from '../music/musicTint'
import { extractDomain } from './cardHelpers'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface BookmarkCardProps {
  asset: AssetDTO
  isHero: boolean
  charCount: number
}

/**
 * Magazine-style web bookmark card (#13): a 3px domain-colour band on top, a rounded initial badge,
 * a two-line title, a three-line excerpt and a hover-revealed "open original page" link that never
 * changes the library selection.
 */
export function BookmarkCard({ asset, isHero, charCount }: BookmarkCardProps) {
  const g = useGalleryT()
  const { lct } = useLibraryCraftT()
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const domain = extractDomain(asset.source_url, asset.source_label)
  const bandColor = clampAccent(asset.blob?.palette?.[0]) ?? 'var(--signal)'
  const excerpt = asset.summary || asset.excerpt || asset.note || g('card.noExcerpt')
  const url = asset.source_url

  return (
    <div className="relative flex h-full w-full flex-col gap-1.5 px-3 pb-3 pt-4">
      {/* Domain colour band */}
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: bandColor }} />

      <div className="flex min-w-0 items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bg-well)] text-[10px] font-semibold text-[var(--ink-2)]"
          >
            {domain.slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate font-mono text-[10px] text-[var(--ink-2)]">{domain}</span>
        </div>

        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={g('card.openOriginalAria', { domain })}
            title={g('card.openOriginal')}
            onClick={(e) => {
              // Open through the host bridge (new tab / system browser) without selecting the tile.
              e.stopPropagation()
              e.preventDefault()
              void host.openExternal(url).catch(() => {
                pushToast({ tone: 'error', title: t('common.actionFailed') })
              })
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--ink-2)] opacity-100 shadow-[var(--shadow-card)] transition-all duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:text-[var(--ink)] hover:shadow-[var(--shadow-card-hover)] active:scale-95 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100 motion-reduce:transition-none"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      <div
        className={`line-clamp-2 break-words font-semibold leading-snug text-[var(--ink)] ${
          isHero ? 'text-[14px]' : 'text-[13px] max-md:text-[14px]'
        }`}
      >
        {asset.title || asset.id}
      </div>

      <p className={`weft-fade-bottom min-h-0 break-words text-xs leading-relaxed text-[var(--ink-2)] ${isHero ? 'line-clamp-4' : 'line-clamp-3'}`}>
        {excerpt}
      </p>

      <div className="mt-auto flex items-center gap-2 text-[10px] text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none">
        <span className="truncate">{lct('card.webLink')}</span>
        {charCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{lct('card.charCount', { count: charCount })}</span>
          </>
        )}
      </div>
    </div>
  )
}
