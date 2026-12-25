import { useQuery, type QueryClient } from '@tanstack/react-query'
import { isResearchOpen, listResearchRuns, researchRunKeys, type ResearchRun, type ResearchRunEvent } from '../../../api/endpoints/researchRuns'
import { acpQueryKeys } from '../../../api/endpoints/acp'
import { agentActivityKeys } from '../../../api/endpoints/agentActivity'
import { queryKeys } from '../../../state/queryClient'

type List = Awaited<ReturnType<typeof listResearchRuns>>
const NONE: ResearchRun[] = []

/** Puts what changed into every list that has the run. The report and the suggestions come with a fresh read at the end. */
export function applyResearchEvent(qc: QueryClient, evt: ResearchRunEvent): void {
  const patch = (run: ResearchRun): ResearchRun => {
    if (run.id !== evt.run_id) return run
    const at = evt.step ? run.steps.findIndex((step) => step.id === evt.step!.id) : -1
    const steps = !evt.step ? run.steps : at < 0 ? [...run.steps, evt.step] : run.steps.map((step, i) => (i === at ? evt.step! : step))
    return { ...run, status: evt.status, phase: evt.phase, note: evt.note, title: evt.title ?? run.title, links: evt.links ?? run.links, counts: evt.counts ?? run.counts, steps, updated_at: evt.updated_at }
  }
  let known = false
  for (const [key, data] of qc.getQueriesData<List>({ queryKey: [...researchRunKeys.all, 'list'] })) {
    if (!data?.items.some((run) => run.id === evt.run_id)) continue
    known = true
    qc.setQueryData<List>(key, { ...data, items: data.items.map(patch) })
  }
  qc.setQueryData<ResearchRun>(researchRunKeys.run(evt.run_id), (run) => run && patch(run))
  if (known && isResearchOpen(evt.status)) return
  void qc.invalidateQueries({ queryKey: researchRunKeys.all })
  void qc.invalidateQueries({ queryKey: agentActivityKeys.list })
  if (isResearchOpen(evt.status)) return
  void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
  void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
  if (evt.session_id) void qc.invalidateQueries({ queryKey: acpQueryKeys.session(evt.session_id) })
}

export function useResearchRuns(sessionId: string | null): ResearchRun[] {
  const { data } = useQuery({
    queryKey: researchRunKeys.list(sessionId ? `session:${sessionId}` : 'none'),
    queryFn: ({ signal }) => listResearchRuns({ session_id: sessionId! }, signal),
    enabled: Boolean(sessionId), staleTime: 10_000, retry: false,
  })
  return data?.items ?? NONE
}
