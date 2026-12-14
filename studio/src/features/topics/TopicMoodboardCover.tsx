import { useState } from 'react'
import type { TopicDTO } from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { PAPER_SWATCHES } from '../../design/swatches'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useTopicWatchT, type TopicWatchCopyKey, type TopicWatchT } from './topicWatchCopy'

export type TopicWatchStatus = 'running' | 'paused' | 'failed' | 'needsAttention'

const WATCH_STATUS_KEY: Record<TopicWatchStatus, TopicWatchCopyKey> = {
  running: 'topicWatch.running',
  paused: 'topicWatch.paused',
  failed: 'topicWatch.failed',
  needsAttention: 'topicWatch.needsAttention',
}

const WATCH_STATUS_DOT: Record<TopicWatchStatus, string> = {
  running: 'bg-[var(--ok)] animate-pulse motion-reduce:animate-none',
  paused: 'bg-[var(--ink-3)]',
  failed: 'bg-[var(--danger)]',
  needsAttention: 'bg-[var(--signal)]',
}

function watchStatusLabel(t: TopicWatchT, status: TopicWatchStatus): string {
  return t(WATCH_STATUS_KEY[status])
}
export type MoodboardAspect = 'square' | 'wide' | 'auto'

export interface TopicMoodboardCoverProps {
  topic: TopicDTO
  /** Pre-resolved thumbnail URLs (module asset thumbs), first four unique are used. */
  thumbnails?: string[]
  watchStatus?: TopicWatchStatus | null
  aspectMode?: MoodboardAspect
}

const SLOT_COUNT = 4

function collectThumbnails(topic: TopicDTO, thumbnails?: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (url: string | undefined | null) => {
    if (!url || out.length >= SLOT_COUNT) return
    if (seen.has(url)) return
    seen.add(url)
    out.push(url)
  }
  if (thumbnails && thumbnails.length > 0) {
    for (const url of thumbnails) push(url)
  } else {
    for (const mod of topic.modules ?? []) {
      for (const assetId of mod.asset_ids ?? []) {
        push(resolveAssetMediaUrl(assetId, 'thumb256'))
      }
    }
  }
  return out
}

/**
 * #35 Seamless 2×2 moodboard collage at the top of a topic card.
 * Thumbnails fill first, then the topic cover, then paper-colored swatches (≤12%).
 * A `--ok` breathing dot / `--danger` solid dot reports research-watch state.
 */
export function TopicMoodboardCover({
  topic,
  thumbnails,
  watchStatus,
  aspectMode = 'auto',
}: TopicMoodboardCoverProps) {
  const spt = useM18SpacesT()
  const watchT = useTopicWatchT()
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set())
  const tileAspect =
    aspectMode === 'square' ? 'aspect-square' : aspectMode === 'wide' ? 'aspect-video' : 'aspect-[4/3]'

  const images: string[] = []
  const coverSrc =
    topic.cover_url ||
    (topic.cover_asset_id ? resolveAssetMediaUrl(topic.cover_asset_id, 'preview1024') : '')
  const coverBox: string[] = coverSrc ? [coverSrc] : []
  const collected = collectThumbnails(topic, thumbnails)
  // When a cover exists it takes slot 1, thumbnails follow it.
  const ordered = [...coverBox, ...collected]
  for (const url of ordered) {
    if (images.length >= SLOT_COUNT) break
    if (failedUrls.has(url)) continue
    if (!images.includes(url)) images.push(url)
  }
  const swatchCount = SLOT_COUNT - images.length

  const markFailed = (src: string) => {
    setFailedUrls((prev) => {
      if (prev.has(src)) return prev
      const next = new Set(prev)
      next.add(src)
      return next
    })
  }

  return (
    <div className="relative overflow-hidden rounded-t-[16px]">
      <div
        role="img"
        aria-label={spt('moodboardAria', { name: topic.name })}
        data-testid={`topic-moodboard-${topic.id}`}
        className="grid grid-cols-2 gap-[2px] bg-[var(--bg-surface)]"
      >
        {images.map((src, index) => (
          <div key={src} className={`${tileAspect} overflow-hidden bg-[var(--bg-rail)]`}>
            <img
              src={src}
              alt={spt('moodboardTileAria', { index: index + 1 })}
              loading="lazy"
              decoding="async"
              onError={() => markFailed(src)}
              className="h-full w-full object-cover"
            />
          </div>
        ))}
        {Array.from({ length: swatchCount }, (_, i) => {
          const swatch = PAPER_SWATCHES[(images.length + i) % PAPER_SWATCHES.length]
          return (
            <div
              key={`swatch-${swatch.id}`}
              aria-hidden
              className={tileAspect}
              style={{
                backgroundColor: `color-mix(in srgb, ${swatch.hex} 12%, var(--bg-surface))`,
              }}
            />
          )
        })}
      </div>

      {watchStatus && (
        <span
          data-testid={`topic-research-dot-${topic.id}`}
          data-status={watchStatus}
          role="status"
          aria-label={watchStatusLabel(watchT, watchStatus)}
          title={watchStatusLabel(watchT, watchStatus)}
          className="absolute bottom-2 left-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/95 px-2 py-1 text-[10px] font-medium text-[var(--ink-2)] shadow-2xs backdrop-blur-xs"
        >
          <span
            aria-hidden
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${WATCH_STATUS_DOT[watchStatus]}`}
          />
          <span className="truncate">{watchStatusLabel(watchT, watchStatus)}</span>
        </span>
      )}
    </div>
  )
}
