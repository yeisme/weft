import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Laptop, Radio } from 'lucide-react'
import {
  claimPairing,
  connectHub,
  createPairing,
  peersQuery,
  peerSyncKey,
  revokePeer,
  runtimeQuery,
  syncPeer,
  updateSyncConfig,
  type LanBeaconDTO,
  type PairingDTO,
  type RuntimeInfoDTO,
  type SyncDeviceDTO,
} from '../../api/endpoints/sync'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Switch } from '../../components/ui/Switch'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { Card, Field, httpEndpoint, metaClass, QueryMessage, useSyncAction } from './syncControls'

function DeviceCard({ runtime, readOnly }: { runtime: RuntimeInfoDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    action.mutate(async () => {
      const updated = await updateSyncConfig({
        device_name: String(form.get('name')).trim(),
        lan_sync_enabled: form.has('lan'),
        lan_port: Number(form.get('port')),
      })
      qc.setQueryData(runtimeQuery.queryKey, updated)
      return t('common.saved')
    })
  }
  return (
    <Card title={t('sync.thisDevice')}>
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] border border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink)]">
          <Laptop size={16} strokeWidth={1.6} />
        </span>
        <strong className="truncate text-sm font-semibold text-[var(--ink)]">{runtime.device_name}</strong>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-[var(--radius-control,10px)] bg-[var(--bg-well)]/70 px-3 py-2 text-xs text-[var(--ink-2)]">
        <dt className="text-[var(--ink-3)]">{t('sync.deviceId')}</dt>
        <dd className="break-all font-mono text-[11px] text-[var(--ink)]">{runtime.device_id}</dd>
        <dt className="text-[var(--ink-3)]">{t('sync.clock')}</dt>
        <dd className="break-all font-mono text-[11px] text-[var(--ink)]">{runtime.last_hlc || '—'}</dd>
      </dl>
      <form onSubmit={save} className="space-y-3 border-t border-[var(--line)] pt-3.5">
        <Field label={t('sync.deviceName')} name="name" defaultValue={runtime.device_name} required />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Switch name="lan" defaultChecked={runtime.lan_sync_enabled} disabled={readOnly || action.isPending} label={t('sync.lan')} className="h-8" />
          <div className="flex items-end gap-2">
            <Field label={t('sync.port')} name="port" type="number" mono min={1} max={65535} defaultValue={runtime.lan_port || 18999} wrapperClassName="w-28" required />
            <Button type="submit" size="md" variant="primary" disabled={readOnly || action.isPending}>{t('common.save')}</Button>
          </div>
        </div>
      </form>
    </Card>
  )
}

function PairCode({ pair }: { pair: PairingDTO }) {
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now)
  const [copied, setCopied] = useState(false)
  const remaining = Math.max(0, Math.ceil((Date.parse(pair.expires_at) - now) / 1000))
  useEffect(() => {
    if (!remaining) return
    const tick = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(tick)
  }, [now, remaining])
  if (!remaining) {
    return (
      <p role="status" className={metaClass}>
        {t('sync.expired')}
      </p>
    )
  }
  return (
    <div className="rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-well)] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-2xl font-semibold tracking-[0.22em] text-[var(--ink)] tabular-nums">
          {pair.pair_code}
        </div>
        <Button
          size="xs"
          variant="ghost"
          aria-label={t('common.copy')}
          onClick={() => {
            void host.copyText(pair.pair_code).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1400)
            })
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[var(--ok)]" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
      <p className={`mt-1 ${metaClass}`}>
        {t('sync.expires', {
          time: Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0'),
        })}{' '}
        · {pair.endpoint_url}
      </p>
    </div>
  )
}

function PairDevices({
  beacons,
  readOnly,
}: {
  beacons: LanBeaconDTO[]
  activePeers: number
  readOnly: boolean
}) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const [pair, setPair] = useState<PairingDTO>()
  const [endpoint, setEndpoint] = useState('')
  const [code, setCode] = useState('')
  const disabled = action.isPending || readOnly
  const submit = (e: FormEvent) => {
    e.preventDefault()
    action.mutate(async () => {
      await claimPairing(endpoint.trim(), code)
      setCode('')
      await Promise.all([
        qc.invalidateQueries({ queryKey: peersQuery.queryKey }),
        qc.invalidateQueries({ queryKey: runtimeQuery.queryKey }),
      ])
      return t('sync.paired')
    })
  }
  return (
    <Card title={t('sync.pairDevices')}>
      <Button size="md" variant="secondary" onClick={() => action.mutate(async () => { setPair(await createPairing()) })} disabled={disabled}>
        {t('sync.generateCode')}
      </Button>
      {pair && <PairCode key={pair.expires_at} pair={pair} />}
      <form onSubmit={submit} className="grid gap-3 border-t border-[var(--line)] pt-3.5">
        <Field label={t('sync.peerUrl')} type="url" mono required value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
        {beacons.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-2)]">
            <Radio size={13} className="text-[var(--signal)]" />
            <span>{t('sync.discovered')}</span>
            {beacons.map((b) => (
              <Button key={b.device_id} size="xs" pill variant="secondary" onClick={() => setEndpoint(b.endpoint_url)}>
                {b.device_name}
              </Button>
            ))}
          </div>
        )}
        <Field label={t('sync.code')} mono inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(e) => setCode(e.target.value)} required />
        <Button size="md" className="justify-self-start" type="submit" variant="primary" disabled={disabled || !httpEndpoint(endpoint) || !/^\d{6}$/.test(code)}>
          {t('sync.claim')}
        </Button>
      </form>
    </Card>
  )
}

