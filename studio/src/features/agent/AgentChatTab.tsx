import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Loader2, Send, Sparkles } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { applyAgentProposal, createAgentRun, listAgentRuns } from '../../api/endpoints/agents'
import type { AgentProfileDTO, AgentProposalDTO, AgentProviderDTO } from '../../api/types.gen'
import { buildVaultUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentRunCard } from './AgentRunCard'
import { buildExternalMcpHandoffPrompt, type LiveAgentContext } from './agentContext'

interface AgentChatTabProps {
  agents: AgentProfileDTO[]
  providers: AgentProviderDTO[]
  liveContext: LiveAgentContext
  writeDisabled: boolean
}

export function AgentChatTab({
  agents,
  providers,
  liveContext,
  writeDisabled,
}: AgentChatTabProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const navigate = useNavigate()
  const qc = useQueryClient()

  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const promptDraft = useUIStore((s) => s.agentPromptDraft)
  const setPromptDraft = useUIStore((s) => s.setAgentPromptDraft)
  const incrementAgentRunning = useUIStore((s) => s.incrementAgentRunning)
  const pushToast = useUIStore((s) => s.pushToast)

  const [submitting, setSubmitting] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const effectiveAgent =
    agents.find((a) => a.id === activeAgentId) ?? agents[0]

  const runsQuery = useQuery({
    queryKey: queryKeys.agentRuns({ agent_id: effectiveAgent?.id, limit: 20 }),
    queryFn: ({ signal }) => listAgentRuns({ agent_id: effectiveAgent?.id, limit: 20 }, signal),
    enabled: Boolean(effectiveAgent?.id),
  })

  const runs = runsQuery.data?.items ?? []

  const agentOptions = useMemo<CustomSelectOption[]>(
    () =>
      agents.map((a) => ({
        value: a.id,
        label: a.name,
        badge: a.builtin ? t('agent.builtinBadge') : t('agent.customBadge'),
      })),
    [agents, t],
  )

  const hasLiveProvider = providers.some((p) => p.has_api_key || p.kind === 'openai_compatible')

  const executePrompt = async (text: string, agentOverride?: string) => {
    const trimmed = text.trim()
    const targetAgentId = agentOverride || effectiveAgent?.id || 'drama-director'
    if (!trimmed || submitting || writeDisabled) return
    if (agentOverride && agentOverride !== activeAgentId) {
      setActiveAgentId(agentOverride)
    }
    setSubmitting(true)
    setError('')
    incrementAgentRunning(1)
    try {
      await createAgentRun({
        agent_id: targetAgentId,
        prompt: trimmed,
        context_kind: liveContext.contextKind,
        context_ref: liveContext.contextRef,
      })
      setPromptDraft('')
      void qc.invalidateQueries({ queryKey: queryKeys.agentRunsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.overviewAnalytics() })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      incrementAgentRunning(-1)
      setSubmitting(false)
    }
  }

  const handleApplyProposal = async (runId: string, proposal: AgentProposalDTO) => {
    if (writeDisabled || applyingId) return
    setApplyingId(proposal.id)
    try {
      const res = await applyAgentProposal(runId, { proposal_id: proposal.id })
      void qc.invalidateQueries({ queryKey: queryKeys.agentRunsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.dramaProjects })
      void qc.invalidateQueries({ queryKey: queryKeys.templateDemosAll })
      pushToast({
        tone: 'success',
        title: t('agent.proposalAppliedToast'),
        description: res.message || proposal.title,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setApplyingId(null)
    }
  }

  const handleCopyExternalMcp = async () => {
    const payload = buildExternalMcpHandoffPrompt({
      agentName: effectiveAgent?.name || 'Weft Agent',
      contextKind: liveContext.contextKind,
      contextRef: liveContext.contextRef,
      userPrompt: promptDraft || runs[0]?.prompt || '',
    })
    await host.copyText(payload)
    pushToast({ tone: 'success', title: t('agent.copiedExternalMcp') })
  }

  return (
    <div data-testid="agent-chat-tab" className="flex h-full flex-col gap-3 text-xs">
      <div className="space-y-2">
        <CustomSelect
          variant="well"
          value={effectiveAgent?.id || ''}
          options={agentOptions}
          ariaLabel={t('agent.tabTeam')}
          onChange={setActiveAgentId}
          className="w-full"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-well)] px-3 py-1.5 text-[11px]">
          <span className="truncate text-[var(--text-secondary)]">
            {t('agent.contextLabel')}:{' '}
            <strong className="font-medium text-[var(--text-primary)]">
              {isZh ? liveContext.chipLabelZh : liveContext.chipLabelEn}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {liveContext.quickActions.map((qa) => (
            <button
              key={qa.id}
              type="button"
              disabled={writeDisabled || submitting}
              onClick={() => void executePrompt(isZh ? qa.promptZh : qa.promptEn, qa.agentId)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-[var(--amber)]" />
              <span>{t(qa.labelKey)}</span>
            </button>
          ))}
        </div>
      </div>

      {!hasLiveProvider && (
        <div className="space-y-2 rounded-2xl border border-[var(--amber-border)] bg-[var(--amber-bg)]/60 p-3 text-[11px] text-[var(--amber)]">
          <p className="leading-relaxed">{t('agent.offlineNotice')}</p>
          <Button
            variant="secondary"
            size="xs"
            data-testid="agent-copy-external-mcp-btn"
            onClick={() => void handleCopyExternalMcp()}
          >
            <Copy className="h-3 w-3" />
            <span>{t('agent.copyForExternalMcp')}</span>
          </Button>
        </div>
      )}

      {/* Run History Stream */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
        {runs.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-well)] p-5 text-center text-[11px] text-[var(--text-muted)]">
            {effectiveAgent?.description}
          </div>
        ) : (
          runs.map((run) => (
            <AgentRunCard
              key={run.id}
              run={run}
              writeDisabled={writeDisabled}
              applyingProposalId={applyingId}
              onApplyProposal={(runId, prop) => void handleApplyProposal(runId, prop)}
              onInspectAsset={(assetId) => navigate(buildVaultUrl({ asset: assetId }))}
            />
          ))
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]">
          {error}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void executePrompt(promptDraft)
        }}
        className="space-y-2 border-t border-[var(--border-hairline)] pt-2.5"
      >
        <textarea
          rows={3}
          data-testid="agent-chat-input"
          value={promptDraft}
          disabled={writeDisabled || submitting}
          onChange={(e) => setPromptDraft(e.target.value)}
          placeholder={t('agent.promptPlaceholder')}
          className="weft-well w-full resize-none rounded-2xl p-3 text-xs placeholder:text-[var(--text-muted)]"
        />
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void handleCopyExternalMcp()}
          >
            <Copy className="h-3 w-3" />
            <span>{t('agent.copyForExternalMcp')}</span>
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            data-testid="agent-chat-send-btn"
            disabled={writeDisabled || submitting || !promptDraft.trim()}
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>{submitting ? t('agent.running') : t('agent.sendBtn')}</span>
          </Button>
        </div>
      </form>
    </div>
  )
}
