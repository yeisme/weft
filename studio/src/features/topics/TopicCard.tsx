import type { MouseEvent } from 'react'
import { Ellipsis } from 'lucide-react'
import type { TopicDTO } from '../../api/endpoints/topics'
import { useI18n } from '../../i18n'
import { computeTopicProgress, topicStatusLabelKey, type TopicNews } from './topicHelpers'
import { TopicCover, type CoverShape } from './TopicCover'
import { useTopicWatchT } from './topicWatchCopy'

export interface TopicCardProps {
  topic: TopicDTO
  open: number
  thumbnails?: readonly string[]
  /** What the scheduled research has to say, if anything. */
  news?: TopicNews
  onOpen: () => void
  onMenu: (at: { x: number; y: number }) => void
}

/** What there is to know about a topic at a glance, in one line. */
export function TopicFacts({ topic, open, news }: Pick<TopicCardProps, 'topic' | 'open' | 'news'>) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const watchT = useTopicWatchT()
  const { doneModules, totalModules } = computeTopicProgress(topic)
  return (
    <>
      {topic.status !== 'active' && <span>{t(topicStatusLabelKey(topic.status))}</span>}
      {totalModules > 0 && <span>{zh ? `${doneModules}/${totalModules} 个模块` : `${doneModules}/${totalModules} modules`}</span>}
      {open > 0 && <span>{zh ? `${open} 个待办` : `${open} open`}</span>}
      {news && <span data-testid={`topic-news-${topic.id}`} data-status={news} style={{ color: news === 'failed' ? 'var(--danger)' : news === 'needsAttention' ? 'var(--signal)' : undefined }}>{watchT(`topicWatch.${news}`)}</span>}
    </>
  )
}

/** A topic on the wall: its pictures, its name and one line. Everything else is inside, or in its menu. */
export function TopicCard({ topic, open, thumbnails, news, shape, onOpen, onMenu }: TopicCardProps & { shape?: CoverShape }) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <article className="weft-plate" data-testid={`topic-card-${topic.id}`} onContextMenu={(e: MouseEvent) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }) }}>
      <TopicCover topic={topic} thumbnails={thumbnails} shape={shape} />
      <button type="button" className="weft-plate-name" data-stop="" data-testid={`topic-open-${topic.id}`} onClick={onOpen}>
        {topic.color && <i className="weft-dot" style={{ background: topic.color }} />}<span>{topic.name}</span>
      </button>
      <p className="weft-plate-facts"><TopicFacts topic={topic} open={open} news={news} /></p>
      <button type="button" className="weft-icon-btn weft-plate-more" data-testid={`topic-more-${topic.id}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${topic.name}`}
        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu({ x: box.right - 208, y: box.bottom + 5 }) }}><Ellipsis size={17} /></button>
    </article>
  )
}
