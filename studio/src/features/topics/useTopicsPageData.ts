import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listProjects } from '../../api/endpoints/projects'
import { listResearchWatches, researchQueryKeys } from '../../api/endpoints/research'
import { listTasks, tasksQueryKeys, type TaskDTO } from '../../api/endpoints/tasks'
import { listTopics, topicsQueryKeys, type TopicDTO } from '../../api/endpoints/topics'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { queryKeys } from '../../state/queryClient'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'
import type { TopicWatchStatus } from './TopicMoodboardCover'

const THUMB_SLOTS = 4

export interface TopicsPageData {
  topics: TopicDTO[]
  allTasks: TaskDTO[]
  projects: CreatorProjectDTO[]
  assets: AssetDTO[]
  assetsById: Map<string, AssetDTO>
  projectsById: Map<string, CreatorProjectDTO>
  taskStatsByTopic: Map<string, { open: number; total: number }>
  activeTopic: TopicDTO | null
  topicTasks: TaskDTO[]
  watchStatusByTopic: Map<string, TopicWatchStatus>
  thumbnailsByTopic: Map<string, string[]>
  isLoadingTopics: boolean
  isError: boolean
  isPartialError: boolean
  error?: unknown
  refetch: () => void
}

/**
 * #35 Single data source for TopicsPage: topic/task/project/asset queries, derived maps and the
 * extra `listResearchWatches` call that powers the moodboard research-watch status dot.
 */
export function useTopicsPageData(searchParams: URLSearchParams) {
  const topicsQuery = useQuery({
    queryKey: topicsQueryKeys.all,
    queryFn: ({ signal }) => listTopics(signal),
  })
  const tasksQuery = useQuery({
    queryKey: tasksQueryKeys.all,
    queryFn: ({ signal }) => listTasks(undefined, signal),
    staleTime: 15_000,
    retry: false,
  })
  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
    staleTime: 20_000,
    retry: false,
  })
  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ limit: 48 }),
    queryFn: ({ signal }) => listAssets({ limit: 48 }, signal),
    staleTime: 30_000,
    retry: false,
  })
  const watchesQuery = useQuery({
    queryKey: researchQueryKeys.watches({ target_kind: 'topic' }),
    queryFn: ({ signal }) => listResearchWatches({ target_kind: 'topic' }, signal),
    staleTime: 30_000,
    retry: false,
  })

  const topics = useMemo(() => topicsQuery.data?.items ?? [], [topicsQuery.data?.items])
  const allTasks = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data?.items])
  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data?.items])
  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])

  const urlTopicId = searchParams.get('topic')
  const urlModuleId = searchParams.get('module')

  const activeTopic = useMemo(() => {
    if (urlTopicId) {
      const found = topics.find((tp) => tp.id === urlTopicId)
      if (found) return found
    }
    if (urlModuleId) {
      return topics.find((tp) => (tp.modules ?? []).some((m) => m.id === urlModuleId)) ?? null
    }
    return null
  }, [topics, urlModuleId, urlTopicId])

  const assetsById = useMemo(
    () => new Map<string, AssetDTO>(assets.map((a) => [a.id, a])),
    [assets],
  )
  const projectsById = useMemo(
    () => new Map<string, CreatorProjectDTO>(projects.map((p) => [p.id, p])),
    [projects],
  )

  const taskStatsByTopic = useMemo(() => {
    const map = new Map<string, { open: number; total: number }>()
    for (const tk of allTasks) {
      if (!tk.topic_id) continue
      const cur = map.get(tk.topic_id) ?? { open: 0, total: 0 }
      cur.total += 1
      if (tk.status !== 'done') cur.open += 1
      map.set(tk.topic_id, cur)
    }
    return map
  }, [allTasks])

  const watchStatusByTopic = useMemo(() => {
    const map = new Map<string, TopicWatchStatus>()
    // A topic can own several watches; show the most action-needing signal. Rank high→low.
    const RANK: Record<TopicWatchStatus, number> = {
      running: 4,
      failed: 3,
      needsAttention: 2,
      paused: 1,
    }
    const consider = (topicId: string, status: TopicWatchStatus) => {
      const current = map.get(topicId)
      if (!current || RANK[status] > RANK[current]) map.set(topicId, status)
    }
    for (const watch of watchesQuery.data?.watches ?? []) {
      if (watch.target_kind !== 'topic' || !watch.target_id) continue
      const topicId = watch.target_id
      if (!watch.enabled) {
        consider(topicId, 'paused')
      } else if (watch.last_status === 'running') {
        consider(topicId, 'running')
      } else if (watch.last_status === 'failed') {
        consider(topicId, 'failed')
      } else if (watch.unread_count > 0) {
        consider(topicId, 'needsAttention')
      } else {
        consider(topicId, 'running')
      }
    }
    return map
  }, [watchesQuery.data?.watches])

  const thumbnailsByTopic = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const topic of topics) {
      const urls: string[] = []
      for (const mod of topic.modules ?? []) {
        for (const assetId of mod.asset_ids ?? []) {
          if (urls.length >= THUMB_SLOTS) break
          const asset = assetsById.get(assetId)
          if (asset && resolveAssetMediaKind(asset) !== 'image') continue
          const url = resolveAssetMediaUrl(assetId, 'thumb256')
          if (!urls.includes(url)) urls.push(url)
        }
        if (urls.length >= THUMB_SLOTS) break
      }
      map.set(topic.id, urls)
    }
    return map
  }, [assetsById, topics])

  const topicTasks = useMemo(
    () => (activeTopic ? allTasks.filter((tk) => tk.topic_id === activeTopic.id) : []),
    [activeTopic, allTasks],
  )

  const data: TopicsPageData = {
    topics,
    allTasks,
    projects,
    assets,
    assetsById,
    projectsById,
    taskStatsByTopic,
    activeTopic,
    topicTasks,
    watchStatusByTopic,
    thumbnailsByTopic,
    isLoadingTopics: [topicsQuery, tasksQuery, projectsQuery, assetsQuery, watchesQuery].some(
      (query) => query.isPending,
    ),
    isError: topicsQuery.isError,
    isPartialError: [tasksQuery, projectsQuery, assetsQuery, watchesQuery].some(
      (query) => query.isError,
    ),
    error: topicsQuery.error,
    refetch: () => {
      void topicsQuery.refetch()
      void tasksQuery.refetch()
      void projectsQuery.refetch()
      void assetsQuery.refetch()
      void watchesQuery.refetch()
    },
  }
  return data
}
