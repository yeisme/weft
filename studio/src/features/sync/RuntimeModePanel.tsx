import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Laptop, Server } from 'lucide-react'
import { setSessionToken } from '../../api/client'
import { runtimeQuery, updateSyncConfig, type RuntimeInfoDTO } from '../../api/endpoints/sync'
import { Button } from '../../components/ui/Button'
import { Tooltip } from '../../components/ui/Tooltip'
import { host, type HostAdapter } from '../../host'
import { useI18n } from '../../i18n'
import { LocalCacheDiagnosticsPanel } from './LocalCacheDiagnosticsPanel'
import { Card, Field, httpEndpoint, metaClass, QueryMessage, StatusDot, useSyncAction } from './syncControls'

const commands = [
  'weft serve --headless --bind 0.0.0.0:18990',
  'docker compose -f deploy/docker/docker-compose.headless.yml up -d',
]

interface RuntimeHost extends HostAdapter {
  setServerTarget?(
    mode: 'embedded' | 'headless',
    endpoint: string,
    label: string,
    token: string,
  ): Promise<unknown>
}

function DesktopTarget({ url, readOnly }: { url: string; readOnly: boolean }) {
  const { t } = useI18n()
  const native: RuntimeHost = host
  const action = useSyncAction()
  const [token, setToken] = useState('')
  if (native.kind !== 'mygo') return null
  if (!native.setServerTarget) return <p className={metaClass}>{t('sync.desktopUnavailable')}</p>
  const switchTarget = (mode: 'embedded' | 'headless') =>
    action.mutate(async () => {
      const endpoint = mode === 'headless' ? httpEndpoint(url) : null
      if (mode === 'headless' && !endpoint) throw new Error(t('sync.invalidHub'))
      await native.setServerTarget!(
        mode,
        endpoint?.origin ?? '',
        endpoint?.hostname ?? '',
        endpoint ? token : '',
      )
      setToken('')
      setSessionToken(null)
      window.location.reload()
    })
  return (
    <div className="grid gap-3 border-t border-[var(--line)] pt-3.5">
      <h3 className="text-xs font-semibold text-[var(--ink)]">{t('sync.desktopTarget')}</h3>
      <Field
        label={t('sync.hubToken')}
        type="password"
        mono
        autoComplete="off"
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          size="md"
          disabled={readOnly || action.isPending || !httpEndpoint(url)}
          onClick={() => switchTarget('headless')}
        >
          {t('sync.useHeadless')}
        </Button>
        <Button
          size="md"
          disabled={readOnly || action.isPending}
          onClick={() => switchTarget('embedded')}
        >
          {t('sync.useEmbedded')}
        </Button>
      </div>
    </div>
  )
}

function RuntimeSettings({ runtime, readOnly }: { runtime: RuntimeInfoDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [url, setUrl] = useState(runtime.sync_hub_url || '')
  const [probeResult, setProbeResult] = useState<{ url: string; ok: boolean }>()
  const endpoint = httpEndpoint(url)
  const probe = () =>
    action.mutate(async () => {
      if (!endpoint) return
      setProbeResult(undefined)
      try {
        const resp = await fetch(new URL('api/v1/health', endpoint.href.replace(/\/?$/, '/')), {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        })
        if (!resp.ok) throw new Error()
        const info = await resp.json()
        if (info?.ok !== true || info.api !== 1) throw new Error()
        setProbeResult({ url, ok: true })
      } catch {
        setProbeResult({ url, ok: false })
      }
    })
  return (
    <Card title={t('sync.hubSettings')}>
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label={t('sync.hubUrl')}
          type="url"
          mono
          value={url}
          onChange={(e) => {
            setUrl(e.target.value)
            setProbeResult(undefined)
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            size="md"
            variant="primary"
            disabled={readOnly || action.isPending || (!!url.trim() && !endpoint)}
            onClick={() =>
              action.mutate(async () => {
                const info = await updateSyncConfig({ sync_hub_url: url.trim() })
                qc.setQueryData(runtimeQuery.queryKey, info)
                return t('common.saved')
              })
            }
          >
            {t('common.save')}
          </Button>
          <Button size="md" disabled={action.isPending || !endpoint} onClick={probe}>
            {t('sync.probe')}
          </Button>
        </div>
      </div>
      {probeResult?.url === url && (
        <div role="status">
          <StatusDot
            tone={probeResult.ok ? 'ok' : 'danger'}
            label={t(probeResult.ok ? 'sync.reachable' : 'sync.unreachable')}
            className="text-xs"
          />
        </div>
      )}
      <DesktopTarget url={url} readOnly={readOnly} />
    </Card>
  )
}

export function RuntimeModePanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n()
  const runtime = useQuery(runtimeQuery)
  const copy = useSyncAction()
  return (
    <>
      <div className="grid gap-3.5 md:grid-cols-2">
        {(['embedded', 'headless'] as const).map((mode) => {
          const active = runtime.data?.mode === mode
          const Icon = mode === 'embedded' ? Laptop : Server
          return (
            <section
              key={mode}
              aria-label={t(`sync.${mode}Title`)}
              className={`min-w-0 space-y-2.5 rounded-[var(--radius-card,14px)] border p-4 sm:p-5 shadow-[var(--specular-top),var(--shadow-card)] ${
                active
                  ? 'border-[var(--line-strong)] bg-[var(--bg-surface)]'
                  : 'border-[var(--line)] bg-[var(--bg-surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] bg-[var(--bg-well)] text-[var(--ink)]">
                    <Icon size={16} strokeWidth={1.6} />
                  </span>
                  <h2 className="truncate text-sm font-semibold text-[var(--ink)]">
                    {t(`sync.${mode}Title`)}
                  </h2>
                </div>
                {active && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--signal)]">
                    <Check size={12} />
                    <span>{t('sync.current')}</span>
                  </span>
                )}
              </div>
              <p className={metaClass}>{t(`sync.${mode}Description`)}</p>
            </section>
          )
        })}
      </div>
      {runtime.data ? (
        <RuntimeSettings
          key={runtime.data.device_id + ':' + runtime.data.sync_hub_url}
          runtime={runtime.data}
          readOnly={readOnly}
        />
      ) : (
        <QueryMessage error={runtime.error} />
      )}
      <Card title={t('sync.startService')}>
        <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
          {commands.map((command) => (
            <div key={command} className="flex items-center justify-between gap-3 py-2.5 first:pt-3 last:pb-0">
              <code className="min-w-0 break-all font-mono text-xs text-[var(--ink)]">{command}</code>
              <Tooltip label={t('sync.copyCommand', { command })}>
                <Button
                  size="xs"
                  aria-label={t('sync.copyCommand', { command })}
                  variant="ghost"
                  onClick={() =>
                    copy.mutate(async () => {
                      await host.copyText(command)
                      return t('common.copied')
                    })
                  }
                >
                  <Copy size={13} />
                </Button>
              </Tooltip>
            </div>
          ))}
        </div>
      </Card>
      <LocalCacheDiagnosticsPanel />
    </>
  )
}
