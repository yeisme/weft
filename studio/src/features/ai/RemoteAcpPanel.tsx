import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Cpu, Globe, Lock, Plus, ShieldCheck } from 'lucide-react'
import { acpQueryKeys, createAcpAgent } from '../../api/endpoints/acp'
import { licenseQuery } from '../../api/endpoints/license'
import {
  checkRemoteNodeHealth,
  deleteRemoteNode,
  listRemoteEngines,
  listRemoteNodes,
  remoteAcpQueryKeys,
  revokeRemoteNode,
  type RemoteAcpNodeDTO,
} from '../../api/endpoints/remoteAcp'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useUIStore } from '../../state/ui'
import { RemoteAcpSecurityLab } from './RemoteAcpSecurityLab'
import { RemoteNodeCard } from './RemoteNodeCard'
import { RemoteNodeEnrollModal } from './RemoteNodeEnrollModal'

export function RemoteAcpPanel() {
  const { t } = useI18n()
  const agentT = useAgentT()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const pushToast = useUIStore((s) => s.pushToast)
  const openAuthModal = useUIStore((s) => s.openAuthModal)

  const [enrollOpen, setEnrollOpen] = useState(false)
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [bindingNode, setBindingNode] = useState<RemoteAcpNodeDTO | null>(null)
  const [bindEngineId, setBindEngineId] = useState('claude-acp')
  const [bindName, setBindName] = useState('')
  const [binding, setBinding] = useState(false)
  const license = useQuery({ ...licenseQuery, retry: false })
  const licenseReady = Boolean(license.data?.limits)
  const canRemoteAcp =
    licenseReady && Boolean(license.data?.pro_active && license.data.limits.remote_acp)

  const enginesQuery = useQuery({
    queryKey: remoteAcpQueryKeys.engines,
    queryFn: ({ signal }) => listRemoteEngines(signal),
    staleTime: 30_000,
    retry: false,
  })
  const nodesQuery = useQuery({
    queryKey: remoteAcpQueryKeys.nodes,
    queryFn: ({ signal }) => listRemoteNodes(signal),
    staleTime: 15_000,
    retry: false,
  })

  const engines = enginesQuery.data?.engines ?? []
  const protocol = enginesQuery.data?.protocol
  const nodes = nodesQuery.data?.items ?? []
  const remoteEligibleEngines = engines.filter((e) => !e.local_only_non_route)

  const handleHealth = async (node: RemoteAcpNodeDTO) => {
    setCheckingId(node.id)
    try {
      const res = await checkRemoteNodeHealth(node.id)
      void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
      const lat = res.latency_ms !== undefined ? ` (${res.latency_ms}ms)` : ''
      pushToast({
        tone: res.ok ? 'success' : 'warning',
        title: `${node.name} · ${res.ok ? t('agentMgr.healthy') : t('agentMgr.unhealthy')}${lat}`,
        description: res.ok ? undefined : t('common.actionFailed'),
      })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setCheckingId(null)
    }
  }

  const handleRevoke = async (node: RemoteAcpNodeDTO) => {
    if (daemonReadonly || revokingId) return
    setRevokingId(node.id)
    try {
      await revokeRemoteNode(node.id)
      void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'warning', title: t('remoteAcp.revokedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setRevokingId(null)
    }
  }

  const handleDelete = async (id: string) => {
    if (confirmDeleteId !== id) return setConfirmDeleteId(id)
    try {
      await deleteRemoteNode(id)
      setConfirmDeleteId(null)
      void qc.invalidateQueries({ queryKey: remoteAcpQueryKeys.nodes })
      pushToast({ tone: 'success', title: t('remoteAcp.deletedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const openBindForm = (node: RemoteAcpNodeDTO) => {
    if (enginesQuery.isError || remoteEligibleEngines.length === 0) return
    const allowed = (node.engines ?? []).filter((id) => id !== 'agy-acp')
    const defaultEngine =
      remoteEligibleEngines.find((engine) => allowed.includes(engine.id))?.id ||
      remoteEligibleEngines[0]?.id
    if (!defaultEngine) return
    setBindingNode(node)
    setBindEngineId(defaultEngine)
    setBindName(`${node.name} · ${defaultEngine}`)
  }

  const handleBindRemoteAgent = async (e: React.FormEvent) => {
    e.preventDefault()
    if (
      !bindingNode ||
      !bindName.trim() ||
      bindEngineId === 'agy-acp' ||
      enginesQuery.isError ||
      remoteEligibleEngines.length === 0 ||
      binding
    )
      return
    setBinding(true)
    try {
      const created = await createAcpAgent({
        name: bindName.trim(),
        kind: 'acp_remote',
        remote_node_id: bindingNode.id,
        engine_id: bindEngineId,
        sandbox_mode: 'read_only',
        max_concurrency: 2,
        timeout_sec: 120,
        enabled: true,
      })
      setActiveAgentId(created.id)
      setBindingNode(null)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: t('remoteAcp.agentBoundToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setBinding(false)
    }
  }

  return (
    <section
      data-testid="remote-acp-panel"
      className="space-y-4 rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[var(--ink-2)]" />
            <span className="font-semibold text-[var(--ink)]">{t('remoteAcp.title')}</span>
            <span data-testid="remote-acp-protocol">
              <Badge tone="neutral" className="font-mono text-[10px]">
                {protocol ?? t('ai.dataUnavailable')}
              </Badge>
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-2)]">{t('remoteAcp.subtitle')}</p>
        </div>

        {!daemonReadonly && (
          <Button
            size="sm"
            variant="primary"
            data-testid="enroll-remote-node-btn"
            disabled={!licenseReady}
            onClick={() =>
              licenseReady && (canRemoteAcp ? setEnrollOpen(true) : openAuthModal('license', 'remote_acp'))
            }
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('remoteAcp.enrollNode')}</span>
          </Button>
        )}
      </div>
      {license.isError && (
        <div
          data-testid="remote-license-query-error"
          role="status"
          className="flex items-center gap-2 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]"
        >
          <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
          <button
            type="button"
            className="cursor-pointer font-medium underline underline-offset-2"
            onClick={() => void license.refetch()}
          >
            {t('ai.retryData')}
          </button>
        </div>
      )}
      {licenseReady && !canRemoteAcp && (
        <div className="rounded-[9px] border border-[var(--star-border)] bg-[var(--star-bg)] px-3 py-2 text-[11px] text-[var(--star)]">
          {t('remoteAcp.proRequiredHint')}
        </div>
      )}

      {/* Local 6-Engine Registry & SHA-256 Attestation */}
      {enginesQuery.isError ? (
        <EmptyState
          variant="error"
          testId="remote-engines-query-error"
          title={t('ai.dataUnavailable')}
          action={{ label: t('ai.retryData'), onClick: () => void enginesQuery.refetch() }}
        />
      ) : engines.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
            <Cpu className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            <span>{t('remoteAcp.enginesTitle')}</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {engines.map((eng) => (
              <div
                key={eng.id}
                data-testid={`remote-engine-card-${eng.id}`}
                className="flex flex-col justify-between gap-1.5 rounded-[11px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate font-medium text-[var(--ink)]">
                    {eng.name || eng.id}
                  </span>
                  <Badge tone={eng.available ? 'ok' : 'neutral'}>
                    {eng.available
                      ? t('remoteAcp.engineAvailable')
                      : t('remoteAcp.engineUnavailable')}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--ink-3)]">
                  <span>{eng.id}</span>
                  {eng.sha256 && <span title={eng.sha256}>sha256:{eng.sha256.slice(0, 10)}</span>}
                </div>

                <div className="pt-0.5">
                  {eng.local_only_non_route ? (
                    <Badge tone="star" className="text-[10px]">
                      <Lock className="h-2.5 w-2.5" />
                      <span data-testid={`engine-local-only-${eng.id}`}>
                        {t('remoteAcp.agyLocalOnly')}
                      </span>
                    </Badge>
                  ) : (
                    <Badge tone="neutral" className="text-[10px]">
                      <ShieldCheck className="h-2.5 w-2.5" />
                      <span>{t('remoteAcp.remoteEligible')}</span>
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Paired Remote Nodes */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-[var(--ink)]">
          {t('remoteAcp.nodesTitle')}
        </div>

        {nodesQuery.isError ? (
          <EmptyState
            variant="error"
            testId="remote-nodes-query-error"
            title={t('ai.dataUnavailable')}
            action={{ label: t('ai.retryData'), onClick: () => void nodesQuery.refetch() }}
          />
        ) : nodes.length === 0 ? (
          <EmptyState
            icon={<Globe className="h-4 w-4" />}
            title={agentT('remoteNodesEmptyTitle')}
            body={t('remoteAcp.nodesEmpty')}
          />
        ) : (
          <div className="space-y-2">
            {nodes.map((node) => (
              <RemoteNodeCard
                key={node.id}
                node={node}
                daemonReadonly={daemonReadonly}
                checking={checkingId === node.id}
                revoking={revokingId === node.id}
                confirmingDelete={confirmDeleteId === node.id}
                bindDisabled={enginesQuery.isError || remoteEligibleEngines.length === 0}
                onBind={openBindForm}
                onHealth={(n) => void handleHealth(n)}
                onRevoke={(n) => void handleRevoke(n)}
                onDelete={(id) => void handleDelete(id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Inline Bind Online Remote Node + Non-AGY Engine as acp_remote Agent */}
      {bindingNode && (
        <form
          data-testid="bind-remote-agent-form"
          onSubmit={(e) => void handleBindRemoteAgent(e)}
          className="space-y-2.5 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] p-3"
        >
          <div className="font-semibold text-[var(--ink)]">{t('remoteAcp.bindAgentTitle')}</div>
          <p className="text-[11px] text-[var(--ink-2)]">{t('remoteAcp.bindAgentSubtitle')}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              required
              data-testid="bind-remote-agent-name"
              value={bindName}
              onChange={(e) => setBindName(e.target.value)}
              className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs focus:border-[var(--line-strong)] focus:outline-none"
            />
            <CustomSelect
              value={bindEngineId}
              onChange={setBindEngineId}
              ariaLabel={t('remoteAcp.selectEngine')}
              dataTestId="bind-remote-engine-select"
              options={remoteEligibleEngines.map((e) => ({
                value: e.id,
                label: e.name || e.id,
                badge: e.id,
              }))}
            />
          </div>
          <div className="flex justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={() => setBindingNode(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              size="xs"
              variant="primary"
              data-testid="bind-remote-agent-submit"
              disabled={binding || enginesQuery.isError || remoteEligibleEngines.length === 0}
            >
              {t('common.create')}
            </Button>
          </div>
        </form>
      )}

      <RemoteAcpSecurityLab />

      <RemoteNodeEnrollModal open={enrollOpen} onClose={() => setEnrollOpen(false)} />
    </section>
  )
}
