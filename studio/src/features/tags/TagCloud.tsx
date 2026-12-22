import { useMemo } from 'react'
import { ChevronDown, Hash, Star, Tag as TagIcon } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'

const MAX_CLOUD_ITEMS = 48
const PHONE_VISIBLE_ITEMS = 24

const QUINTILE_STYLES = [
  { size: 19, weight: 'font-semibold', tracking: 'tracking-tight', pad: 'px-3 py-1' },
  { size: 16, weight: 'font-semibold', tracking: 'tracking-tight', pad: 'px-2.5 py-0.5' },
  { size: 14, weight: 'font-medium', tracking: 'tracking-normal', pad: 'px-2.5 py-0.5' },
  { size: 13, weight: 'font-medium', tracking: 'tracking-normal', pad: 'px-2 py-0.5' },
  { size: 12, weight: 'font-normal', tracking: 'tracking-normal', pad: 'px-2 py-0.5' },
] as const
const QUINTILE_STOPS = [0.2, 0.4, 0.6, 0.8] as const

const HARMONIC_TONES = [
  'bg-[var(--signal-bg)] text-[var(--signal)] border-[var(--signal-border,rgba(217,93,57,0.28))]',
  'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-border,rgba(31,122,76,0.28))]',
  'bg-[var(--star-bg)] text-[var(--star)] border-[var(--star-border,rgba(180,120,24,0.28))]',
  'bg-[var(--bg-surface)] text-[var(--ink)] border-[var(--line-strong)]',
  'bg-[var(--bg-well)] text-[var(--ink-2)] border-[var(--line)]',
] as const

function hashToneIndex(key: string): number {
  let h = 0
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return h % HARMONIC_TONES.length
}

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
    <div data-testid="tags-cloud" className="mb-4">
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
        <nav
          aria-label={spt('tagCloudAria')}
            className="at-tag-cloud at-sheet mt-2 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]/80 p-3.5 shadow-xs"
        >
          <ul
            data-testid="tags-cloud-list"
            className="flex flex-wrap items-center justify-center gap-2"
          >
            {displayed.map((tag, index) => {
              const style = styleFor(tag.count)
              const toneClass = HARMONIC_TONES[hashToneIndex(tag.key)]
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
                      ...(tag.color
                        ? {
                            borderColor: `color-mix(in oklab, var(--line-strong) 72%, ${tag.color})`,
                            backgroundColor: `color-mix(in oklab, var(--bg-surface) 88%, ${tag.color})`,
                          }
                        : undefined),
                    }}
                    className={`weft-pill-anim-tag group/cloud inline-flex items-center gap-1.5 rounded-full border ${style.pad} ${toneClass} hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] cursor-pointer ${style.weight} ${style.tracking}`}
                  >
                    {tag.color ? (
                      <span
                        aria-hidden="true"
                        className="h-[0.55em] w-[0.55em] shrink-0 rounded-full"
                        style={{ backgroundColor: tag.color }}
                      />
                    ) : (
                      <Hash aria-hidden className="h-[0.7em] w-[0.7em] shrink-0 opacity-60" />
                    )}
                    {tag.pinned && (
                      <Star
                        aria-hidden
                        className="h-[0.65em] w-[0.65em] shrink-0 fill-current text-[var(--star)]"
                      />
                    )}
                    <span className="inline-flex items-baseline">
                      <span>{tag.color ? `#${tag.key.replace(/^#+/, '')}` : tag.key.replace(/^#+/, '')}</span>
                      <span
                        aria-hidden
                        className="ml-1.5 rounded-full bg-[var(--bg-canvas)]/70 px-1.5 py-0.2 font-mono text-[10.5px] font-normal tabular-nums text-[var(--ink-2)]"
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
