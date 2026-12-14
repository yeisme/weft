import { ChevronDown, Shield } from 'lucide-react'
import type { AcpAgentKind, AcpSandboxMode } from '../../api/endpoints/acp'
import type { RemoteAcpNodeDTO, RemoteEngineDTO } from '../../api/endpoints/remoteAcp'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'

export interface AgentFormState {
  editingId: string | null
  name: string
  kind: AcpAgentKind
  command: string
  argsText: string
  remoteNodeId: string
  engineId: string
  sandboxMode: AcpSandboxMode
  workdir: string
  allowedDirsText: string
  envAllowlistText: string
  maxConcurrency: number
  timeoutSec: number
}

export const EMPTY_AGENT_FORM: AgentFormState = {
  editingId: null,
  name: '',
  kind: 'headless_cli',
  command: '',
  argsText: '',
  remoteNodeId: '',
  engineId: 'claude-acp',
  sandboxMode: 'read_only',
  workdir: '',
  allowedDirsText: '',
  envAllowlistText: '',
  maxConcurrency: 2,
  timeoutSec: 120,
}

interface AgentEditModalProps {
  open: boolean
  form: AgentFormState
  saving: boolean
  remoteNodes?: RemoteAcpNodeDTO[]
  remoteEngines?: RemoteEngineDTO[]
  remoteDataUnavailable?: boolean
  onChange: (updater: (prev: AgentFormState) => AgentFormState) => void
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
}

export function AgentEditModal({
  open,
  form,
  saving,
  remoteNodes = [],
  remoteEngines = [],
  remoteDataUnavailable = false,
  onChange,
  onClose,
  onSubmit,
}: AgentEditModalProps) {
  const { t } = useI18n()
  const eligibleEngines = remoteEngines.filter((e) => !e.local_only_non_route)
  const onlineNodes = remoteNodes.filter((n) => n.state === 'online')

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={form.editingId ? t('agentMgr.editAgent') : t('agentMgr.addAgent')}
      widthClass="max-w-md"
    >
      <form onSubmit={onSubmit} className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('agentMgr.fieldName')}
          </label>
          <input
            required
            value={form.name}
            onChange={(e) => onChange((f) => ({ ...f, name: e.target.value }))}
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 text-xs focus:border-[var(--line-strong)] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
              {t('agentMgr.fieldKind')}
            </label>
            <CustomSelect
              value={form.kind}
              onChange={(v) => onChange((f) => ({ ...f, kind: v as AcpAgentKind }))}
              ariaLabel={t('agentMgr.fieldKind')}
              className="w-full"
              options={[
                { value: 'acp_stdio', label: t('agentMgr.kindAcpStdio') },
                { value: 'acp_remote', label: t('agentMgr.kindAcpRemote') },
                { value: 'headless_cli', label: t('agentMgr.kindHeadlessCli') },
                { value: 'byok', label: t('agentMgr.kindByok') },
              ]}
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
              {t('agentMgr.fieldSandbox')}
            </label>
            <CustomSelect
              value={form.sandboxMode}
              onChange={(v) => onChange((f) => ({ ...f, sandboxMode: v as AcpSandboxMode }))}
              ariaLabel={t('agentMgr.fieldSandbox')}
              className="w-full"
              options={[
                { value: 'read_only', label: t('agentMgr.sandboxReadOnly') },
                { value: 'confirm_all', label: t('agentMgr.sandboxConfirmAll') },
                { value: 'workspace_write', label: t('agentMgr.sandboxWorkspaceWrite') },
              ]}
            />
          </div>
        </div>

        {form.kind === 'acp_remote' ? (
          <div className="space-y-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                  {t('remoteAcp.selectNode')}
                </label>
                <CustomSelect
                  value={form.remoteNodeId || onlineNodes[0]?.id || ''}
                  onChange={(v) => onChange((f) => ({ ...f, remoteNodeId: v }))}
                  ariaLabel={t('remoteAcp.selectNode')}
                  className="w-full"
                  options={
                    onlineNodes.length > 0
                      ? onlineNodes.map((n) => ({ value: n.id, label: n.name }))
                      : [{ value: '', label: t('remoteAcp.noOnlineNodes') }]
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                  {t('remoteAcp.selectEngine')}
                </label>
                <CustomSelect
                  value={form.engineId}
                  onChange={(v) => onChange((f) => ({ ...f, engineId: v }))}
                  ariaLabel={t('remoteAcp.selectEngine')}
                  className="w-full"
                  options={eligibleEngines.map((e) => ({ value: e.id, label: e.name || e.id }))}
                />
              </div>
            </div>
            {remoteDataUnavailable && (
              <div
                data-testid="agent-edit-remote-data-error"
                role="status"
                className="text-[10px] text-[var(--danger)]"
              >
                {t('ai.dataUnavailable')}
              </div>
            )}
            <p className="text-[10px] text-[var(--ink-3)]">{t('remoteAcp.agyBlockedHint')}</p>
          </div>
        ) : form.kind !== 'byok' ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                {t('agentMgr.fieldCommand')}
              </label>
              <input
                value={form.command}
                onChange={(e) => onChange((f) => ({ ...f, command: e.target.value }))}
                placeholder="claude"
                className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                {t('agentMgr.fieldArgs')}
              </label>
              <input
                value={form.argsText}
                onChange={(e) => onChange((f) => ({ ...f, argsText: e.target.value }))}
                placeholder="-p --output-format stream-json"
                className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
          </div>
        ) : null}

        {/* Collapsible Advanced Security Section */}
        <details className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2">
          <summary className="flex items-center justify-between text-[11px] font-medium text-[var(--ink-2)] cursor-pointer">
            <span className="inline-flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              <span>{t('agentMgr.advancedSecurity')}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-3)]" />
          </summary>
          <div className="mt-2.5 space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                {t('agentMgr.fieldWorkdir')}
              </label>
              <input
                value={form.workdir}
                onChange={(e) => onChange((f) => ({ ...f, workdir: e.target.value }))}
                className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 font-mono text-[11px] focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                {t('agentMgr.fieldAllowedDirs')}
              </label>
              <input
                value={form.allowedDirsText}
                onChange={(e) => onChange((f) => ({ ...f, allowedDirsText: e.target.value }))}
                className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 font-mono text-[11px] focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                {t('agentMgr.fieldEnvAllowlist')}
              </label>
              <input
                value={form.envAllowlistText}
                onChange={(e) => onChange((f) => ({ ...f, envAllowlistText: e.target.value }))}
                placeholder="OPENAI_API_KEY, ANTHROPIC_API_KEY"
                className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 font-mono text-[11px] focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                  {t('agentMgr.fieldConcurrency')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={form.maxConcurrency}
                  onChange={(e) =>
                    onChange((f) => ({ ...f, maxConcurrency: Number(e.target.value) || 2 }))
                  }
                  className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 font-mono text-[11px] tabular-nums focus:border-[var(--line-strong)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                  {t('agentMgr.fieldTimeout')}
                </label>
                <input
                  type="number"
                  min={10}
                  max={900}
                  value={form.timeoutSec}
                  onChange={(e) =>
                    onChange((f) => ({ ...f, timeoutSec: Number(e.target.value) || 120 }))
                  }
                  className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 font-mono text-[11px] tabular-nums focus:border-[var(--line-strong)] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </details>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={
              saving ||
              (form.kind === 'acp_remote' &&
                (remoteDataUnavailable || onlineNodes.length === 0 || eligibleEngines.length === 0))
            }
          >
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
