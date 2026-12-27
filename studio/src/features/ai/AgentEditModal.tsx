import { AgentModelField, ProviderFields } from './ModelSelect'
import { supportsModel } from './agentTarget'
import { Shield } from 'lucide-react'
import type { AcpAgentKind, AcpPermissionSupport, AcpSandboxMode } from '../../api/endpoints/acp'
import type { RemoteAcpNodeDTO, RemoteEngineDTO } from '../../api/endpoints/remoteAcp'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Disclosure } from '../../components/ui/Disclosure'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { permissionNoteKey } from './agentLabels'

export interface AgentFormState {
  editingId: string | null
  name: string
  kind: AcpAgentKind
  command: string
  argsText: string
  model: string
  providerId: string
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
  model: '',
  providerId: '',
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
  /** The daemon's verdict on the saved agent, when the form still describes it. */
  permissionSupport?: AcpPermissionSupport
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
  permissionSupport,
  onChange,
  onClose,
  onSubmit,
}: AgentEditModalProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const eligibleEngines = remoteEngines.filter((e) => !e.local_only_non_route)
  const onlineNodes = remoteNodes.filter((n) => n.state === 'online')
  const noteKey = permissionNoteKey(permissionSupport)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={form.editingId ? t('agentMgr.editAgent') : t('agentMgr.addAgent')}
      widthClass="max-w-md"
    >
      <form onSubmit={onSubmit} className="space-y-3 text-xs">
        <div>
          <label className="mb-1.5 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('agentMgr.fieldName')}
          </label>
          <Input
            required
            value={form.name}
            onChange={(e) => onChange((f) => ({ ...f, name: e.target.value }))}
          />
        </div>

        {/* One row each: the longest permission choice and its note do not fit half of this dialog. */}
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
              {t('agentMgr.fieldKind')}
            </label>
            <CustomSelect
              value={form.kind}
              onChange={(v) => onChange((f) => ({ ...f, kind: v as AcpAgentKind, model: '', providerId: '' }))}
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
            {noteKey && <p className="mt-1 text-[10px] leading-snug text-[var(--ink-2)]">{t(noteKey)}</p>}
          </div>
        </div>

        {form.kind === 'acp_remote' ? (
          <div className="space-y-2 rounded-[var(--radius-control)] bg-[var(--bg-well)] p-2.5">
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
              <label className="mb-1.5 block text-[11px] font-medium text-[var(--ink-2)]">
                {t('agentMgr.fieldCommand')}
              </label>
              <Input
                mono
                value={form.command}
                onChange={(e) => onChange((f) => ({ ...f, command: e.target.value }))}
                placeholder="claude"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-[var(--ink-2)]">
                {zh ? '附加参数（JSON 字符串数组）' : 'Arguments (JSON string array)'}
              </label>
              <Input
                mono
                value={form.argsText}
                onChange={(e) => onChange((f) => ({ ...f, argsText: e.target.value }))}
                aria-label={zh ? '附加参数' : 'Arguments'}
                placeholder={'["-p","my prompt"]'}
              />
            </div>
          </div>
        ) : null}

        {form.kind === 'byok' ? (
          <ProviderFields providerId={form.providerId} model={form.model}
            onChange={(providerId, model) => onChange(f => ({ ...f, providerId, model }))} />
        ) : supportsModel(form.kind, form.command) ? (
          <AgentModelField agent={{ id: form.editingId ?? '', kind: form.kind, command: form.command }}
            model={form.model} onChange={model => onChange(f => ({ ...f, model }))} />
        ) : null}

        {/* Collapsible Advanced Security Section */}
        <Disclosure
          variant="line"
          icon={<Shield className="h-3.5 w-3.5" />}
          label={t('agentMgr.advancedSecurity')}
        >
          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                {t('agentMgr.fieldWorkdir')}
              </label>
              <Input
                size="sm"
                mono
                value={form.workdir}
                onChange={(e) => onChange((f) => ({ ...f, workdir: e.target.value }))}
              />
              {/* Only agents Weft starts on this machine get a folder of their own. */}
              {(form.kind === 'headless_cli' || form.kind === 'acp_stdio') && (
                <p className="mt-1 text-[10px] leading-snug text-[var(--ink-2)]">{t('agentMgr.workdirHint')}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                {t('agentMgr.fieldAllowedDirs')}
              </label>
              <Input
                size="sm"
                mono
                value={form.allowedDirsText}
                onChange={(e) => onChange((f) => ({ ...f, allowedDirsText: e.target.value }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                {t('agentMgr.fieldEnvAllowlist')}
              </label>
              <Input
                size="sm"
                mono
                value={form.envAllowlistText}
                onChange={(e) => onChange((f) => ({ ...f, envAllowlistText: e.target.value }))}
                placeholder="OPENAI_API_KEY, ANTHROPIC_API_KEY"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                  {t('agentMgr.fieldConcurrency')}
                </label>
                <Input
                  size="sm"
                  mono
                  type="number"
                  min={1}
                  max={8}
                  value={form.maxConcurrency}
                  onChange={(e) =>
                    onChange((f) => ({ ...f, maxConcurrency: Number(e.target.value) || 2 }))
                  }
                  className="tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--ink-2)]">
                  {t('agentMgr.fieldTimeout')}
                </label>
                <Input
                  size="sm"
                  mono
                  type="number"
                  min={10}
                  max={900}
                  value={form.timeoutSec}
                  onChange={(e) =>
                    onChange((f) => ({ ...f, timeoutSec: Number(e.target.value) || 120 }))
                  }
                  className="tabular-nums"
                />
              </div>
            </div>
          </div>
        </Disclosure>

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
