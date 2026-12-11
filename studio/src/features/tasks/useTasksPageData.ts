import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import { canvasQueryKeys, listCanvasBoards } from '../../api/endpoints/canvas'
import { listResearchDigests, researchQueryKeys } from '../../api/endpoints/research'
import { listTasks, tasksQueryKeys } from '../../api/endpoints/tasks'
import { listTopics, topicsQueryKeys } from '../../api/endpoints/topics'
import { listAssets } from '../../api/endpoints/vault'
import { queryKeys } from '../../state/queryClient'

export function useTasksPageData() {
  const tasksQuery = useQuery({
    queryKey: tasksQueryKeys.all,
    queryFn: ({ signal }) => listTasks(undefined, signal),
  })
  const topicsQuery = useQuery({
    queryKey: topicsQueryKeys.all,
    queryFn: ({ signal }) => listTopics(signal),
    staleTime: 20_000,
  })
  const boardsQuery = useQuery({
    queryKey: canvasQueryKeys.boards,
    queryFn: ({ signal }) => listCanvasBoards(signal),
    staleTime: 15_000,
    retry: false,
  })
  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    staleTime: 30_000,
  })
  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ limit: 48 }),
    queryFn: ({ signal }) => listAssets({ limit: 48 }, signal),
    staleTime: 30_000,
  })
  const digestsQuery = useQuery({
    queryKey: researchQueryKeys.digests({ limit: 24 }),
    queryFn: ({ signal }) => listResearchDigests({ limit: 24 }, signal),
    staleTime: 30_000,
    retry: false,
  })

  return {
    allTasks: useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data?.items]),
    topics: useMemo(() => topicsQuery.data?.items ?? [], [topicsQuery.data?.items]),
    boards: useMemo(() => boardsQuery.data?.boards ?? [], [boardsQuery.data?.boards]),
    agents: useMemo(() => agentsQuery.data?.items ?? [], [agentsQuery.data?.items]),
    assets: useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items]),
    digests: useMemo(() => digestsQuery.data?.digests ?? [], [digestsQuery.data?.digests]),
  }
}
