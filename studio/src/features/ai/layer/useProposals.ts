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
import type { SkillRunDTO } from '../../../api/types.gen'
import { bindProposalUndo } from '../proposalState'
import { markProposalApplied } from '../agentStream'

const TOUCHED = [
  queryKeys.skillRunsAll, queryKeys.vaultCollectionsAll, queryKeys.insights,
  queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.tags, queryKeys.projectsAll, queryKeys.changes,
  ['prototypes'], ['prototype'], ['prototype-observation'], ['prototype-revisions'], ['canvasBoard'], ['canvasBoards'], ['tasks'],
] as const

/** Changes an Agent proposes: applied one by one, undone together. */
export function useProposals(sessionId: string | null, onRun?: (run: SkillRunDTO) => void) {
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
    const changes: { proposal: string; change: string }[] = []
    let message = ''
    let appliedCount = 0
    try {
      const runs = runId ? null : (await listSkillRuns({ limit: 100 })).items
      for (const id of ids) {
        const owner = runId || runs?.find((run) => run.proposals?.some((p) => p.id === id))?.id
        if (!owner) throw new Error(agentCopy(locale, 'proposalPending'))
        const res = await applySkillProposal(owner, id)
        appliedCount++
        if (res.change_id) changes.push({ proposal: id, change: res.change_id })
        onRun?.(res.run)
        if (sessionId) markProposalApplied(qc, sessionId, id)
        setApplied((was) => new Set(was).add(id))
        if (res.message) message = res.message
      }
      const summary = ids.length > 1 ? agentT('batchAppliedSummary', { count: ids.length }) : (!onRun && message) || t('common.applied')
      if (!onRun) ui.pushToast({ tone: 'success', title: summary })
      const prototype = /Synthesized Prototype[\s\S]*?id=(prt_[a-zA-Z0-9_-]+)/.exec(message)?.[1]
      if (!onRun && prototype) router?.navigator?.push(`/prototypes/${encodeURIComponent(prototype)}`)
    } catch (err) {
      ui.pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setApplyingId(null)
      if (appliedCount) {
        refresh()
        if (sessionId) void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sessionId) })
      }
      if (changes.length) {
        const summary = appliedCount > 1 ? agentT('batchAppliedSummary', { count: appliedCount }) : (!onRun && message) || t('common.applied')
        const last = changes[changes.length - 1].change
        ui.setUndoBanner({ changeId: last, summary })
        let cursor = changes.length
        const step = useUndoStore.getState().push({
          label: summary, scope: 'vault', serverChangeId: last,
          undo: async () => {
            try {
              while (cursor > 0) {
                await undoChange(changes[cursor - 1].change)
                cursor--
              }
            } finally { refresh() }
          },
          redo: async () => {
            try {
              while (cursor < changes.length) {
                await redoChange(changes[cursor].change)
                cursor++
              }
            } finally { refresh() }
          },
        })
        bindProposalUndo(changes.map(({ proposal }) => proposal), step)
      }
    }
  }
  return { apply, applyingId, applied }
}
