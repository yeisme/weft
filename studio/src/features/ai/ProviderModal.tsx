import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createProvider, updateProvider } from '../../api/endpoints/ai'
import type { AgentProviderDTO, AgentProviderKind } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Field, Input, PasswordInput } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ProviderModelField } from './ModelSelect'
import { PROVIDER_KINDS } from './providerKinds'

/** Connects a model, or changes one that is. A key that is saved is never shown again, only replaced. */
export function ProviderModal({ provider, first, onClose, onSaved }: { provider?: AgentProviderDTO; first: boolean; onClose: () => void; onSaved: () => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [name, setName] = useState(provider?.name ?? '')
  const [kind, setKind] = useState<AgentProviderKind>(provider?.kind ?? 'openai')
  const [baseUrl, setBaseUrl] = useState(provider?.base_url ?? '')
  const [model, setModel] = useState(provider?.default_model ?? '')
  const [apiKey, setApiKey] = useState('')
  const [saving, setSaving] = useState(false)
  // A key belongs to the address it was given for.
  const needsNewKey = Boolean(provider?.has_api_key && (provider.base_url ?? '') !== baseUrl.trim() && !apiKey.trim())

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || needsNewKey || !model.trim() || saving) return
    setSaving(true)
    const payload = { name: name.trim(), kind, base_url: baseUrl.trim() || undefined, default_model: model.trim(), api_key: apiKey.trim() || undefined }
    try {
      if (provider) {
        await updateProvider(provider.id, { ...payload, base_url: baseUrl.trim() })
        qc.removeQueries({ queryKey: ['providerModels', provider.id] })
      } else {
        await createProvider({ ...payload, is_default: first })
      }
      void qc.invalidateQueries({ queryKey: queryKeys.providers })
      onSaved()
      onClose()
      pushToast({ tone: 'success', title: t('common.saved') })
    } catch {
      setSaving(false)
      pushToast({ tone: 'error', title: t('ai.providerActionError') })
    }
  }

  return (
    <Modal open onClose={onClose} title={provider ? provider.name : t('ai.providerAdd')} widthClass="max-w-md">
      <form onSubmit={(e) => void save(e)} className="grid gap-4" data-testid="provider-form">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('ai.providerName')}><Input required autoFocus={!provider} value={name} onChange={(e) => setName(e.target.value)} placeholder={zh ? '比如：公司的 Claude' : 'Such as: Claude at work'} /></Field>
          <Field label={t('ai.providerKind')} as="div"><CustomSelect value={kind} onChange={(value) => setKind(value as AgentProviderKind)} ariaLabel={t('ai.providerKind')} className="w-full" options={PROVIDER_KINDS.map(({ value, key }) => ({ value, label: t(key) }))} /></Field>
        </div>
        <Field label={t('ai.providerApiKey')} hint={needsNewKey ? (zh ? '地址已变更，请为新地址重新输入密钥。' : 'Enter a key for the new endpoint.') : zh ? '只存在这台电脑上。' : 'Stays on this computer.'}>
          <PasswordInput mono value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" placeholder={provider?.has_api_key ? (zh ? '已存好，不改就留空' : 'Saved. Leave empty to keep it.') : undefined} aria-label={t('ai.providerApiKey')} />
        </Field>
        <Field label={t('ai.providerBaseUrl')} hint={zh ? '用官方地址就留空。' : 'Leave empty for the official address.'}><Input mono value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://" aria-label={t('ai.providerBaseUrl')} /></Field>
        <ProviderModelField saved={provider && (provider.base_url ?? '') === baseUrl.trim() && provider.kind === kind && !apiKey.trim() ? provider : undefined} kind={kind} baseUrl={baseUrl} apiKey={apiKey} model={model} onChange={setModel} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={saving} disabled={!name.trim() || needsNewKey || !model.trim()} title={!model.trim() ? (zh ? '保存前请先选择模型。' : 'Choose a model before saving.') : undefined}>{t('common.save')}</Button>
        </div>
      </form>
    </Modal>
  )
}
