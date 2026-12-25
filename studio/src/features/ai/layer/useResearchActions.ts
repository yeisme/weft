import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  applyResearchSuggestions, cancelResearchRun, dismissResearchSuggestions, markResearchRunRead, researchRunKeys, retryResearchRun,
  type ResearchRun,
} from '../../../api/endpoints/researchRuns'
import { agentActivityKeys } from '../../../api/endpoints/agentActivity'
import { formatActionError } from '../../../api/errorMessage'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'

type Runs = { items: ResearchRun[]; unread: number; active: number }

/** Everything a person can do with a research run. Each answer of the service is the run as it is now. */
export function useResearchActions(run: ResearchRun) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const keep = (next: ResearchRun) => {
    qc.setQueryData(researchRunKeys.run(next.id), next)
    for (const [key, data] of qc.getQueriesData<Runs>({ queryKey: [...researchRunKeys.all, 'list'] })) {
      if (data?.items.some((item) => item.id === next.id)) qc.setQueryData<Runs>(key, { ...data, items: data.items.map((item) => (item.id === next.id ? next : item)) })
    }
    void qc.invalidateQueries({ queryKey: agentActivityKeys.list })
  }
  const onError = (err: unknown) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
  const apply = useMutation({
    mutationFn: (ids: string[]) => applyResearchSuggestions(run.id, ids),
    onSuccess: (next) => {
      keep(next)
      for (const queryKey of [queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.vaultCollectionsAll, queryKeys.tags, queryKeys.changes]) void qc.invalidateQueries({ queryKey })
    },
    onError,
  })
  const dismiss = useMutation({ mutationFn: (ids: string[]) => dismissResearchSuggestions(run.id, ids), onSuccess: keep, onError })
  const stop = useMutation({ mutationFn: () => cancelResearchRun(run.id), onSuccess: keep, onError })
  const again = useMutation({
    mutationFn: () => retryResearchRun(run.id),
    onSuccess: ({ run: next }) => { keep(next); void qc.invalidateQueries({ queryKey: researchRunKeys.all }) },
    onError,
  })
  const seen = useMutation({ mutationFn: () => markResearchRunRead(run.id), onSuccess: keep })
  return { apply, dismiss, stop, again, seen }
}
