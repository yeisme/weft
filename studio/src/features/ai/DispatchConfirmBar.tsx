import { useEffect, useRef } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Loader2, X } from 'lucide-react'
import { acpQueryKeys, type AcpAgentDTO } from '../../api/endpoints/acp'
import { canvasQueryKeys } from '../../api/endpoints/canvas'
import { runTaskWithAgent, tasksQueryKeys } from '../../api/endpoints/tasks'
import { getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type StagedAgentDispatch } from '../../state/ui'
import { entityPrompt, type AttachedEntity } from './agentEntities'
import { readStream, recordAgentEvent } from './agentStream'
import { RichMentionComposer } from './RichMentionComposer'

interface Props {
  draft: StagedAgentDispatch
  agents: AcpAgentDTO[]
  agentsUnavailable?: boolean
  onRetryAgents?: () => void
}

export function DispatchConfirmBar({
  draft,
  agents,
  agentsUnavailable = false,
  onRetryAgents,
}: Props) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const activeAgent = useUIStore((s) => s.activeAgentId)
  const busy = useUIStore((s) => !!s.dispatchingTaskId)
  const readonly = useUIStore((s) => s.daemonReadonly)
  const cancel = useUIStore((s) => s.clearStagedDispatch)
  const locked = busy || readonly || agentsUnavailable
  const agentId = draft.agentId || activeAgent
  const agent = agents.find((a) => a.id === agentId || a.slug === agentId)
  const metadata = useQueries({
    queries: draft.attachedAssets.map((asset) => ({
      queryKey: queryKeys.vaultAsset(asset.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => getAsset(asset.id, signal),
      enabled: asset.title === asset.id,
      staleTime: 60_000, retry: false,
    })),
  })
  const assets: AttachedEntity[] = draft.attachedAssets.map((asset, index) => {
    const data = metadata[index]?.data
    return { ...asset, kind: 'asset', title: data?.title || asset.title,
      thumbUrl: data?.thumb_url || asset.thumbUrl || (data?.blob?.media_kind === 'image' ? resolveAssetMediaUrl(asset.id, 'thumb256') : undefined) }
  })
  const entities = draft.entities?.map((item) => assets.find((a) => item.kind === 'asset' && a.id === item.id) ?? item) ?? assets

  useEffect(() => { inputRef.current?.focus() }, [draft.taskId])

  function edit(patch: Partial<StagedAgentDispatch>) {
    useUIStore.setState((s) => s.stagedDispatch?.taskId === draft.taskId && !s.dispatchingTaskId
      ? { stagedDispatch: { ...s.stagedDispatch, ...patch } } : {})
  }
  async function confirm() {
    const ui = useUIStore.getState()
    if (
      ui.dispatchingTaskId ||
      ui.daemonReadonly ||
      agentsUnavailable ||
      !draft.prompt.trim()
    )
      return
    useUIStore.setState({ dispatchingTaskId: draft.taskId })
    try {
      const prompt = entityPrompt(draft.prompt, entities.filter((e) => e.kind !== 'asset'))
      const result = await runTaskWithAgent(draft.taskId, {
        prompt_override: draft.skillSlug ? `/${draft.skillSlug}\n${prompt}` : prompt,
        asset_ids: assets.map((a) => a.id), agent_id: agent?.id ?? agentId, async: true, locale,
      })
      const sid = result.session?.id || result.session_id
      if (sid) {
        ui.setActiveSessionId(sid)
        ui.setActiveAgentId(result.session?.agent_id || agent?.id || agentId)
        if (result.session) qc.setQueryData(acpQueryKeys.session(sid), result.session)
        if (!readStream(qc, sid).turns.length) {
          recordAgentEvent(qc, { session_id: sid, status: result.session?.status ?? (result.async ? 'running' : 'completed') })
        }
        void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sid) })
      }
      ui.clearStagedDispatch()
      ui.revealAiDrawer('thread')
      for (const queryKey of [tasksQueryKeys.all, acpQueryKeys.sessions, canvasQueryKeys.boards, ['canvasBoard']]) {
        void qc.invalidateQueries({ queryKey })
      }
    } catch {
      ui.pushToast({ tone: 'error', title: t('ai.dispatchError') })
    } finally {
      useUIStore.setState({ dispatchingTaskId: null })
    }
  }

  return (
    <div role="group" aria-label={agentCopy(locale, 'dispatch')} data-testid="dispatch-confirm-bar"
      onKeyDownCapture={(e) => {
        if (e.key === 'Escape' && !busy && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }}
      className="relative w-full space-y-2 rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2.5 text-xs opacity-100 shadow-[var(--shadow-float)]"
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <strong className="text-[var(--ink-2)]">{agentCopy(locale, 'dispatch')}</strong>
        <span className="rounded bg-[var(--bg-well)] px-1.5 font-mono">{draft.priority.toUpperCase()}</span>
        <span className="min-w-0 truncate font-medium" title={draft.taskTitle}>{draft.taskTitle}</span>
        {[draft.topicName, draft.moduleName].filter(Boolean).map((name, i) => (
          <span key={i} className="max-w-full truncate rounded-full bg-[var(--bg-well)] px-2">{name}</span>
        ))}
        <CustomSelect variant="compact" placement="top" ariaLabel={t('agentBar.pickAgent')}
          dataTestId="dispatch-agent" menuClassName="!z-[80]" value={agent?.id ?? agentId} disabled={locked}
          options={agents.map((a) => ({ value: a.id, label: a.name }))} onChange={(id) => edit({ agentId: id })} />
        <button type="button" disabled={busy} className="ml-auto text-[var(--ink-2)]" onClick={cancel}>{agentCopy(locale, 'cancel')}</button>
      </div>
      {agentsUnavailable && (
        <div
          data-testid="dispatch-agent-query-error"
          role="status"
          className="flex items-center gap-2 text-[11px] text-[var(--danger)]"
        >
          <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
          {onRetryAgents && (
            <button
              type="button"
              className="cursor-pointer font-medium underline underline-offset-2"
              onClick={onRetryAgents}
            >
              {t('ai.retryData')}
            </button>
          )}
        </div>
      )}
      {draft.skillSlug && (
        <button type="button" disabled={locked} aria-label={`${t('common.remove')} /${draft.skillSlug}`} onClick={() => edit({ skillSlug: undefined })}
          className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 text-[11px]">
          /{draft.skillSlug}<X size={12} />
        </button>
      )}
      <RichMentionComposer
        textareaRef={inputRef} value={draft.prompt} onChange={(prompt) => edit({ prompt })} entities={entities}
        onEntities={(next) => edit({ entities: next, attachedAssets: next.filter((e) => e.kind === 'asset') })}
        onSelectSlash={(skill) => edit({ skillSlug: skill.skillSlug })} skillsOnly
        rows={2} disabled={locked} aria-label={agentCopy(locale, 'prompt', { title: draft.taskTitle })}
        testId="dispatch-prompt" className="w-full resize-none rounded-lg bg-[var(--bg-well)] p-2 text-xs" onSubmit={() => void confirm()}
      />
      <div className="flex justify-end">
        <button type="button" onClick={() => void confirm()} disabled={locked || !draft.prompt.trim()}
          className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-[var(--accent-fg)] disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <ArrowUp size={12} />}{agentCopy(locale, 'confirm')}
        </button>
      </div>
    </div>
  )
}
