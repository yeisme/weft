import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Laptop, Server } from 'lucide-react'
import { setSessionToken } from '../../api/client'
import { runtimeQuery, updateSyncConfig, type RuntimeInfoDTO } from '../../api/endpoints/sync'
import { Part, Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { host, type HostAdapter } from '../../host'
import { useI18n } from '../../i18n'
import { LocalCacheDiagnosticsPanel } from './LocalCacheDiagnosticsPanel'
import { Field, httpEndpoint, QueryMessage, useSyncAction } from './syncControls'

const COMMANDS = ['weft serve --headless --bind 0.0.0.0:18990', 'docker compose -f deploy/docker/docker-compose.headless.yml up -d']
const PLACES = [{ mode: 'embedded', Sign: Laptop }, { mode: 'headless', Sign: Server }] as const

interface RuntimeHost extends HostAdapter {
  setServerTarget?(mode: 'embedded' | 'headless', endpoint: string, label: string, token: string): Promise<unknown>
}

/** Only the desktop app can move from the service it brings along to another one. */
function DesktopTarget({ url, readOnly }: { url: string; readOnly: boolean }) {
  const { t } = useI18n()
  const native: RuntimeHost = host
  const action = useSyncAction()
  const [token, setToken] = useState('')
  if (native.kind !== 'mygo') return null
  if (!native.setServerTarget) return <p className="weft-part-none">{t('sync.desktopUnavailable')}</p>
  const move = (mode: 'embedded' | 'headless') => action.mutate(async () => {
    const endpoint = mode === 'headless' ? httpEndpoint(url) : null
    if (mode === 'headless' && !endpoint) throw new Error(t('sync.invalidHub'))
    await native.setServerTarget!(mode, endpoint?.origin ?? '', endpoint?.hostname ?? '', endpoint ? token : '')
    setToken('')
    setSessionToken(null)
    window.location.reload()
  })
  return (
    <div className="grid gap-3 border-t border-[var(--line)] py-4">
      <Field label={t('sync.hubToken')} type="password" mono autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={readOnly || action.isPending || !httpEndpoint(url)} onClick={() => move('headless')}>{t('sync.useHeadless')}</Button>
        <Button size="sm" disabled={readOnly || action.isPending} onClick={() => move('embedded')}>{t('sync.useEmbedded')}</Button>
      </div>
    </div>
  )
}

function HubSettings({ runtime, readOnly }: { runtime: RuntimeInfoDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [url, setUrl] = useState(runtime.sync_hub_url || '')
  const [tried, setTried] = useState<{ url: string; ok: boolean }>()
  const endpoint = httpEndpoint(url)
  const changed = url.trim() !== (runtime.sync_hub_url || '')
  const probe = () => action.mutate(async () => {
    if (!endpoint) return
    setTried(undefined)
    try {
      const resp = await fetch(new URL('api/v1/health', endpoint.href.replace(/\/?$/, '/')), { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(5000) })
      if (!resp.ok) throw new Error()
      const info = await resp.json()
      if (info?.ok !== true || info.api !== 1) throw new Error()
      setTried({ url, ok: true })
    } catch {
      setTried({ url, ok: false })
    }
  })
  const save = () => action.mutate(async () => {
    qc.setQueryData(runtimeQuery.queryKey, await updateSyncConfig({ sync_hub_url: url.trim() }))
    return t('common.saved')
  })
  return (
    <Part name={t('sync.hubSettings')}>
      <div className="flex flex-wrap items-end gap-2 py-3">
        <Field label={t('sync.hubUrl')} type="url" mono placeholder="https://" value={url} onChange={(e) => { setUrl(e.target.value); setTried(undefined) }} wrapperClassName="min-w-[14rem] flex-1" />
        <Button disabled={action.isPending || !endpoint} onClick={probe}>{t('sync.probe')}</Button>
        <Button disabled={readOnly || action.isPending || !changed || (Boolean(url.trim()) && !endpoint)} onClick={save}>{t('common.save')}</Button>
      </div>
      {tried?.url === url && <Say role="status" tone={tried.ok ? 'good' : 'bad'} icon={tried.ok ? <Check size={16} /> : undefined}>{t(tried.ok ? 'sync.reachable' : 'sync.unreachable')}</Say>}
      <DesktopTarget url={url} readOnly={readOnly} />
    </Part>
  )
}

/** Where Weft runs, the server it talks to, and how much this browser keeps. */
export function RuntimeModePanel({ readOnly }: { readOnly: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const runtime = useQuery(runtimeQuery)
  const copy = useSyncAction()
  return (
    <>
      <Part name={zh ? 'Weft 跑在哪里' : 'Where Weft runs'}>
        {PLACES.map(({ mode, Sign }) => (
          <section key={mode} aria-label={t(`sync.${mode}Title`)} className="weft-line" data-tall="" data-still="">
            <span className="weft-line-sign"><Sign size={17} strokeWidth={1.7} /></span>
            <div className="weft-line-words"><b>{t(`sync.${mode}Title`)}</b><small data-wrap="">{t(`sync.${mode}Description`)}</small></div>
            {runtime.data?.mode === mode && <span className="weft-line-facts"><span className="text-[var(--signal)]"><Check size={14} strokeWidth={2.2} />{t('sync.current')}</span></span>}
          </section>
        ))}
      </Part>
      {runtime.data ? <HubSettings key={`${runtime.data.device_id}:${runtime.data.sync_hub_url}`} runtime={runtime.data} readOnly={readOnly} /> : <QueryMessage error={runtime.error} />}
      <Part name={t('sync.startService')}>
        {COMMANDS.map((command) => (
          <div key={command} className="weft-line" data-still="">
            <code className="min-w-0 flex-1 py-2.5 font-mono text-[12px] leading-5 break-all text-[var(--ink)]">{command}</code>
            <button type="button" className="weft-icon-btn" aria-label={t('sync.copyCommand', { command })} title={t('common.copy')} onClick={() => copy.mutate(async () => { await host.copyText(command); return t('common.copied') })}><Copy size={15} /></button>
          </div>
        ))}
      </Part>
      <LocalCacheDiagnosticsPanel />
    </>
  )
}
