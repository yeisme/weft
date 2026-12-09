import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Laptop, Server } from 'lucide-react'
import { setSessionToken } from '../../api/client'
import { runtimeQuery, updateSyncConfig, type RuntimeInfoDTO } from '../../api/endpoints/sync'
import { Button } from '../../components/ui/Button'
import { host, type HostAdapter } from '../../host'
import { useI18n } from '../../i18n'
import { Card, cardClass, Field, httpEndpoint, metaClass, QueryMessage, useSyncAction } from './syncControls'

const commands = [
  'weft serve --headless --bind 0.0.0.0:18990',
  'docker compose -f deploy/docker/docker-compose.headless.yml up -d',
]

// The native Host.SetServerTarget bridge is optional on older desktop adapters.
interface RuntimeHost extends HostAdapter {
  setServerTarget?(mode: 'embedded' | 'headless', endpoint: string, label: string, token: string): Promise<unknown>
}

function DesktopTarget({ url, readOnly }: { url: string; readOnly: boolean }) {
  const { t } = useI18n()
  const native: RuntimeHost = host
  const action = useSyncAction()
  const [token, setToken] = useState('')
  if (native.kind !== 'mygo') return null
  if (!native.setServerTarget) return <p className={metaClass}>{t('sync.desktopUnavailable')}</p>
  const switchTarget = (mode: 'embedded' | 'headless') => action.mutate(async () => {
    const endpoint = mode === 'headless' ? httpEndpoint(url) : null
    if (mode === 'headless' && !endpoint) throw new Error(t('sync.invalidHub'))
    await native.setServerTarget!(mode, endpoint?.origin ?? '', endpoint?.hostname ?? '', endpoint ? token : '')
    setToken('')
    // The target has changed. Recreate the event stream and clear the old vault's session and queries.
    setSessionToken(null)
    window.location.reload()
  })
  return <div className="grid gap-2 border-t border-[var(--line)] pt-3">
    <h3 className="text-xs font-medium">{t('sync.desktopTarget')}</h3>
    <Field label={t('sync.hubToken')} type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} />
    <div className="flex flex-wrap gap-2">
      <Button disabled={readOnly || action.isPending || !httpEndpoint(url)} onClick={() => switchTarget('headless')}>{t('sync.useHeadless')}</Button>
      <Button disabled={readOnly || action.isPending} onClick={() => switchTarget('embedded')}>{t('sync.useEmbedded')}</Button>
    </div>
  </div>
}

function RuntimeSettings({ runtime, readOnly }: { runtime: RuntimeInfoDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [url, setUrl] = useState(runtime.sync_hub_url || '')
  const [probeResult, setProbeResult] = useState<{ url: string; ok: boolean }>()
  const endpoint = httpEndpoint(url)
  const probe = () => action.mutate(async () => {
    if (!endpoint) return
    setProbeResult(undefined)
    try {
      // This is a different server. The local Studio session must stay on this origin.
      const resp = await fetch(new URL('api/v1/health', endpoint.href.replace(/\/?$/, '/')), {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(5000),
      })
      if (!resp.ok) throw new Error()
      const info = await resp.json()
      if (info?.ok !== true || info.api !== 1) throw new Error()
      setProbeResult({ url, ok: true })
    } catch {
      setProbeResult({ url, ok: false })
    }
  })
  return <Card title={t('sync.hubSettings')}>
    <Field label={t('sync.hubUrl')} type="url" value={url} onChange={e => { setUrl(e.target.value); setProbeResult(undefined) }} />
    <div className="flex flex-wrap gap-2">
      <Button disabled={readOnly || action.isPending || (!!url.trim() && !endpoint)} onClick={() => action.mutate(async () => {
        const info = await updateSyncConfig({ sync_hub_url: url.trim() })
        qc.setQueryData(runtimeQuery.queryKey, info)
        return t('common.saved')
      })}>{t('common.save')}</Button>
      <Button disabled={action.isPending || !endpoint} onClick={probe}>{t('sync.probe')}</Button>
    </div>
    {probeResult?.url === url && <p role="status" className={metaClass}>{t(probeResult.ok ? 'sync.reachable' : 'sync.unreachable')}</p>}
    <DesktopTarget url={url} readOnly={readOnly} />
  </Card>
}

export function RuntimeModePanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n()
  const runtime = useQuery(runtimeQuery)
  const copy = useSyncAction()
  return <>
    <div className="grid gap-3 md:grid-cols-2">
      {(['embedded', 'headless'] as const).map(mode => {
        const active = runtime.data?.mode === mode
        const Icon = mode === 'embedded' ? Laptop : Server
        return <section key={mode} aria-label={t(`sync.${mode}Title`)} className={cardClass + (active ? ' ring-1 ring-[var(--line-strong)]' : '')}>
          <div className="flex items-center justify-between gap-2"><Icon size={20} strokeWidth={1.5} />
            {active && <span className="inline-flex items-center gap-1 text-xs font-medium"><Check size={13} />{t('sync.current')}</span>}
          </div>
          <h2 className="text-sm font-semibold">{t(`sync.${mode}Title`)}</h2>
          <p className={metaClass}>{t(`sync.${mode}Description`)}</p>
        </section>
      })}
    </div>
    {runtime.data ? <RuntimeSettings key={runtime.data.device_id + ':' + runtime.data.sync_hub_url} runtime={runtime.data} readOnly={readOnly} />
      : <QueryMessage error={runtime.error} />}
    <Card title={t('sync.startService')}>
      {commands.map(command => <div key={command} className="flex items-center justify-between gap-3 rounded-[8px] bg-[var(--bg-well)] p-2">
        <code className="min-w-0 break-all text-xs">{command}</code>
        <Button aria-label={t('sync.copyCommand', { command })} variant="ghost" onClick={() => copy.mutate(async () => {
          await host.copyText(command)
          return t('common.copied')
        })}><Copy size={14} /></Button>
      </div>)}
    </Card>
  </>
}
