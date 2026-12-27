import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Check, Pencil, Play, RefreshCw, Trash2 } from 'lucide-react'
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
import { Part } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { SettingsSection } from '../settings/SettingsSection'
import { AgentCardRow } from './AgentCardRow'
import { AgentEditModal, EMPTY_AGENT_FORM, type AgentFormState } from './AgentEditModal'
import { formatAgentHealthMessage } from './agentLabels'
import { supportsModel } from './agentTarget'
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
  const [deleting, setDeleting] = useState<AcpAgentDTO | null>(null)
  const menu = useContextMenu<AcpAgentDTO>()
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
    setDeleting(null)
    try {
      await deleteAcpAgent(id)
      if (quickTestAgentId === id) setQuickTestAgentId(null)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: t('agentMgr.deletedToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const zh = locale === 'zh-CN'
  const chosen = menu.menu.data
  const isActive = (agent: AcpAgentDTO) => activeAgentId === agent.id || activeAgentId === agent.slug

  return (
    <SettingsSection id="agents"
      main={daemonReadonly ? undefined : { label: t('agentMgr.addAgent'), onClick: openCreateModal, testId: 'add-agent-btn' }}
      actions={<button type="button" className="weft-tool" onClick={() => void agentsQuery.refetch()}><RefreshCw size={15} className={agentsQuery.isFetching ? 'motion-safe:animate-spin' : ''} /><span>{t('agentMgr.scanLocal')}</span></button>}>
      <div data-testid="agent-manager-panel">
        <Part name={zh ? '在用的' : 'In use'} count={agents.length || undefined}>
          {agentsQuery.isError ? (
            <EmptyState variant="error" testId="agent-manager-query-error" title={t('ai.dataUnavailable')} action={{ label: t('ai.retryData'), onClick: () => void agentsQuery.refetch() }} />
          ) : agents.length === 0 ? <p className="weft-part-none">{t('agentMgr.empty')}</p> : agents.map((agent) => (
            <AgentCardRow key={agent.id} agent={agent} isActive={isActive(agent)} isQuickTesting={quickTestAgentId === agent.id} isChecking={checkingId === agent.id} daemonReadonly={daemonReadonly}
              onToggleQuickTest={() => setQuickTestAgentId((now) => (now === agent.id ? null : agent.id))} onCloseQuickTest={() => setQuickTestAgentId(null)}
              onToggleEnabled={() => void handleToggleEnabled(agent)} onEdit={() => openEditModal(agent)} onMenu={(at) => menu.openAt(at.x, at.y, agent)} />
          ))}
        </Part>

        {discovered.length > 0 && (
          <Part name={t('agentMgr.discoveredTitle')} count={discovered.length} note={zh ? '在这台电脑上找到的命令行工具。' : 'Command-line tools found on this computer.'}>
            {discovered.map((cli) => (
              <div key={cli.slug} className="weft-line" data-tall="" data-still="" data-testid={`discovered-cli-${cli.slug}`}>
                <span className="weft-line-sign"><HeadlessTermIcon size={17} /></span>
                <div className="weft-line-words"><b>{cli.name || cli.slug}</b><small>{cli.version ? `${cli.command} · ${cli.version}` : cli.command}</small></div>
                {!daemonReadonly && <Button size="sm" disabled={registeringSlug === cli.slug} onClick={() => void handleQuickRegister(cli)}>{t('agentMgr.registerOneClick')}</Button>}
              </div>
            ))}
          </Part>
        )}

        <RemoteAcpPanel />
      </div>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.name} testId="agent-menu" items={chosen ? [
        ...(chosen.enabled ? [{ id: 'try', label: t('agentMgr.quickTest'), icon: <Play size={16} />, onSelect: () => setQuickTestAgentId(chosen.id) }] : []),
        ...(daemonReadonly ? [] : [{ id: 'edit', label: t('common.edit'), icon: <Pencil size={16} />, onSelect: () => openEditModal(chosen) }]),
        { id: 'default', label: t('agentMgr.setDefault'), icon: <Check size={16} />, checked: isActive(chosen), disabled: !chosen.enabled, onSelect: () => setActiveAgentId(chosen.id) },
        { id: 'health', label: t('agentMgr.healthCheck'), icon: <Activity size={16} />, onSelect: () => void handleHealth(chosen) },
        ...(daemonReadonly || chosen.builtin ? [] : [{ id: 'line', divider: true }, { id: 'delete', label: t('common.delete'), icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(chosen) }]),
      ] : []} />
      {deleting && (
        <Question testId="agent-delete" title={zh ? `删除「${deleting.name}」？` : `Delete “${deleting.name}”?`} yes={t('common.delete')} onNo={() => setDeleting(null)} onYes={() => void handleDelete(deleting.id)}
          body={zh ? '它的设置会删掉，聊过的内容还在。' : 'Its settings are deleted. Your conversations stay.'} />
      )}
      <AgentEditModal open={modalOpen} form={form} saving={saving} remoteNodes={remoteNodes} remoteEngines={remoteEngines} remoteDataUnavailable={remoteDataUnavailable} permissionSupport={permissionSupport}
        onChange={setForm} onClose={() => setModalOpen(false)} onSubmit={(e) => void handleSave(e)} />
    </SettingsSection>
  )
}
