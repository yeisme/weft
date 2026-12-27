import type { TopicDTO } from '../../api/endpoints/topics'
import { Plate } from '../../components/page/Plate'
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
  return (
    <Plate testId={`topic-card-${topic.id}`} openTestId={`topic-open-${topic.id}`} moreTestId={`topic-more-${topic.id}`} name={topic.name} dot={topic.color} onOpen={onOpen} onMenu={onMenu}
      face={<TopicCover topic={topic} thumbnails={thumbnails} shape={shape} />} facts={<TopicFacts topic={topic} open={open} news={news} />} />
  )
}
