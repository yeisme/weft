import { useContext, useState } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { acpQueryKeys } from '../../../api/endpoints/acp'
import { applySkillProposal, listSkillRuns } from '../../../api/endpoints/ai'
import { redoChange, undoChange } from '../../../api/endpoints/changes'
import { formatActionError } from '../../../api/errorMessage'
import { useI18n } from '../../../i18n'
import { agentCopy } from '../../../i18n/m15AgentCopy'
import { useAgentT } from '../../../i18n/m18AgentCopy'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { useUndoStore } from '../../../state/undoStore'
import { markProposalApplied } from '../agentStream'

const TOUCHED = [
  queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.tags, queryKeys.projectsAll, queryKeys.changes,
  ['prototypes'], ['prototype'], ['prototype-observation'], ['prototype-revisions'], ['canvasBoard'], ['canvasBoards'], ['tasks'],
] as const

/** Changes an Agent proposes: applied one by one, undone together. */
export function useProposals(sessionId: string | null) {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const qc = useQueryClient()
  const router = useContext(UNSAFE_NavigationContext)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [applied, setApplied] = useState<ReadonlySet<string>>(new Set())

  const apply = async (runId: string, ids: string[]) => {
    const ui = useUIStore.getState()
    if (ui.daemonReadonly || applyingId || ids.length === 0) return
    setApplyingId(ids[0])
    const refresh = () => { for (const key of TOUCHED) void qc.invalidateQueries({ queryKey: key }) }
    try {
      const runs = runId ? null : (await listSkillRuns({ limit: 100 })).items
      const changes: string[] = []
      let message = ''
      for (const id of ids) {
        const owner = runId || runs?.find((run) => run.proposals?.some((p) => p.id === id))?.id
        if (!owner) throw new Error(agentCopy(locale, 'proposalPending'))
        const res = await applySkillProposal(owner, id)
        if (sessionId) markProposalApplied(qc, sessionId, id)
        setApplied((was) => new Set(was).add(id))
        if (res.change_id) changes.push(res.change_id)
        if (res.message) message = res.message
      }
      refresh()
      if (sessionId) void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sessionId) })
      const summary = ids.length > 1 ? agentT('batchAppliedSummary', { count: ids.length }) : message || t('common.applied')
      ui.pushToast({ tone: 'success', title: summary })
      const prototype = /Synthesized Prototype[\s\S]*?id=(prt_[a-zA-Z0-9_-]+)/.exec(message)?.[1]
      if (prototype) router?.navigator?.push(`/prototypes/${encodeURIComponent(prototype)}`)
      if (changes.length === 0) return
      const last = changes[changes.length - 1]
      ui.setUndoBanner({ changeId: last, summary })
      useUndoStore.getState().push({
        label: summary, scope: 'vault', serverChangeId: last,
        undo: async () => { for (const id of [...changes].reverse()) await undoChange(id); refresh() },
        redo: async () => { for (const id of changes) await redoChange(id); refresh() },
      })
    } catch (err) {
      ui.pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setApplyingId(null)
    }
  }
  return { apply, applyingId, applied }
}
