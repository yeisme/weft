import { ProviderModelField } from './ModelSelect'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, KeyRound, Plus, Trash2, Zap } from 'lucide-react'
import {
  createProvider,
  deleteProvider,
  listProviders,
  testProvider,
  updateProvider,
} from '../../api/endpoints/ai'
import type { AgentProviderKind } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input, PasswordInput } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

export function ProvidersPanel() {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [name, setName] = useState('')
  const [kind, setKind] = useState<AgentProviderKind>('openai')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [editingId, setEditingId] = useState('')
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({})

  const providersQuery = useQuery({
    queryKey: queryKeys.providers,
    queryFn: ({ signal }) => listProviders(signal),
  })

  const providers = providersQuery.data?.items ?? []

  const editing = providers.find(p => p.id === editingId)
  const needsNewKey = editing?.has_api_key && editing.base_url !== baseUrl.trim() && !apiKey.trim()

  const showProviderError = () =>
    pushToast({ tone: 'error', title: t('ai.providerActionError') })

  const formatKind = (k: AgentProviderKind) => {
    switch (k) {
      case 'openai':
        return t('ai.providerKindOpenai')
      case 'anthropic':
        return t('ai.providerKindAnthropic')
      case 'gemini':
        return t('ai.providerKindGemini')
      default:
        return t('ai.providerKindCompat')
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || daemonReadonly || needsNewKey || !model.trim()) return
    try {
      const payload = {
        name: name.trim(),
        kind,
        base_url: baseUrl.trim() || undefined,
        default_model: model.trim() || undefined,
        api_key: apiKey.trim() || undefined,
      }
      if (editingId) {
        await updateProvider(editingId, { ...payload, base_url: baseUrl.trim(), default_model: model.trim() })
        setTestResults({})
        qc.removeQueries({ queryKey: ['providerModels', editingId] })
        setEditingId('')
      } else {
        await createProvider({ ...payload, is_default: providers.length === 0 })
      }
      setName('')
      setBaseUrl('')
      setModel('')
      setApiKey('')
      void qc.invalidateQueries({ queryKey: queryKeys.providers })
      pushToast({ tone: 'success', title: t('common.saved') })
    } catch {
      showProviderError()
    }
  }

  const handleTest = async (id: string) => {
    setTestingId(id)
    try {
      const res = await testProvider(id)
      setTestResults((prev) => ({ ...prev, [id]: { ok: res.ok, message: res.message || (res.ok ? t('ai.providerTestOk', { ms: res.latency_ms }) : t('ai.providerTestFailedHint')) } }))
      pushToast({
        tone: res.ok ? 'success' : 'warning',
        title: res.ok
          ? t('ai.providerTestOk', { ms: res.latency_ms })
          : t('ai.providerTestFail', { ms: res.latency_ms }),
        description: res.ok ? undefined : (res.message || t('ai.providerTestFailedHint')),
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : t('ai.providerActionError')
      setTestResults((prev) => ({ ...prev, [id]: { ok: false, message } }))
      pushToast({ tone: 'error', title: t('ai.providerActionError'), description: message })
    } finally {
      setTestingId(null)
    }
  }

  return (
    <div className="l8-ai-module space-y-5">
      {!daemonReadonly && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="space-y-2.5 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 text-xs"
        >
          <div className="font-semibold text-[var(--ink)]">{editingId ? t('common.edit') : t('ai.providerAdd')}</div>
          <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2">
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('ai.providerName')}
            />
            <CustomSelect
              value={kind}
              onChange={(v) => setKind(v as AgentProviderKind)}
              ariaLabel={t('ai.providerKind')}
              className="w-full"
              options={[
                { value: 'openai', label: t('ai.providerKindOpenai') },
                { value: 'anthropic', label: t('ai.providerKindAnthropic') },
                { value: 'gemini', label: t('ai.providerKindGemini') },
                { value: 'openai_compatible', label: t('ai.providerKindCompat') },
              ]}
            />
            <div className="sm:col-span-2">
              <ProviderModelField
                saved={editing && editing.base_url === baseUrl.trim() && editing.kind === kind && !apiKey.trim() ? editing : undefined}
                kind={kind} baseUrl={baseUrl} apiKey={apiKey} model={model} onChange={setModel} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Input
              mono
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={t('ai.providerBaseUrl')}
            />
            <PasswordInput
              mono
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={t('ai.providerApiKey')}
            />
          </div>
          {needsNewKey && <p role="status" className="text-[var(--ink-2)]">
            {locale === 'zh-CN' ? '地址已变更，请为新地址重新输入密钥。' : 'Enter a key for the new endpoint.'}
          </p>}
          <div className="flex justify-end gap-2">
            {editingId && <Button onClick={() => {
              setEditingId(''); setName(''); setBaseUrl(''); setModel(''); setApiKey('')
            }}>{t('common.cancel')}</Button>}
            <Button type="submit" variant="primary" disabled={needsNewKey || !model.trim()}
              title={!model.trim() ? (locale === 'zh-CN' ? '保存前请先选择模型。' : 'Choose a model before saving.') : undefined}>
              <Plus className="h-3.5 w-3.5" />
              <span>{editingId ? t('common.save') : t('ai.providerAdd')}</span>
            </Button>
          </div>
        </form>
      )}

      <div className="l8-ai-ledger divide-y divide-[var(--line)] overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
        {providersQuery.isError ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-[var(--danger)]">
            <span>{t('ai.providerLoadError')}</span>
            <Button size="xs" variant="secondary" onClick={() => void providersQuery.refetch()}>
              {t('monetize.retry')}
            </Button>
          </div>
        ) : providersQuery.isPending ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--ink-3)]" aria-busy="true">
            {t('common.loading')}
          </div>
        ) : providers.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--ink-3)]">{t('ai.providerEmpty')}</div>
        ) : (
          providers.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--ink)]">{p.name}</span>
                  <Badge tone="neutral">{formatKind(p.kind)}</Badge>
                  {p.is_default && <Badge tone="signal">{t('ai.providerDefault')}</Badge>}
                  <Badge tone={p.has_api_key ? 'ok' : 'neutral'}>
                    <KeyRound className="h-2.5 w-2.5" />
                    {p.has_api_key ? t('ai.providerKeySaved') : t('ai.providerKeyUnset')}
                  </Badge>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-3)]">
                  {p.default_model || t('ai.providerDefault')} {p.base_url ? `· ${p.base_url}` : ''}
                </div>
              </div>

              {testResults[p.id] && <div role="status" className={testResults[p.id].ok ? 'w-full text-[var(--ok)]' : 'w-full text-[var(--danger)]'}>{testResults[p.id].message}</div>}
              {!daemonReadonly && (
                <div className="flex items-center gap-1.5">
                  <Button size="xs" variant="ghost" onClick={() => {
                    setEditingId(p.id); setName(p.name); setKind(p.kind); setModel(p.default_model ?? '')
                    setBaseUrl(p.base_url ?? ''); setApiKey('')
                  }}>{t('common.edit')}</Button>
                  {!p.is_default && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        void updateProvider(p.id, { is_default: true })
                          .then(() => qc.invalidateQueries({ queryKey: queryKeys.providers }))
                          .catch(showProviderError)
                      }}
                    >
                      <Check className="h-3 w-3" />
                      <span>{t('ai.providerDefault')}</span>
                    </Button>
                  )}
                  {p.has_api_key && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        void updateProvider(p.id, { clear_api_key: true })
                          .then(() => qc.invalidateQueries({ queryKey: queryKeys.providers }))
                          .catch(showProviderError)
                      }}
                    >
                      {t('ai.providerClearKey')}
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={testingId === p.id}
                    onClick={() => void handleTest(p.id)}
                  >
                    <Zap className="h-3 w-3" />
                    <span>{t('ai.providerTest')}</span>
                  </Button>
                  <button
                    type="button"
                    aria-label={`${t('common.delete')} ${p.name}`}
                    onClick={() => {
                      void deleteProvider(p.id)
                        .then(() => qc.invalidateQueries({ queryKey: queryKeys.providers }))
                        .catch(showProviderError)
                    }}
                    className="rounded-[5px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
