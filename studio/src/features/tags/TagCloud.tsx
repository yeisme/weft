import { useMemo } from 'react'
import { ChevronDown, Star, Tag as TagIcon } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'

const MAX_CLOUD_ITEMS = 48
const PHONE_VISIBLE_ITEMS = 24

/**
 * Usage-count quintile → (font size px, font weight class, tracking class).
 * Highest quintile first. Weight steps alongside size so the top tags read as
 * anchors even at small viewport widths where the 20px step is clamped.
 */
const QUINTILE_STYLES = [
  { size: 20, weight: 'font-semibold', tracking: 'tracking-tight' },
  { size: 16, weight: 'font-semibold', tracking: 'tracking-tight' },
  { size: 14, weight: 'font-medium', tracking: 'tracking-normal' },
  { size: 13, weight: 'font-medium', tracking: 'tracking-normal' },
  { size: 12, weight: 'font-normal', tracking: 'tracking-normal' },
] as const
const QUINTILE_STOPS = [0.2, 0.4, 0.6, 0.8] as const

export interface TagCloudProps {
  items: TagWithPreviewDTO[]
  open: boolean
  onToggle: () => void
  onSelectTag: (key: string) => void
  onFocusTag?: (key: string) => void
}

export function TagCloud({ items, open, onToggle, onSelectTag, onFocusTag }: TagCloudProps) {
  const spt = useM18SpacesT()

  const displayed = useMemo(
    () =>
      [...items]
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
        .slice(0, MAX_CLOUD_ITEMS),
    [items],
  )

  const thresholds = useMemo(() => {
    const counts = displayed.map((item) => item.count).sort((a, b) => b - a)
    const n = counts.length
    if (n === 0) return [] as number[]
    return QUINTILE_STOPS.map((q) => counts[Math.min(n - 1, Math.floor(n * q))])
  }, [displayed])

  const styleFor = (count: number) => {
    for (let i = 0; i < thresholds.length; i += 1) {
      if (count >= thresholds[i]) return QUINTILE_STYLES[i]
    }
    return QUINTILE_STYLES[QUINTILE_STYLES.length - 1]
  }

  if (displayed.length === 0) return null

  return (
    <div data-testid="tags-cloud" className="mb-3">
      <button
        type="button"
        data-testid="tags-cloud-toggle"
        aria-expanded={open}
        title={spt('tagCloudToggle')}
        onClick={onToggle}
        className="inline-flex h-6 items-center gap-1 rounded-full px-1.5 text-[11px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] motion-reduce:transition-none cursor-pointer"
      >
        <TagIcon className="h-3 w-3" />
        <span>{spt(open ? 'tagCloudHide' : 'tagCloudShow')}</span>
        <ChevronDown
          className={`h-3 w-3 transition-transform duration-[var(--dur-micro)] motion-reduce:transition-none ${
            open ? '' : '-rotate-90'
          }`}
        />
      </button>

      {open && (
        <nav aria-label={spt('tagCloudAria')} className="mt-2">
          <ul
            data-testid="tags-cloud-list"
            className="flex flex-wrap items-center gap-x-2 gap-y-1.5"
          >
            {displayed.map((tag, index) => {
              const style = styleFor(tag.count)
              return (
                <li
                  key={tag.key}
                  className={index >= PHONE_VISIBLE_ITEMS ? 'hidden sm:inline-block' : 'inline-block'}
                >
                  <button
                    type="button"
                    data-testid={`tag-cloud-item-${tag.key}`}
                    data-pinned={tag.pinned ? 'true' : undefined}
                    aria-label={spt('tagCloudItemAria', { tag: tag.key, count: tag.count })}
                    onClick={() => onSelectTag(tag.key)}
                    onFocus={() => onFocusTag?.(tag.key)}
                    style={{
                      fontSize: `${style.size}px`,
                      lineHeight: 1.2,
                    }}
                    className={`group/cloud inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 -my-0.5 transition-[color,background-color] duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] motion-reduce:transition-none cursor-pointer ${style.weight} ${style.tracking}`}
                  >
                    {tag.color && (
                      <span
                        aria-hidden="true"
                        className="h-[0.55em] w-[0.55em] shrink-0 rounded-full border border-[var(--line-strong)]"
                        style={{ backgroundColor: tag.color }}
                      />
                    )}
                    {tag.pinned && (
                      <Star
                        aria-hidden
                        className="h-[0.62em] w-[0.62em] shrink-0 fill-current text-[var(--star)] opacity-90"
                      />
                    )}
                    <span className="inline-flex items-baseline">
                      <span>{`#${tag.key}`}</span>
                      <span
                        aria-hidden
                        className="ml-1 font-mono text-[11px] font-normal tabular-nums text-[var(--ink-3)] transition-colors group-hover/cloud:text-[var(--ink-2)]"
                      >
                        {tag.count}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
      )}
    </div>
  )
}