function PeerRow({ peer, readOnly }: { peer: SyncDeviceDTO; readOnly: boolean }) {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const exchange = useSyncAction(peerSyncKey)
  const revoke = useSyncAction()
  const disabled = readOnly || exchange.isPending || revoke.isPending || peer.state === 'revoked'
  const synchronize = () =>
    exchange.mutate(async () => {
      const result = await syncPeer(peer.id)
      await qc.invalidateQueries()
      return t('sync.result', {
        pushed: result.pushed,
        pulled: result.pulled,
        merged: result.auto_merged,
        conflicts: result.conflicts_created,
      })
    })
  const remove = () =>
    revoke.mutate(async () => {
      await revokePeer(peer.id)
      await Promise.all([
        qc.invalidateQueries({ queryKey: peersQuery.queryKey }),
        qc.invalidateQueries({ queryKey: runtimeQuery.queryKey }),
      ])
      return t('sync.unpaired')
    })
  const stateTone =
    peer.state === 'paired' || peer.state === 'online'
      ? 'ok'
      : peer.state === 'revoked'
        ? 'danger'
        : 'neutral'

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <strong className="text-sm font-semibold text-[var(--ink)]">{peer.name}</strong>
          <Badge tone={stateTone} dot>
            {t(`sync.${peer.state}`)}
          </Badge>
        </div>
        <p className={`mt-0.5 ${metaClass}`}>
          {t(peer.mode === 'headless_hub' ? 'sync.hub' : 'sync.lanPeer')} ·{' '}
          {peer.last_sync_at
            ? t('sync.lastSync', { time: new Date(peer.last_sync_at).toLocaleString(locale) })
            : t('sync.neverSynced')}
        </p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={disabled} onClick={synchronize}>
          {t(exchange.isPending ? 'sync.syncing' : 'sync.syncNow')}
        </Button>
        <Button size="sm" disabled={disabled} variant="ghost" onClick={remove}>
          {t('sync.revoke')}
        </Button>
      </div>
    </li>
  )
}

export function MultiDeviceSyncPanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const runtime = useQuery(runtimeQuery)
  const peers = useQuery(peersQuery)
  const add = useSyncAction()
  const [hub, setHub] = useState('')
  const [hubCode, setHubCode] = useState('')
  const hubAddress = httpEndpoint(hub)
  const knownHub = peers.data?.peers?.find(
    (p) => p.has_key && httpEndpoint(p.endpoint_url)?.origin === hubAddress?.origin,
  )
  return (
    <>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {runtime.data ? (
          <DeviceCard
            key={JSON.stringify([
              runtime.data.device_id,
              runtime.data.device_name,
              runtime.data.lan_port,
              runtime.data.lan_sync_enabled,
            ])}
            runtime={runtime.data}
            readOnly={readOnly}
          />
        ) : (
          <QueryMessage error={runtime.error} />
        )}
        <PairDevices
          beacons={peers.data?.lan_discovered ?? []}
          activePeers={peers.data?.peers?.filter((peer) => peer.state !== 'revoked').length ?? 0}
          readOnly={readOnly}
        />
      </div>
      <Card title={t('sync.pairedDevices')}>
        <form
          className="flex flex-wrap items-end gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate(async () => {
              let paired = knownHub
              if (!paired) {
                paired = (await claimPairing(hub.trim(), hubCode)).peer
              }
              setHubCode('')
              try {
                await connectHub(paired)
                setHub('')
              } finally {
                await Promise.all([
                  qc.invalidateQueries({ queryKey: peersQuery.queryKey }),
                  qc.invalidateQueries({ queryKey: runtimeQuery.queryKey }),
                ])
              }
              return t('sync.hubAdded')
            })
          }}
        >
          <Field
            label={t('sync.hubUrl')}
            type="url"
            mono
            value={hub}
            onChange={(e) => setHub(e.target.value)}
            wrapperClassName="min-w-[14rem] flex-1"
            required
          />
          {!knownHub && (
            <Field
              label={t('sync.hubCode')}
              mono
              inputMode="numeric"
              maxLength={6}
              pattern="[0-9]{6}"
              wrapperClassName="w-36"
              required
              value={hubCode}
              onChange={(e) => setHubCode(e.target.value)}
            />
          )}
          <Button
            type="submit"
            size="md"
            variant="secondary"
            disabled={
              readOnly || add.isPending || !hubAddress || (!knownHub && !/^\d{6}$/.test(hubCode))
            }
          >
            {t('sync.connectHub')}
          </Button>
        </form>
        {peers.data ? (
          <ul>
            {(peers.data.peers ?? []).map((p) => (
              <PeerRow key={p.id} peer={p} readOnly={readOnly} />
            ))}
          </ul>
        ) : (
          <QueryMessage error={peers.error} />
        )}
        {peers.data?.peers?.length === 0 && <p className={metaClass}>{t('sync.noPeers')}</p>}
      </Card>
    </>
  )
}
