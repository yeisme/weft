import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  Server,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react'
import {
  createAgentProvider,
  deleteAgentProvider,
  testAgentProvider,
  updateAgentProvider,
} from '../../api/endpoints/agents'
import type { AgentProviderDTO, AgentProviderKind } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildExternalMcpHandoffPrompt } from './agentContext'

interface AgentProvidersTabProps {
  providers: AgentProviderDTO[]
  writeDisabled: boolean
  onOpenMcpHub: () => void
}

const PROVIDER_KIND_OPTIONS: CustomSelectOption[] = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openai_compatible', label: 'OpenAI-Compatible (Ollama / DeepSeek / OneAPI)' },
]

export function AgentProvidersTab({
  providers,
  writeDisabled,
  onOpenMcpHub,
}: AgentProvidersTabProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<AgentProviderKind>('openai_compatible')
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:11434/v1')
  const [defaultModel, setDefaultModel] = useState('qwen2.5:14b')
  const [apiKey, setApiKey] = useState('')
  const [isDefault, setIsDefault] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<
    Record<string, { ok: boolean; latency_ms: number; message: string }>
  >({})
  const [error, setError] = useState('')

  const openAdd = () => {
    setEditingId('new')
    setName('')
    setKind('openai_compatible')
    setBaseUrl('http://127.0.0.1:11434/v1')
    setDefaultModel('qwen2.5:14b')
    setApiKey('')
    setIsDefault(providers.length === 0)
    setError('')
  }

  const openEdit = (prov: AgentProviderDTO) => {
    setEditingId(prov.id)
    setName(prov.name)
    setKind((prov.kind as AgentProviderKind) || 'openai_compatible')
    setBaseUrl(prov.base_url ?? '')
    setDefaultModel(prov.default_model)
    setApiKey('')
    setIsDefault(prov.is_default)
    setError('')
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (writeDisabled || saving || !name.trim() || !defaultModel.trim()) return
    setSaving(true)
    setError('')
    try {
      if (editingId === 'new') {
        await createAgentProvider({
          name: name.trim(),
          kind,
          base_url: baseUrl.trim() || undefined,
          default_model: defaultModel.trim(),
          api_key: apiKey.trim() || undefined,
          is_default: isDefault,
        })
      } else if (editingId) {
        await updateAgentProvider(editingId, {
          name: name.trim(),
          kind,
          base_url: baseUrl.trim() || undefined,
          default_model: defaultModel.trim(),
          api_key: apiKey.trim() || undefined,
          is_default: isDefault,
        })
      }
      void qc.invalidateQueries({ queryKey: queryKeys.agentProviders })
      pushToast({ tone: 'success', title: t('agent.providerSavedToast') })
      setEditingId(null)
      setApiKey('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async (providerId: string) => {
    if (testingId) return
    setTestingId(providerId)
    try {
      const res = await testAgentProvider(providerId)
      setTestResult((prev) => ({ ...prev, [providerId]: res }))
    } catch (err) {
      setTestResult((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          latency_ms: 0,
          message: err instanceof Error ? err.message : String(err),
        },
      }))
    } finally {
      setTestingId(null)
    }
  }

  const handleDelete = async (providerId: string) => {
    if (writeDisabled) return
    try {
      await deleteAgentProvider(providerId)
      void qc.invalidateQueries({ queryKey: queryKeys.agentProviders })
      pushToast({ tone: 'info', title: t('agent.providerDeletedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleCopyExternal = async () => {
    await host.copyText(
      buildExternalMcpHandoffPrompt({
        agentName: 'Weft External MCP Agent',
        contextKind: 'studio',
        contextRef: 'mcp',
        userPrompt: 'Connect to Weft Studio via MCP 2.0 to read drama/templates/vault.',
      }),
    )
    pushToast({ tone: 'success', title: t('agent.copiedExternalMcp') })
  }

  return (
    <div data-testid="agent-providers-tab" className="space-y-4 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[var(--text-primary)]">
          BYOK Providers ({providers.length})
        </span>
        {!writeDisabled && (
          <Button
            variant="primary"
            size="xs"
            data-testid="provider-add-btn"
            onClick={openAdd}
          >
            <Plus className="h-3 w-3" />
            <span>{t('agent.addProvider')}</span>
          </Button>
        )}
      </div>

      {editingId && (
        <form
          data-testid="provider-editor-form"
          onSubmit={(e) => void handleSave(e)}
          className="space-y-2.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3.5"
        >
          <CustomSelect
            variant="well"
            value={kind}
            options={PROVIDER_KIND_OPTIONS}
            ariaLabel={t('agent.providerKind')}
            onChange={(val) => setKind(val as AgentProviderKind)}
            className="w-full"
          />
          <input
            value={name}
            data-testid="provider-name-input"
            onChange={(e) => setName(e.target.value)}
            placeholder={t('agent.providerName')}
            className="weft-well h-9 w-full rounded-xl px-3 text-xs"
          />
          <input
            value={defaultModel}
            data-testid="provider-model-input"
            onChange={(e) => setDefaultModel(e.target.value)}
            placeholder={t('agent.providerModel')}
            className="weft-well h-9 w-full rounded-xl px-3 font-mono text-[11px]"
          />
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder={t('agent.providerBaseUrl')}
            className="weft-well h-9 w-full rounded-xl px-3 font-mono text-[11px]"
          />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={t('agent.providerApiKey')}
            className="weft-well h-9 w-full rounded-xl px-3 font-mono text-[11px]"
          />
          <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
            />
            <span>{t('agent.providerDefault')}</span>
          </label>
          {error && (
            <p className="rounded-xl bg-[var(--danger-bg)] px-3 py-1.5 text-[11px] text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="xs" onClick={() => setEditingId(null)}>
              {t('library.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="xs"
              data-testid="provider-save-btn"
              disabled={saving || !name.trim() || !defaultModel.trim()}
            >
              {saving && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>{t('designer.save')}</span>
            </Button>
          </div>
        </form>
      )}

      {providers.length === 0 ? (
        <div className="space-y-2 rounded-2xl border border-[var(--amber-border)] bg-[var(--amber-bg)]/55 p-3.5 text-[11px] text-[var(--amber)]">
          <p className="leading-relaxed">{t('agent.offlineNotice')}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {providers.map((prov) => {
            const diag = testResult[prov.id]
            return (
              <div
                key={prov.id}
                data-testid={`provider-card-${prov.id}`}
                className="space-y-2 rounded-2xl bg-[var(--bg-well)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[var(--text-primary)]">{prov.name}</span>
                      <Badge tone="neutral" className="font-mono text-[9px] uppercase">
                        {prov.kind}
                      </Badge>
                      {prov.is_default && <Badge tone="amber">{t('agent.providerDefault')}</Badge>}
                    </div>
                    <div className="truncate font-mono text-[10.5px] text-[var(--text-secondary)]">
                      {prov.default_model}
                      {prov.base_url ? ` · ${prov.base_url}` : ''}
                    </div>
                    <div className="inline-flex items-center gap-1 text-[10px]">
                      {prov.has_api_key ? (
                        <span className="inline-flex items-center gap-1 text-[var(--emerald)]">
                          <ShieldCheck className="h-3 w-3" />
                          {t('agent.providerHasKey')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                          <KeyRound className="h-3 w-3" />
                          {t('agent.providerNoKey')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      data-testid={`provider-test-btn-${prov.id}`}
                      disabled={testingId === prov.id}
                      onClick={() => void handleTest(prov.id)}
                    >
                      {testingId === prov.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Wifi className="h-3 w-3" />
                      )}
                      <span>{t('agent.testConnection')}</span>
                    </Button>
                    {!writeDisabled && (
                      <>
                        <Button variant="ghost" size="xs" onClick={() => openEdit(prov)}>
                          {t('library.edit')}
                        </Button>
                        <button
                          type="button"
                          aria-label={t('library.delete')}
                          onClick={() => void handleDelete(prov.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {diag && (
                  <div
                    data-testid={`provider-test-result-${prov.id}`}
                    className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[10.5px] ${
                      diag.ok
                        ? 'bg-[var(--emerald-bg)] text-[var(--emerald)]'
                        : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {diag.message} ({diag.latency_ms}ms)
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* External MCP Handoff & MCP Hub Footer */}
      <div className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-3.5">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="xs" onClick={() => void handleCopyExternal()}>
            <Copy className="h-3 w-3" />
            <span>{t('agent.copyForExternalMcp')}</span>
          </Button>
          <Button
            variant="secondary"
            size="xs"
            data-testid="providers-open-mcp-hub-btn"
            onClick={onOpenMcpHub}
          >
            <Server className="h-3 w-3" />
            <span>{t('agent.openMcpHub')}</span>
          </Button>
        </div>
      </div>
    </div>
  )
}
