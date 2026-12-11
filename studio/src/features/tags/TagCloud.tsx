import { useMemo } from 'react'
import { ChevronDown, Tag as TagIcon } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'

const MAX_CLOUD_ITEMS = 48
const PHONE_VISIBLE_ITEMS = 24
/** Usage-count quintile → font size (px), highest quintile first. */
const QUINTILE_SIZES = [20, 16, 14, 13, 12] as const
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
    () => [...items].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)).slice(0, MAX_CLOUD_ITEMS),
    [items],
  )

  const thresholds = useMemo(() => {
    const counts = displayed.map((item) => item.count).sort((a, b) => b - a)
    const n = counts.length
    if (n === 0) return [] as number[]
    return QUINTILE_STOPS.map((q) => counts[Math.min(n - 1, Math.floor(n * q))])
  }, [displayed])

  const sizeFor = (count: number): number => {
    for (let i = 0; i < thresholds.length; i += 1) {
      if (count >= thresholds[i]) return QUINTILE_SIZES[i]
    }
    return QUINTILE_SIZES[QUINTILE_SIZES.length - 1]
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
        className="inline-flex h-6 items-center gap-1 rounded-full px-1.5 text-[11px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <TagIcon className="h-3 w-3" />
        <span>{spt(open ? 'tagCloudHide' : 'tagCloudShow')}</span>
        <ChevronDown
          className={`h-3 w-3 transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
        />
      </button>

      {open && (
        <nav aria-label={spt('tagCloudAria')} className="mt-1.5">
          <ul className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5 leading-relaxed">
            {displayed.map((tag, index) => (
              <li
                key={tag.key}
                className={index >= PHONE_VISIBLE_ITEMS ? 'hidden sm:inline-block' : 'inline-block'}
              >
                <button
                  type="button"
                  data-testid={`tag-cloud-item-${tag.key}`}
                  aria-label={spt('tagCloudItemAria', { tag: tag.key, count: tag.count })}
                  onClick={() => onSelectTag(tag.key)}
                  onFocus={() => onFocusTag?.(tag.key)}
                  style={{ color: tag.color || 'var(--ink-2)', fontSize: `${sizeFor(tag.count)}px` }}
                  className="inline-flex items-baseline gap-0 rounded-[4px] px-0.5 leading-relaxed transition-colors hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] cursor-pointer"
                >
                  <span className="font-medium">{`#${tag.key} \u00b7`}</span>
                  <span className="ml-0.5 font-mono tabular-nums opacity-60" style={{ fontSize: '0.62em' }}>
                    {tag.count}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  )
}
