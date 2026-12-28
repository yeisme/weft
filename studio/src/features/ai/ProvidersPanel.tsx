import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Ellipsis, KeyRound, Pencil, Trash2, Zap } from 'lucide-react'
import { deleteProvider, listProviders, testProvider, updateProvider } from '../../api/endpoints/ai'
import type { AgentProviderDTO } from '../../api/types.gen'
import { ModelsIcon } from '../../components/icons/settings'
import { Part } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SettingsSection } from '../settings/SettingsSection'
import { ProviderModal } from './ProviderModal'
import { PROVIDER_KINDS } from './providerKinds'

/** The models somebody has connected, with their own keys. */
export function ProvidersPanel() {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [editing, setEditing] = useState<AgentProviderDTO | 'new' | null>(null)
  const [deleting, setDeleting] = useState<AgentProviderDTO | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({})
  const menu = useContextMenu<AgentProviderDTO>()
  const query = useQuery({ queryKey: queryKeys.providers, queryFn: ({ signal }) => listProviders(signal) })
  const providers = query.data?.items ?? []
  const chosen = menu.menu.data

  const change = async (work: Promise<unknown>) => {
    try {
      await work
      await qc.invalidateQueries({ queryKey: queryKeys.providers })
    } catch {
      pushToast({ tone: 'error', title: t('ai.providerActionError') })
    }
  }
  const test = async (id: string) => {
    setTestingId(id)
    try {
      const res = await testProvider(id)
      setResults((was) => ({ ...was, [id]: { ok: res.ok, message: res.message || (res.ok ? t('ai.providerTestOk', { ms: res.latency_ms }) : t('ai.providerTestFailedHint')) } }))
    } catch (error) {
      setResults((was) => ({ ...was, [id]: { ok: false, message: error instanceof Error ? error.message : t('ai.providerActionError') } }))
    } finally {
      setTestingId(null)
    }
  }

  return (
    <SettingsSection id="models" main={readOnly ? undefined : { label: t('ai.providerAdd'), onClick: () => setEditing('new'), testId: 'provider-add' }}>
      <AsyncState isLoading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
        {!providers.length ? (
          <EmptyState variant="region" testId="providers-empty" icon={<ModelsIcon size={30} />} title={zh ? '还没有接入模型' : 'No models yet'} body={t('ai.providerEmpty')} action={readOnly ? undefined : { label: t('ai.providerAdd'), onClick: () => setEditing('new') }} />
        ) : (
          <Part name={zh ? '已接入' : 'Connected'} count={providers.length}>
            {providers.map((p) => {
              const result = results[p.id]
              return (
                <div key={p.id} className="weft-line" data-tall="" data-testid={`provider-${p.id}`} onContextMenu={(e) => { if (!readOnly) menu.openMenu(e, p) }}>
                  <div className="weft-line-words">
                    <b>{p.name}{p.is_default && <em data-tone="signal">{t('ai.providerDefault')}</em>}</b>
                    <small>{[t(PROVIDER_KINDS.find((kind) => kind.value === p.kind)?.key ?? 'ai.providerKindCompat'), p.default_model, p.base_url].filter(Boolean).join(' · ')}</small>
                    {result && <small role="status" data-wrap="" data-tone={result.ok ? 'ok' : 'bad'}>{result.message}</small>}
                  </div>
                  <div className="weft-line-facts"><span>{p.has_api_key ? <><KeyRound size={13} aria-hidden="true" />{t('ai.providerKeySaved')}</> : t('ai.providerKeyUnset')}</span></div>
                  {!readOnly && (
                    <div className="weft-line-acts" data-on={testingId === p.id || undefined}>
                      <button type="button" className="weft-tool" disabled={testingId === p.id} onClick={() => void test(p.id)}><Zap size={14} /><span>{testingId === p.id ? (zh ? '测试中…' : 'Testing…') : t('ai.providerTest')}</span></button>
                      <button type="button" className="weft-icon-btn" aria-label={`${t('common.edit')} ${p.name}`} title={t('common.edit')} onClick={() => setEditing(p)}><Pencil size={15} strokeWidth={1.8} /></button>
                      <button type="button" className="weft-icon-btn" aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${p.name}`} onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 4, p) }}><Ellipsis size={16} /></button>
                    </div>
                  )}
                </div>
              )
            })}
          </Part>
        )}
      </AsyncState>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.name} testId="provider-menu" items={chosen ? [
        { id: 'default', label: zh ? '设为默认' : 'Make default', icon: <Check size={16} />, checked: chosen.is_default, onSelect: () => { if (!chosen.is_default) void change(updateProvider(chosen.id, { is_default: true })) } },
        ...(chosen.has_api_key ? [{ id: 'clear', label: t('ai.providerClearKey'), icon: <KeyRound size={16} />, onSelect: () => void change(updateProvider(chosen.id, { clear_api_key: true })) }] : []),
        { id: 'line', divider: true },
        { id: 'delete', label: t('common.delete'), icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(chosen) },
      ] : []} />
      {deleting && (
        <Question testId="provider-delete" title={zh ? `删除「${deleting.name}」？` : `Delete “${deleting.name}”?`} yes={t('common.delete')} onNo={() => setDeleting(null)}
          body={zh ? '存着的密钥也会一起删掉。' : 'The saved key is deleted with it.'}
          onYes={() => { const { id } = deleting; setDeleting(null); void change(deleteProvider(id)) }} />
      )}
      {editing && <ProviderModal key={editing === 'new' ? 'new' : editing.id} provider={editing === 'new' ? undefined : editing} first={providers.length === 0} onClose={() => setEditing(null)} onSaved={() => setResults({})} />}
    </SettingsSection>
  )
}
