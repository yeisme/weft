import { useState } from 'react'
import type { TopicDTO } from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { TopicsIcon } from '../../components/icons/places'

export type CoverShape = 'square' | 'wide' | 'auto'
const MOST = 4

function pictures(topic: TopicDTO, thumbnails: readonly string[] | undefined): string[] {
  const own = topic.cover_url || (topic.cover_asset_id ? resolveAssetMediaUrl(topic.cover_asset_id, 'preview1024') : '')
  const inside = thumbnails?.length ? thumbnails : (topic.modules ?? []).flatMap((module) => (module.asset_ids ?? []).map((id) => resolveAssetMediaUrl(id, 'thumb256')))
  return [...new Set([own, ...inside].filter(Boolean))]
}

/** Up to four pictures from a topic. One fills the cover, and nothing is made up where there are fewer. */
export function TopicCover({ topic, thumbnails, shape = 'auto' }: { topic: TopicDTO; thumbnails?: readonly string[]; shape?: CoverShape }) {
  const [lost, setLost] = useState<readonly string[]>([])
  const shown = pictures(topic, thumbnails).filter((url) => !lost.includes(url)).slice(0, MOST)
  return (
    <span className="weft-plate-face" data-shape={shape} data-count={shown.length} data-testid={`topic-cover-${topic.id}`} style={topic.color ? ({ '--dot': topic.color } as React.CSSProperties) : undefined}>
      {shown.length ? shown.map((src) => <img key={src} src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setLost((was) => [...was, src])} />) : <TopicsIcon size={34} />}
    </span>
  )
}
