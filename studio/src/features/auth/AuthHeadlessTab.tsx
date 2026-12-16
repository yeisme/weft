import { useId, useState } from 'react'
import { Check, Copy, Server } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { connectHub, peersQuery, runtimeQuery, type SyncDeviceDTO } from '../../api/endpoints/sync'
import { Button } from '../../components/ui/Button'
import { Field, Input, PasswordInput } from '../../components/ui/Input'
import { host, type HostAdapter } from '../../host'
import { useAuthT } from '../../i18n/m16AuthCopy'
import { useUIStore } from '../../state/ui'

const command = 'weft serve --headless --bind 0.0.0.0:18990 --public-url https://weft.example.com'

function endpoint(value: string): URL | null {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null
  } catch {
    return null
  }
}

interface RuntimeHost extends HostAdapter {
  getRuntimeMode?(): Promise<string>
  setServerTarget?(
    mode: 'embedded' | 'headless',
    endpoint: string,
    label: string,
    token: string,
  ): Promise<unknown>
}

export function AuthHeadlessTab() {
  const t = useAuthT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const idPrefix = useId()
  const runtime = useQuery(runtimeQuery)
  const peers = useQuery(peersQuery)
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const serverUrl = url || runtime.data?.sync_hub_url || ''
  const connect = async () => {
    const parsed = endpoint(serverUrl.trim())
    if (!parsed) {
      setError(t('error'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const known = peers.data?.peers.find((peer) => peer.endpoint_url === parsed.origin)
      const peer: SyncDeviceDTO = known ?? {
        id: '',
        device_id: parsed.hostname,
        name: parsed.hostname,
        endpoint_url: parsed.origin,
        mode: 'headless_hub',
        has_key: false,
        state: 'offline',
      }
      if (!known) await connectHub(peer)
      const native = host as RuntimeHost
      try {
        await native.getRuntimeMode?.()
      } catch {
        // A fresh headless target can be selected even when the old target is unavailable.
      }
      if (native.setServerTarget) {
        await native.setServerTarget('headless', parsed.origin, parsed.hostname, token.trim())
      }
      setToken('')
      setConnected(true)
      await Promise.all([
        qc.invalidateQueries({ queryKey: runtimeQuery.queryKey }),
        qc.invalidateQueries({ queryKey: peersQuery.queryKey }),
      ])
      pushToast({ tone: 'success', title: t('connected') })
    } catch {
      setError(t('error'))
    } finally {
      setBusy(false)
    }
  }
  const copy = async () => {
    try {
      await host.copyText(command)
      pushToast({ tone: 'success', title: t('copied') })
    } catch {
      setError(t('error'))
    }
  }
  return (
    <div className="grid min-w-0 gap-3.5">
      <div className="flex min-w-0 items-start gap-3 rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-well)] p-3.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--signal)]">
          <Server className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--ink)]">{t('headlessTitle')}</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-2)]">
            {t('headlessBody')}
          </p>
        </div>
      </div>

      <div className="grid min-w-0 gap-3 rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-card)]">
        <Field label={t('serverUrl')} htmlFor={`${idPrefix}-url`}>
          <Input
            id={`${idPrefix}-url`}
            type="url"
            mono
            value={serverUrl}
            onChange={(event) => {
              setUrl(event.target.value)
              setConnected(false)
            }}
            placeholder="https://weft.example.com"
          />
        </Field>
        <Field label={t('pairingToken')} htmlFor={`${idPrefix}-tok`}>
          <PasswordInput
            id={`${idPrefix}-tok`}
            mono
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !endpoint(serverUrl)}
            onClick={() => void connect()}
          >
            {connected && <Check className="size-3.5" />}
            {connected ? t('connected') : t('connect')}
          </Button>
          {host.kind !== 'mygo' && (
            <span className="text-[10px] text-[var(--ink-3)]">{t('runtimeUnavailable')}</span>
          )}
        </div>
        {error && (
          <p role="alert" className="text-[11px] text-[var(--danger)]">
            {error}
          </p>
        )}
      </div>

      <div className="min-w-0 rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-well)] p-3">
        <div className="mb-2 text-[11px] font-medium text-[var(--ink-2)]">
          {t('headlessCommand')}
        </div>
        <div className="flex min-w-0 items-center gap-2 rounded-[var(--radius-control-sm,8px)] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1.5">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[11px] text-[var(--ink)]">
            {command}
          </code>
          <Button
            size="xs"
            variant="ghost"
            className="shrink-0"
            aria-label={t('copy')}
            onClick={() => void copy()}
          >
            <Copy className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  )
}
