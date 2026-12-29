import { useEffect, useRef, useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { acpQueryKeys, type AcpAgentDTO } from '../../api/endpoints/acp'
import { canvasQueryKeys } from '../../api/endpoints/canvas'
import { runTaskWithAgent, tasksQueryKeys, type TaskPriority } from '../../api/endpoints/tasks'
import { getAsset } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type StagedAgentDispatch } from '../../state/ui'
import { entityPrompt, isBareComposerTrigger, workspaceReferences, type AttachedEntity } from './agentEntities'
import { readStream, recordAgentEvent } from './agentStream'
import { RichMentionComposer } from './RichMentionComposer'
import { taskPriorityLabelKey } from '../tasks/taskHelpers'
import { pictureUrl } from '../vault/media/mediaKind'
import { ModelPicker, useAgentTarget } from './ModelPicker'
import './agentWork.css'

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
  const [failed, setFailed] = useState(false)
  const locked = busy || readonly || agentsUnavailable
  const agentId = draft.agentId || activeAgent
  const selected = agents.find((a) => a.id === agentId || a.slug === agentId)
  const picker = useAgentTarget(null, undefined, selected, agents, draft.taskId)
  const agent = picker.current
  const cancel = () => {
    picker.select(null)
    useUIStore.getState().clearStagedDispatch()
  }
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
      thumbUrl: data ? pictureUrl(data) : asset.thumbUrl }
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
      picker.unavailable || isBareComposerTrigger(draft.prompt) || !draft.prompt.trim()
    )
      return
    setFailed(false)
    if (picker.target) picker.select(picker.target)
    useUIStore.setState({ dispatchingTaskId: draft.taskId })
    try {
      const prompt = entityPrompt(draft.prompt, entities.filter((e) => e.kind !== 'asset'))
      const references = workspaceReferences(entities, prompt)
      const result = await runTaskWithAgent(draft.taskId, {
        ...(references.length ? { workspace_context: { references } } : {}),
        prompt_override: draft.skillSlug ? `/${draft.skillSlug}\n${prompt}` : prompt,
        asset_ids: assets.map((a) => a.id), agent_id: agent?.id ?? agentId, ...picker.target, async: true, locale,
      })
      const sid = result.session?.id || result.session_id
      if (!sid) throw new Error(t('ai.dispatchError'))
      ui.setActiveSessionId(sid)
      ui.setActiveAgentId(result.session?.agent_id || agent?.id || agentId)
      if (result.session) qc.setQueryData(acpQueryKeys.session(sid), result.session)
      if (!readStream(qc, sid).turns.length) {
        recordAgentEvent(qc, { session_id: sid, status: result.session?.status ?? (result.async ? 'running' : 'completed') })
      }
      void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sid) })
      cancel()
      ui.revealAiDrawer('thread')
      for (const queryKey of [tasksQueryKeys.all, acpQueryKeys.sessions, canvasQueryKeys.boards, ['canvasBoard']]) {
        void qc.invalidateQueries({ queryKey })
      }
    } catch {
      setFailed(true)
      ui.pushToast({ tone: 'error', title: t('ai.dispatchError') })
    } finally {
      useUIStore.setState({ dispatchingTaskId: null })
    }
  }

  const zh = locale === 'zh-CN'
  const blocked = locked || picker.unavailable || isBareComposerTrigger(draft.prompt) || !draft.prompt.trim()

  return (
    <div role="group" aria-label={agentCopy(locale, 'dispatch')} data-testid="dispatch-confirm-bar"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && e.currentTarget.contains(e.target as Node) && e.keyCode !== 229 && !busy && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }}
      className="weft-send"
    >
      <p className="weft-send-say" title={draft.taskTitle}>
        {zh ? `把「${draft.taskTitle}」交给 Agent 做` : `Hand “${draft.taskTitle}” to an Agent`}
      </p>
      <p className="weft-send-facts">
        <span>{t(taskPriorityLabelKey(draft.priority as TaskPriority))}</span>
        {[draft.topicName, draft.moduleName].filter(Boolean).map((name, i) => <span key={i}>{name}</span>)}
      </p>
      {agentsUnavailable && (
        <p data-testid="dispatch-agent-query-error" role="status" className="weft-say" data-tone="bad">
          {t('ai.dataUnavailable')}
          {onRetryAgents && <button type="button" className="weft-tool" onClick={onRetryAgents}>{t('ai.retryData')}</button>}
        </p>
      )}
      {draft.skillSlug && (
        <button type="button" disabled={locked} aria-label={`${t('common.remove')} /${draft.skillSlug}`} onClick={() => edit({ skillSlug: undefined })}
          className="weft-tool weft-send-skill">
          <span>/{draft.skillSlug}</span><X size={13} aria-hidden="true" />
        </button>
      )}
      <RichMentionComposer
        textareaRef={inputRef} value={draft.prompt} onChange={(prompt) => edit({ prompt })} entities={entities}
        onEntities={(next) => edit({ entities: next, attachedAssets: next.filter((e) => e.kind === 'asset') })}
        onSelectSlash={(skill) => edit({ skillSlug: skill.skillSlug })} skillsOnly
        rows={2} disabled={locked} aria-label={agentCopy(locale, 'prompt', { title: draft.taskTitle })}
        testId="dispatch-prompt" className="w-full resize-none rounded-[10px] bg-[var(--bg-well)] px-3 py-2 text-[13px] leading-5" onSubmit={() => void confirm()}
      />
      <div className="weft-send-acts">
        <div className="weft-send-who">
          <CustomSelect variant="bare" placement="top" ariaLabel={t('agentBar.pickAgent')}
            dataTestId="dispatch-agent" menuClassName="!z-[80]" value={agent?.id ?? agentId} disabled={locked}
            options={agents.map((a) => ({ value: a.id, label: a.name }))} onChange={(id) => { picker.select(null); edit({ agentId: id }) }} />
          <ModelPicker picker={picker} disabled={locked} />
        </div>
        <div className="weft-send-go">
          <button type="button" className="weft-tool" disabled={busy} title="Esc" onClick={cancel}>{agentCopy(locale, 'cancel')}</button>
          <Button size="sm" variant="primary" loading={busy} disabled={blocked} title="↵" onClick={() => void confirm()}>
            {failed ? t('ai.retryData') : agentCopy(locale, 'confirm')}
          </Button>
        </div>
      </div>
    </div>
  )
}
