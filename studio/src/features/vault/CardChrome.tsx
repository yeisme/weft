import type { CSSProperties, MouseEventHandler, ReactNode } from 'react'
import { Check, Copy, RotateCw, Star } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import { CardTags } from './AssetCardDocPreviews'
import { SourceBadge, type SourceBadgeIcon } from './cardHelpers'

/**
 * The parts every Library card is built from, whatever it holds: one header line, one footer line and, for
 * pictures, one mat. A new kind of card fills the space between them and draws no frame of its own.
 */

/** Quiet round control in a card header. Hidden until the card is hovered or focused; 44px and always there on phones. */
export const CARD_BUTTON_CLASS =
  '-my-1 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none'

export const CARD_BUTTON_TOUCH_CLASS = 'max-md:-my-3 max-md:-mr-2 max-md:h-11 max-md:w-11 max-md:opacity-100'

interface CardHeaderProps {
  asset: AssetDTO
  icon: SourceBadgeIcon
  label: string
  mono?: boolean
  /** Replaces the badge's icon: a site initial, a language dot. */
  glyph?: ReactNode
  /** After the rating: a duration, then flip, copy or open controls. */
  children?: ReactNode
}

export function CardHeader({ asset, icon, label, mono, glyph, children }: CardHeaderProps) {
  return (
    <div className="flex h-[22px] min-w-0 shrink-0 items-center justify-between gap-2">
      <SourceBadge icon={icon} label={label} mono={mono} glyph={glyph} />
      <div className="flex shrink-0 items-center gap-1.5">
        {asset.rating > 0 && (
          <span
            data-testid={`tile-rating-${asset.id}`}
            className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]"
          >
            <Star className="h-2.5 w-2.5 fill-current" />
            {asset.rating}
          </span>
        )}
        {children}
      </div>
    </div>
  )
}

interface CardBackProps {
  flipped: boolean
  onReturn: () => void
  returnTestId: string
  copyTestId: string
  copyLabel: string
  onCopy: MouseEventHandler<HTMLButtonElement>
  copied: boolean
  meta: string
  detail?: string
  tags: string[]
  date?: string
  children: ReactNode
}

/** Keep both actions above the scroll area, clear of the tile's selection box. */
export function CardBack({
  flipped, onReturn, returnTestId, copyTestId, copyLabel, onCopy, copied, meta, detail, tags, date, children,
}: CardBackProps) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const label = copied ? (zh ? '已复制' : 'Copied') : copyLabel
  return (
    <div
      inert={!flipped}
      className="weft-flip-face weft-flip-back weft-doc-back"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {flipped && (
        <>
          <div className="weft-reverse-actions" onKeyDown={(e) => e.stopPropagation()}>
            <span className="truncate" title={meta}>{meta}{detail && <span> · {detail}</span>}</span>
            <button type="button" data-testid={copyTestId} aria-label={label} title={label} onClick={onCopy}>
              {copied ? <Check size={14} className="text-[var(--ok)]" /> : <Copy size={14} />}
              <span>{label}</span>
            </button>
            <button type="button" data-testid={returnTestId} aria-label={zh ? '翻回正面' : 'Flip back'} onClick={onReturn}>
              <RotateCw size={14} />
              <span>{zh ? '正面' : 'Front'}</span>
            </button>
          </div>
          <div className="weft-reverse-body">
            {children}
            {(date || tags.length > 0) && (
              <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 border-t border-[var(--line)] pt-1.5 text-[10px] text-[var(--ink-3)]">
                {date && <time className="font-mono">{date}</time>}
                {tags.map((tag) => <span key={tag}>#{tag}</span>)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

interface CardFooterProps {
  asset: AssetDTO
  tags: string[]
  extra?: number
  /** Stays put at the start of the line: a pager. It takes the place of the date. */
  lead?: ReactNode
  /** A figure that joins the topics under the pointer: a character count, a line count, a format. */
  detail?: ReactNode
  /** A quiet control at the end of the line. */
  trail?: ReactNode
}

/** One metadata line: stage and date at rest, the figure and topics while the card is hovered or focused. */
export function CardFooter({ asset, tags, extra = 0, lead, detail, trail }: CardFooterProps) {
  const { t } = useI18n()
  const hasMore = Boolean(detail) || tags.length > 0
  return (
    <div className="weft-doc-meta text-[var(--ink-2)]" data-lead={lead ? '' : undefined}>
      {lead}
      <div className="weft-card-foot relative min-w-0 flex-1">
        <div className={`flex items-center gap-2 ${hasMore ? 'group-hover:opacity-0 group-focus-within:opacity-0' : ''}`}>
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: getStageColor(asset.stage) }} />
          <span className="shrink-0">{t(`stage.${asset.stage}`)}</span>
          {!lead && <time className="truncate">{asset.created_at?.slice(0, 10)}</time>}
        </div>
        {hasMore && (
          <div className="absolute inset-0 flex items-center gap-2 opacity-0 transition-opacity duration-[var(--dur-micro)] group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none">
            {detail && <span className="shrink-0 tabular-nums">{detail}</span>}
            <CardTags tags={tags} extra={extra} />
          </div>
        )}
      </div>
      {trail}
    </div>
  )
}

/** The one picture frame: an even paper margin and one window. Whatever is drawn over the picture lives in the window. */
export function MediaMat({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div className="at-mat min-h-0 flex-1">
      <div data-mat-window="" className="relative h-full w-full overflow-hidden bg-[var(--bg-well)]" style={style}>
        {children}
      </div>
    </div>
  )
}

/** What a picture card is when it is not a plain image: a clip's length, `SVG`. Steps aside for the hover caption. */
export function MediaKindChip({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute bottom-2 left-2 z-[5] inline-flex h-5 items-center gap-1 rounded-full bg-black/55 px-2 font-mono text-[10px] font-medium tabular-nums text-white transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] md:group-hover:opacity-0 md:group-focus-within:opacity-0 motion-reduce:transition-none"
    >
      {children}
    </span>
  )
}
