import { Star } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { SourceBadge, useSourceBadge } from './cardHelpers'
import { DOG_EAR_GRADIENT, EDITORIAL_SERIF, PAPER_NOTE_BG } from './cardTokens'

interface PaperNoteCardProps {
  asset: AssetDTO
  isHero: boolean
  topTags: string[]
  extraTagCount: number
  charCount: number
}

/**
 * Paper note card (#11): warm paper tint, serif title (the `--font-serif` token when Phase 0
 * defines it, otherwise the design-system editorial stack), up to 6 lines of body, a dog-ear in the
 * top-right corner. Tags and the character count only appear on hover/focus. No inner well.
 */
export function PaperNoteCard({ asset, isHero, topTags, extraTagCount, charCount }: PaperNoteCardProps) {
  const { lct } = useLibraryCraftT()
  const badge = useSourceBadge(asset, 'document', false)
  const body = asset.note || asset.excerpt || asset.summary || lct('card.emptySnippet')

  return (
    <div
      className="relative flex h-full w-full flex-col gap-1.5 p-3"
      style={{ backgroundColor: PAPER_NOTE_BG }}
    >
      {/* Dog-ear fold */}
      <span
        aria-hidden="true"
        className="absolute right-0 top-0 h-3.5 w-3.5 rounded-br-[inherit]"
        style={{ backgroundImage: DOG_EAR_GRADIENT }}
      />

      <div className="flex min-w-0 items-center justify-between gap-2 pr-6">
        <SourceBadge icon={badge.icon} label={badge.label} mono={badge.mono} />
        {asset.rating > 0 && (
          <span
            data-testid={`tile-rating-${asset.id}`}
            className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]"
          >
            <Star className="h-2.5 w-2.5 fill-current" />
            {asset.rating}
          </span>
        )}
      </div>

      <div
        className="line-clamp-1 break-words text-[15px] font-semibold leading-snug text-[var(--ink)]"
        style={{ fontFamily: `var(--font-serif, ${EDITORIAL_SERIF})` }}
      >
        {asset.title || asset.id}
      </div>

      <p
        className={`weft-fade-bottom line-clamp-6 min-h-0 flex-1 break-words leading-relaxed text-[var(--ink-2)] max-md:line-clamp-4 ${
          isHero ? 'text-[12.5px]' : 'text-xs'
        }`}
      >
        {body}
      </p>

      <div className="mt-auto flex items-center justify-between gap-2 pr-8 text-[10px] text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none">
        <span className="shrink-0 font-mono tabular-nums">
          {charCount > 0 ? lct('card.charCount', { count: charCount }) : ''}
        </span>
        <div className="flex min-w-0 items-center gap-1 overflow-hidden">
          {topTags.map((tag) => (
            <span key={tag} className="truncate rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[var(--ink-2)]">
              #{tag}
            </span>
          ))}
          {extraTagCount > 0 && <span className="shrink-0">+{extraTagCount}</span>}
        </div>
      </div>
    </div>
  )
}
