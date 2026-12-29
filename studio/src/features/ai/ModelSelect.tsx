import { useEffect, useId, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { previewProviderModels, type AcpAgentDTO } from '../../api/endpoints/acp'
import type { AgentProviderDTO, AgentProviderKind } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { useModelMenuT } from '../../i18n/modelMenuCopy'
import { providerModelPresets } from './agentModelPresets'
import {
  useAgentCatalog, useProviderCatalog, useProviders,
  type CatalogModel,
} from './useModelCatalog'

const CUSTOM = '\u0000custom'

interface ModelSelectProps {
  id?: string
  value: string
  onChange: (model: string) => void
  models: readonly { id: string; label?: string }[]
  /** Adds a first option that clears the override ("Agent default" / "Provider default"). */
  emptyLabel?: string
  loading?: boolean
  hint?: string
  onRefresh?: () => void
  refreshLabel?: string
  refreshDisabled?: boolean
  disabled?: boolean
}

/**
 * Model field for the provider and agent forms: pick from the catalogue instead of typing an ID.
 * "Custom…" reveals a text input for anything not listed; with no known models at all it falls back
 * to that input directly.
 */
export function ModelSelect({
  id, value, onChange, models, emptyLabel, loading, hint, onRefresh, refreshLabel, refreshDisabled, disabled,
}: ModelSelectProps) {
  const t = useModelMenuT()
  const fallbackId = useId()
  const inputId = id ?? fallbackId
  const [custom, setCustom] = useState(false)
  const hasList = models.length > 0 || emptyLabel !== undefined
  const options = useMemo(() => {
    const listed = models.map((m) => ({ value: m.id, label: m.label ?? m.id }))
    const known = new Set(listed.map((o) => o.value))
    return [
      ...(emptyLabel !== undefined ? [{ value: '', label: emptyLabel }] : []),
      ...(value && !known.has(value) ? [{ value, label: value }] : []),
      ...listed,
      { value: CUSTOM, label: t('customModel') },
    ]
  }, [emptyLabel, models, t, value])

  const showInput = custom || !hasList
  const labelClass = 'block text-[12px] leading-[18px] font-medium text-[var(--ink-2)]'
  return (
    <div className="space-y-1.5">
      {showInput
        ? <label htmlFor={inputId} className={labelClass}>{t('modelLabel')}</label>
        : <span className={labelClass}>{t('modelLabel')}</span>}
      <div className="flex items-center gap-2">
        {hasList && (
          <CustomSelect
            className="min-w-0 flex-1" menuClassName="!z-[var(--z-popover)]" ariaLabel={t('modelLabel')}
            value={custom ? CUSTOM : value} options={options} disabled={disabled}
            placeholder={t('chooseModel')} searchable={options.length > 8}
            onChange={(next) => {
              if (next === CUSTOM) { setCustom(true); return }
              setCustom(false)
              onChange(next)
            }}
          />
        )}
        {onRefresh && (
          <Button className="shrink-0" loading={loading} disabled={refreshDisabled || disabled} onClick={onRefresh}>
            <RefreshCw className="size-3" />{refreshLabel ?? t('refreshModels')}
          </Button>
        )}
      </div>
      {showInput && (
        <Input mono id={inputId} value={value} disabled={disabled} placeholder={t('customModelPlaceholder')}
          onChange={(event) => onChange(event.target.value)} />
      )}
      {hint && <p role="status" className="text-[12px] leading-[18px] text-[var(--ink-3)]">{hint}</p>}
    </div>
  )
}

/** Provider + model for a BYOK agent: both come from the saved providers and their live catalogue. */
export function ProviderFields({ providerId, model, onChange }: {
  providerId: string; model: string; onChange: (provider: string, model: string) => void
}) {
  const t = useModelMenuT()
  const { t: tr } = useI18n()
  const providers = useProviders()
  const items = providers.data?.items ?? []
  const selected = providerId ? items.find((p) => p.id === providerId) : items.find((p) => p.is_default) ?? items[0]
  const catalog = useProviderCatalog(selected, Boolean(selected))
  const defaultLabel = selected?.default_model ? `${t('providerDefaultModel')} · ${selected.default_model}` : t('providerDefaultModel')
  return <div className="space-y-3">
    <div className="space-y-1.5">
      <span className="block text-[12px] leading-[18px] font-medium text-[var(--ink-2)]">{t('providerLabel')}</span>
      <CustomSelect value={providerId} className="w-full" menuClassName="!z-[var(--z-popover)]"
        ariaLabel={t('providerLabel')} onChange={(value) => onChange(value, '')}
        options={[
          { value: '', label: t('followDefaultProvider') },
          ...(providerId && !selected ? [{ value: providerId, label: `${providerId} · ${tr('ai.dataUnavailable')}`, disabled: true }] : []),
          ...items.map((p) => ({ value: p.id, label: p.name, badge: p.kind, disabled: p.enabled === false })),
        ]} />
    </div>
    {providers.isError ? <p role="alert">{tr('ai.providerLoadError')}</p> : providers.isSuccess && !items.length ?
      <p>{tr('ai.providerEmpty')}</p> : null}
    <ModelSelect value={model} onChange={(next) => onChange(providerId, next)} models={catalog.models}
      emptyLabel={defaultLabel} loading={catalog.status === 'loading'} onRefresh={selected ? catalog.retry : undefined}
      hint={catalog.status === 'fallback' && catalog.reason === 'live' ? t('liveFallback') : undefined} />
  </div>
}

/** Model override for CLI / ACP agents. Saved ACP stdio agents are asked what they offer. */
export function AgentModelField({ agent, model, onChange }: {
  agent: Pick<AcpAgentDTO, 'id' | 'kind' | 'command'>
  model: string
  onChange: (model: string) => void
}) {
  const t = useModelMenuT()
  const catalog = useAgentCatalog(agent, true)
  return <ModelSelect value={model} onChange={onChange} models={catalog.models} emptyLabel={t('agentDefault')}
    loading={catalog.status === 'loading'}
    onRefresh={agent.kind === 'acp_stdio' && agent.id ? catalog.retry : undefined}
    hint={catalog.status === 'fallback' && catalog.reason === 'probe' ? t('probeFallback') : undefined} />
}

/**
 * Default-model field of the provider form. A saved provider with an unchanged endpoint and key
 * lists its live catalogue automatically; a new or edited one fetches on request with the values
 * currently in the form (the key is sent once for that call and never stored by it).
 */
export function ProviderModelField({ saved, kind, baseUrl, apiKey, model, onChange }: {
  saved?: AgentProviderDTO
  kind: AgentProviderKind
  baseUrl: string
  apiKey: string
  model: string
  onChange: (model: string) => void
}) {
  const t = useModelMenuT()
  const savedCatalog = useProviderCatalog(saved, Boolean(saved))
  const preview = useMutation({
    mutationFn: () => previewProviderModels({ kind, base_url: baseUrl.trim() || undefined, api_key: apiKey.trim() || undefined }),
    onSuccess: (data) => {
      if (model.trim()) return
      const preferred = providerModelPresets(kind).find((id) => data.models?.includes(id))
      if (preferred) onChange(preferred)
    },
  })
  const { reset } = preview
  const signature = `${kind}\n${baseUrl.trim()}\n${apiKey}`
  useEffect(() => { reset() }, [signature, reset])

  const needsKey = !saved && kind !== 'openai_compatible' && !apiKey.trim()
  const previewed = preview.data?.models
  const models = useMemo<CatalogModel[]>(() => {
    if (saved) return savedCatalog.models
    const live = Array.isArray(previewed) ? previewed : []
    const ids = live.length ? live : providerModelPresets(kind)
    return ids.map((id) => ({ id, label: id }))
  }, [kind, previewed, saved, savedCatalog.models])
  const hint = needsKey ? t('fetchNeedsKey') : preview.isError ? t('fetchFailed') : undefined
  return <ModelSelect value={model} onChange={onChange} models={models}
    loading={saved ? savedCatalog.status === 'loading' : preview.isPending}
    onRefresh={saved ? savedCatalog.retry : () => preview.mutate()}
    refreshLabel={saved ? t('refreshModels') : t('fetchModels')} refreshDisabled={!saved && needsKey} hint={hint} />
}
