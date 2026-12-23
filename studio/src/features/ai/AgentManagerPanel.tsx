import { supportsModel } from './agentTarget'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, RefreshCw } from 'lucide-react'
import {
  acpQueryKeys,
  checkAcpAgentHealth,
  createAcpAgent,
  deleteAcpAgent,
  listAcpAgents,
  updateAcpAgent,
  type AcpAgentDTO,
  type DiscoveredCliDTO,
} from '../../api/endpoints/acp'
import {
  listRemoteEngines,
  listRemoteNodes,
  remoteAcpQueryKeys,
} from '../../api/endpoints/remoteAcp'
import { formatActionError } from '../../api/errorMessage'
import { HeadlessTermIcon } from '../../components/icons/WeftIcons'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { AgentCardRow } from './AgentCardRow'
import { AgentEditModal, EMPTY_AGENT_FORM, type AgentFormState } from './AgentEditModal'
import { formatAgentHealthMessage } from './agentLabels'
import { RemoteAcpPanel } from './RemoteAcpPanel'

function splitCsv(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function parseAgentArgs(raw: string): string[] | null {
  try {
    const args: unknown = JSON.parse(raw.trim() || '[]')
    return Array.isArray(args) && args.every(value => typeof value === 'string') ? args : null
  } catch { return null }
}

export function AgentManagerPanel() {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const pushToast = useUIStore((s) => s.pushToast)

  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<AgentFormState>(EMPTY_AGENT_FORM)
  const [saving, setSaving] = useState(false)
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [registeringSlug, setRegisteringSlug] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [quickTestAgentId, setQuickTestAgentId] = useState<string | null>(null)

  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    staleTime: 15_000,
    retry: false,
  })
  const remoteNodesQuery = useQuery({
    queryKey: remoteAcpQueryKeys.nodes,
    queryFn: ({ signal }) => listRemoteNodes(signal),
    staleTime: 15_000,
    retry: false,
  })
  const remoteEnginesQuery = useQuery({
    queryKey: remoteAcpQueryKeys.engines,
    queryFn: ({ signal }) => listRemoteEngines(signal),
    staleTime: 30_000,
    retry: false,
  })

  const agents = agentsQuery.data?.items ?? []
  const remoteNodes = remoteNodesQuery.data?.items ?? []
  const remoteEngines = remoteEnginesQuery.data?.engines ?? []
  const remoteDataUnavailable = remoteNodesQuery.isError || remoteEnginesQuery.isError
  const discovered = (agentsQuery.data?.discovered ?? []).filter(
    (d) => d.available && !d.registered && !agents.some((a) => a.slug === d.slug),
  )

  // The daemon judged the saved kind and command; a different one in the form is unknown until saved.
  const editing = agents.find((a) => a.id === form.editingId)
  const permissionSupport =
    editing && editing.kind === form.kind && (editing.command || '') === form.command.trim()
      ? editing.permission_support
      : undefined

  const openCreateModal = () => {
    setForm({
      ...EMPTY_AGENT_FORM,
      remoteNodeId: remoteNodes.find((n) => n.state === 'online')?.id ?? '',
    })
    setModalOpen(true)
  }

  const openEditModal = (agent: AcpAgentDTO) => {
    setForm({
      editingId: agent.id,
      name: agent.name,
      kind: agent.kind,
      command: agent.command || '',
      argsText: JSON.stringify(agent.args ?? []),
      providerId: agent.provider_id || '',
      model: agent.model || '',
      remoteNodeId: agent.remote_node_id || '',
      engineId: agent.engine_id || 'claude-acp',
      sandboxMode: agent.sandbox_mode,
      workdir: agent.workdir || '',
      allowedDirsText: (agent.allowed_dirs ?? []).join(', '),
      envAllowlistText: (agent.env_allowlist ?? []).join(', '),
      maxConcurrency: agent.max_concurrency || 2,
      timeoutSec: agent.timeout_sec || 120,
    })
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (
      !form.name.trim() ||
      daemonReadonly ||
      saving ||
      (form.kind === 'acp_remote' &&
        (remoteDataUnavailable || remoteNodes.length === 0 || remoteEngines.length === 0))
    )
      return
    const args = form.kind === 'acp_remote' || form.kind === 'byok' ? [] : parseAgentArgs(form.argsText)
    if (!args) {
      pushToast({ tone: 'error', title: locale === 'zh-CN' ? '请用 JSON 字符串数组填写参数，例如 ["-p","my prompt"]' : 'Enter arguments as a JSON string array, e.g. ["-p","my prompt"]' })
      return
    }
    setSaving(true)
    const payload = {
      name: form.name.trim(),
      kind: form.kind,
      command: form.kind === 'acp_remote' ? '' : form.command.trim(),
      args,
      provider_id: form.kind === 'byok' ? form.providerId : '',
      model: supportsModel(form.kind, form.command) ? form.model.trim() : '',
      remote_node_id:
        form.kind === 'acp_remote' ? form.remoteNodeId.trim() || undefined : undefined,
      engine_id: form.kind === 'acp_remote' ? form.engineId.trim() || undefined : undefined,
      workdir: form.workdir.trim() || undefined,
      sandbox_mode: form.sandboxMode,
      max_concurrency: Math.min(8, Math.max(1, Number(form.maxConcurrency) || 2)),
      timeout_sec: Math.max(10, Number(form.timeoutSec) || 120),
      allowed_dirs: splitCsv(form.allowedDirsText),
      env_allowlist: splitCsv(form.envAllowlistText),
    }
    try {
      if (form.editingId) {
        await updateAcpAgent(form.editingId, payload)
      } else {
        await createAcpAgent({ ...payload, enabled: true })
      }
      setModalOpen(false)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: t('agentMgr.savedToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setSaving(false)
    }
  }

  const handleQuickRegister = async (cli: DiscoveredCliDTO) => {
    if (daemonReadonly || registeringSlug) return
    setRegisteringSlug(cli.slug)
    try {
      await createAcpAgent({
        slug: cli.slug,
        name: cli.name || cli.slug,
        kind: cli.kind ?? 'headless_cli',
        command: cli.path || cli.command,
        args: cli.args ?? [],
        sandbox_mode: 'read_only',
        max_concurrency: 2,
        timeout_sec: 120,
        enabled: true,
      })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: t('agentMgr.savedToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setRegisteringSlug(null)
    }
  }

  const handleHealth = async (agent: AcpAgentDTO) => {
    setCheckingId(agent.id)
    try {
      const res = await checkAcpAgentHealth(agent.id)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({
        tone: res.ok ? 'success' : 'warning',
        title: `${agent.name} · ${res.ok ? t('agentMgr.healthy') : t('agentMgr.unhealthy')}${
          res.latency_ms !== undefined ? ` (${res.latency_ms}ms)` : ''
        }`,
        description: formatAgentHealthMessage(res, t),
      })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setCheckingId(null)
    }
  }

  const handleToggleEnabled = async (agent: AcpAgentDTO) => {
    if (daemonReadonly) return
    try {
      await updateAcpAgent(agent.id, { enabled: !agent.enabled })
      if (agent.enabled && quickTestAgentId === agent.id) setQuickTestAgentId(null)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const handleDelete = async (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id)
      return
    }
    try {
      await deleteAcpAgent(id)
      setConfirmDeleteId(null)
      if (quickTestAgentId === id) setQuickTestAgentId(null)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: t('agentMgr.deletedToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  return (
    <div data-testid="agent-manager-panel" className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-[var(--ink)]">{t('agentMgr.title')}</div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-2)]">{t('agentMgr.subtitle')}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => void agentsQuery.refetch()}>
            <RefreshCw className={`h-3 w-3 ${agentsQuery.isFetching ? 'animate-spin' : ''}`} />
            <span>{t('agentMgr.scanLocal')}</span>
          </Button>
          {!daemonReadonly && (
            <Button
              size="sm"
              variant="primary"
              data-testid="add-agent-btn"
              onClick={openCreateModal}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('agentMgr.addAgent')}</span>
            </Button>
          )}
        </div>
      </div>

      {discovered.length > 0 && (
        <div className="at-card at-bound p-4">
          <div className="mb-2.5 text-[11px] font-semibold text-[var(--ink)]">
            {t('agentMgr.discoveredTitle')}
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {discovered.map((cli) => (
              <div
                key={cli.slug}
                data-testid={`discovered-cli-${cli.slug}`}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-medium text-[var(--ink)]">
                    <HeadlessTermIcon size={13} className="shrink-0 text-[var(--ink-2)]" />
                    <span className="truncate">{cli.name || cli.slug}</span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--ink-3)]">
                    {cli.version ? `${cli.command} · ${cli.version}` : cli.command}
                  </div>
                </div>
                {!daemonReadonly && (
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={registeringSlug === cli.slug}
                    onClick={() => void handleQuickRegister(cli)}
                  >
                    {t('agentMgr.registerOneClick')}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {agentsQuery.isError ? (
          <EmptyState
            variant="error"
            testId="agent-manager-query-error"
            title={t('ai.dataUnavailable')}
            action={{ label: t('ai.retryData'), onClick: () => void agentsQuery.refetch() }}
          />
        ) : agents.length === 0 ? (
          <div className="at-card p-6 text-center text-xs text-[var(--ink-3)]">
            {t('agentMgr.empty')}
          </div>
        ) : (
          agents.map((agent) => (
            <AgentCardRow
              key={agent.id}
              agent={agent}
              isActive={activeAgentId === agent.id || activeAgentId === agent.slug}
              isQuickTesting={quickTestAgentId === agent.id}
              isChecking={checkingId === agent.id}
              confirmDelete={confirmDeleteId === agent.id}
              daemonReadonly={daemonReadonly}
              onToggleQuickTest={() =>
                setQuickTestAgentId((curr) => (curr === agent.id ? null : agent.id))
              }
              onCloseQuickTest={() => setQuickTestAgentId(null)}
              onSetDefault={() => setActiveAgentId(agent.id)}
              onHealth={() => void handleHealth(agent)}
              onToggleEnabled={() => void handleToggleEnabled(agent)}
              onEdit={() => openEditModal(agent)}
              onDelete={() => void handleDelete(agent.id)}
            />
          ))
        )}
      </div>

      <RemoteAcpPanel />

      <AgentEditModal
        open={modalOpen}
        form={form}
        saving={saving}
        remoteNodes={remoteNodes}
        remoteEngines={remoteEngines}
        remoteDataUnavailable={remoteDataUnavailable}
        permissionSupport={permissionSupport}
        onChange={setForm}
        onClose={() => setModalOpen(false)}
        onSubmit={(e) => void handleSave(e)}
      />
    </div>
  )
}
