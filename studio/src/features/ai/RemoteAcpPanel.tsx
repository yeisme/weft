import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  Cpu,
  Globe,
  Link2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react'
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
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n, type TranslatorFn } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { RemoteAcpSecurityLab } from './RemoteAcpSecurityLab'
import { RemoteNodeEnrollModal } from './RemoteNodeEnrollModal'

function formatNodeState(state: string, t: TranslatorFn): { label: string; tone: BadgeTone } {
  switch (state) {
    case 'online':
      return { label: t('remoteAcp.stateOnline'), tone: 'ok' }
    case 'enrolling':
      return { label: t('remoteAcp.stateEnrolling'), tone: 'signal' }
    case 'degraded':
    case 'draining':
      return {
        label: state === 'degraded' ? t('remoteAcp.stateDegraded') : t('remoteAcp.stateDraining'),
        tone: 'star',
      }
    case 'revoked':
      return { label: t('remoteAcp.stateRevoked'), tone: 'danger' }
    default:
      return { label: t('remoteAcp.stateOffline'), tone: 'neutral' }
  }
}

export function RemoteAcpPanel() {
  const { t } = useI18n()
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
  const license = useQuery(licenseQuery)
  const licenseReady = Boolean(license.data?.limits)
  const canRemoteAcp = !licenseReady || Boolean(license.data?.pro_active && license.data.limits.remote_acp)

  const enginesQuery = useQuery({ queryKey: remoteAcpQueryKeys.engines, queryFn: ({ signal }) => listRemoteEngines(signal), staleTime: 30_000, retry: false })
  const nodesQuery = useQuery({ queryKey: remoteAcpQueryKeys.nodes, queryFn: ({ signal }) => listRemoteNodes(signal), staleTime: 15_000, retry: false })

  const engines = enginesQuery.data?.engines ?? []
  const protocol = enginesQuery.data?.protocol ?? 'acp.remote.v1'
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
        description: res.message || res.error,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const openBindForm = (node: RemoteAcpNodeDTO) => {
    const allowed = (node.engines ?? []).filter((id) => id !== 'agy-acp')
    const defaultEngine = allowed[0] || remoteEligibleEngines[0]?.id || 'claude-acp'
    setBindingNode(node)
    setBindEngineId(defaultEngine)
    setBindName(`${node.name} · ${defaultEngine}`)
  }

  const handleBindRemoteAgent = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!bindingNode || !bindName.trim() || bindEngineId === 'agy-acp' || binding) return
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
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
            <Badge tone="neutral" className="font-mono text-[10px]">
              {protocol}
            </Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-2)]">{t('remoteAcp.subtitle')}</p>
        </div>

        {!daemonReadonly && (
          <Button
            size="sm"
            variant="primary"
            data-testid="enroll-remote-node-btn"
            onClick={() => canRemoteAcp ? setEnrollOpen(true) : openAuthModal('license', 'remote_acp')}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('remoteAcp.enrollNode')}</span>
          </Button>
        )}
      </div>
      {licenseReady && !canRemoteAcp && <div className="rounded-[9px] border border-[var(--star-border)] bg-[var(--star-bg)] px-3 py-2 text-[11px] text-[var(--star)]">{t('remoteAcp.proRequiredHint')}</div>}

      {/* Local 6-Engine Registry & SHA-256 Attestation */}
      {engines.length > 0 && (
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
      )}

      {/* Paired Remote Nodes */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-[var(--ink)]">
          {t('remoteAcp.nodesTitle')}
        </div>

        {nodes.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--bg-canvas)]/60 p-5 text-center text-[11px] text-[var(--ink-3)]">
            {t('remoteAcp.nodesEmpty')}
          </div>
        ) : (
          <div className="space-y-2">
            {nodes.map((node) => {
              const st = formatNodeState(node.state, t)
              const transportLabel =
                node.transport === 'wss'
                  ? t('remoteAcp.transportWss')
                  : t('remoteAcp.transportHttpsSse')
              const canBind = !daemonReadonly && node.state === 'online'
              return (
                <div
                  key={node.id}
                  data-testid={`remote-node-card-${node.id}`}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-[var(--ink)]">{node.name}</span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      <Badge tone="neutral">{transportLabel}</Badge>
                      <Badge tone="signal">
                        {t('remoteAcp.riskTierLabel', { tier: node.allowed_risk_tier })}
                      </Badge>
                      <Badge tone="neutral">
                        {t('remoteAcp.redactionsLabel', { count: node.redaction_count ?? 0 })}
                      </Badge>
                    </div>
                    {node.endpoint_url && (
                      <div className="truncate font-mono text-[10px] text-[var(--ink-3)]">
                        {node.endpoint_url}
                      </div>
                    )}
                    {node.last_error && (
                      <div className="truncate text-[11px] text-[var(--danger)]">
                        {node.last_error}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {canBind && (
                      <Button size="xs" variant="primary" data-testid={`remote-node-bind-${node.id}`} onClick={() => openBindForm(node)}>
                        <Link2 className="h-3 w-3" />
                        <span>{t('remoteAcp.bindAgent')}</span>
                      </Button>
                    )}
                    <Button size="xs" variant="secondary" data-testid={`remote-node-health-${node.id}`} disabled={checkingId === node.id} onClick={() => void handleHealth(node)}>
                      <Zap className="h-3 w-3" />
                      <span>{t('remoteAcp.healthTest')}</span>
                    </Button>
                    {!daemonReadonly && node.state !== 'revoked' && (
                      <Button size="xs" variant="danger" data-testid={`remote-node-revoke-${node.id}`} disabled={revokingId === node.id} onClick={() => void handleRevoke(node)}>
                        <Ban className="h-3 w-3" />
                        <span>{t('remoteAcp.revoke')}</span>
                      </Button>
                    )}
                    {!daemonReadonly && (
                      <button
                        type="button"
                        data-testid={`remote-node-delete-${node.id}`}
                        aria-label={confirmDeleteId === node.id ? t('common.confirmDelete') : t('common.delete')}
                        onClick={() => void handleDelete(node.id)}
                        className={`rounded-[7px] p-1.5 cursor-pointer ${
                          confirmDeleteId === node.id
                            ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                            : 'text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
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
              options={
                remoteEligibleEngines.length > 0
                  ? remoteEligibleEngines.map((e) => ({
                      value: e.id,
                      label: e.name || e.id,
                      badge: e.id,
                    }))
                  : [
                      { value: 'claude-acp', label: 'Claude ACP' },
                      { value: 'codex-acp', label: 'Codex ACP' },
                      { value: 'opencode-acp', label: 'OpenCode ACP' },
                    ]
              }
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
              disabled={binding}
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
