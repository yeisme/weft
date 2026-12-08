import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pencil, Plus, RefreshCw, Trash2, Zap } from 'lucide-react'
import {
  acpQueryKeys,
  checkAcpAgentHealth,
  createAcpAgent,
  deleteAcpAgent,
  listAcpAgents,
  updateAcpAgent,
  type AcpAgentDTO,
  type AcpAgentKind,
  type DiscoveredCliDTO,
} from '../../api/endpoints/acp'
import { AcpNodeIcon, HeadlessTermIcon, WeftMarkIcon } from '../../components/icons/WeftIcons'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { AgentEditModal, EMPTY_AGENT_FORM, type AgentFormState } from './AgentEditModal'
import {
  agentStatusDotClass,
  formatAgentHealthMessage,
  formatAgentKind,
  formatAgentStatus,
  formatSandboxMode,
} from './agentLabels'

function splitCsv(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function splitArgs(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

export function AgentManagerPanel() {
  const { t } = useI18n()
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

  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    staleTime: 15_000,
    retry: false,
  })

  const agents = agentsQuery.data?.items ?? []
  const discovered = (agentsQuery.data?.discovered ?? []).filter(
    (d) => d.available && !d.registered && !agents.some((a) => a.slug === d.slug),
  )

  const openCreateModal = () => {
    setForm(EMPTY_AGENT_FORM)
    setModalOpen(true)
  }

  const openEditModal = (agent: AcpAgentDTO) => {
    setForm({
      editingId: agent.id,
      name: agent.name,
      kind: agent.kind,
      command: agent.command || '',
      argsText: (agent.args ?? []).join(' '),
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
    if (!form.name.trim() || daemonReadonly || saving) return
    setSaving(true)
    const payload = {
      name: form.name.trim(),
      kind: form.kind,
      command: form.command.trim(),
      args: splitArgs(form.argsText),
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
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setCheckingId(null)
    }
  }

  const handleToggleEnabled = async (agent: AcpAgentDTO) => {
    if (daemonReadonly) return
    try {
      await updateAcpAgent(agent.id, { enabled: !agent.enabled })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: t('agentMgr.deletedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const renderKindIcon = (kind: AcpAgentKind) => {
    if (kind === 'acp_stdio') return <AcpNodeIcon size={14} className="text-[var(--ink-2)]" />
    if (kind === 'headless_cli') return <HeadlessTermIcon size={14} className="text-[var(--ink-2)]" />
    return <WeftMarkIcon size={14} className="text-[var(--ink-2)]" />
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
            <Button size="sm" variant="primary" data-testid="add-agent-btn" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              <span>{t('agentMgr.addAgent')}</span>
            </Button>
          )}
        </div>
      </div>

      {discovered.length > 0 && (
        <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-3.5">
          <div className="mb-2 text-[11px] font-semibold text-[var(--ink)]">
            {t('agentMgr.discoveredTitle')}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {discovered.map((cli) => (
              <div
                key={cli.slug}
                data-testid={`discovered-cli-${cli.slug}`}
                className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2"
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

      <div className="divide-y divide-[var(--line)] rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)]">
        {agents.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--ink-3)]">{t('agentMgr.empty')}</div>
        ) : (
          agents.map((agent) => {
            const isActive = activeAgentId === agent.id || activeAgentId === agent.slug
            return (
              <div
                key={agent.id}
                data-testid={`agent-card-${agent.slug}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      title={formatAgentStatus(agent.status, t)}
                      className={`h-[7px] w-[7px] shrink-0 rounded-full ${agentStatusDotClass(
                        agent.status,
                        agent.enabled,
                      )}`}
                    />
                    {renderKindIcon(agent.kind)}
                    <span className="truncate font-semibold text-[var(--ink)]">{agent.name}</span>
                    <Badge tone="neutral">{formatAgentKind(agent.kind, t)}</Badge>
                    {isActive && <Badge tone="signal">{t('agentMgr.defaultActive')}</Badge>}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[var(--ink-2)]">
                    {t('agentMgr.metaLine', {
                      sandbox: formatSandboxMode(agent.sandbox_mode, t),
                      concurrency: agent.max_concurrency,
                      timeout: agent.timeout_sec,
                    })}
                    {agent.command ? ` · ${agent.command}` : ''}
                  </div>
                  {agent.last_error && (
                    <div className="mt-1 truncate text-[11px] text-[var(--danger)]">
                      {agent.last_error}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {agent.enabled && !isActive && (
                    <Button size="xs" variant="ghost" onClick={() => setActiveAgentId(agent.id)}>
                      <Check className="h-3 w-3" />
                      <span>{t('agentMgr.setDefault')}</span>
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={checkingId === agent.id}
                    onClick={() => void handleHealth(agent)}
                  >
                    <Zap className="h-3 w-3" />
                    <span>{t('agentMgr.healthCheck')}</span>
                  </Button>
                  {!daemonReadonly && (
                    <>
                      <Button
                        size="xs"
                        variant={agent.enabled ? 'secondary' : 'primary'}
                        onClick={() => void handleToggleEnabled(agent)}
                      >
                        {agent.enabled ? t('agentMgr.disable') : t('agentMgr.enable')}
                      </Button>
                      <button
                        type="button"
                        aria-label={t('common.edit')}
                        onClick={() => openEditModal(agent)}
                        className="rounded-[5px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {!agent.builtin && (
                        <button
                          type="button"
                          aria-label={
                            confirmDeleteId === agent.id
                              ? t('common.confirmDelete')
                              : t('common.delete')
                          }
                          title={
                            confirmDeleteId === agent.id
                              ? t('common.confirmDelete')
                              : t('common.delete')
                          }
                          onClick={() => void handleDelete(agent.id)}
                          className={`rounded-[5px] p-1 cursor-pointer ${
                            confirmDeleteId === agent.id
                              ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                              : 'text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      <AgentEditModal
        open={modalOpen}
        form={form}
        saving={saving}
        onChange={setForm}
        onClose={() => setModalOpen(false)}
        onSubmit={(e) => void handleSave(e)}
      />
    </div>
  )
}
