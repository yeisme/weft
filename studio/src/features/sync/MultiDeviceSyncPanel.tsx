import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Laptop, Radio } from 'lucide-react'
import {
  claimPairing, connectHub, createPairing, peersQuery, peerSyncKey, revokePeer, runtimeQuery, syncPeer,
  updateSyncConfig, type LanBeaconDTO, type PairingDTO, type RuntimeInfoDTO, type SyncDeviceDTO,
} from '../../api/endpoints/sync'
import { handleProGateError, licenseQuery } from '../../api/endpoints/license'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { Card, Field, httpEndpoint, metaClass, QueryMessage, useSyncAction } from './syncControls'
import { useUIStore } from '../../state/ui'

function DeviceCard({ runtime, readOnly }: { runtime: RuntimeInfoDTO; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    action.mutate(async () => {
      const updated = await updateSyncConfig({
        device_name: String(form.get('name')).trim(), lan_sync_enabled: form.has('lan'), lan_port: Number(form.get('port')),
      })
      qc.setQueryData(runtimeQuery.queryKey, updated)
      return t('common.saved')
    })
  }
  return <Card title={t('sync.thisDevice')}>
    <div className="flex items-center gap-2"><Laptop size={20} /><strong className="text-sm">{runtime.device_name}</strong></div>
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-[var(--ink-2)]">
      <dt>{t('sync.deviceId')}</dt><dd className="break-all font-mono">{runtime.device_id}</dd>
      <dt>{t('sync.clock')}</dt><dd className="break-all font-mono">{runtime.last_hlc || '—'}</dd>
    </dl>
    <form onSubmit={save} className="space-y-3 border-t border-[var(--line)] pt-3">
      <Field label={t('sync.deviceName')} name="name" defaultValue={runtime.device_name} required />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 self-center text-xs"><input type="checkbox" name="lan" defaultChecked={runtime.lan_sync_enabled} />{t('sync.lan')}</label>
        <Field label={t('sync.port')} name="port" type="number" min={1} max={65535} defaultValue={runtime.lan_port || 18999} required />
        <Button type="submit" disabled={readOnly || action.isPending}>{t('common.save')}</Button>
      </div>
    </form>
  </Card>
}

function PairCode({ pair }: { pair: PairingDTO }) {
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now)
  const remaining = Math.max(0, Math.ceil((Date.parse(pair.expires_at) - now) / 1000))
  useEffect(() => {
    if (!remaining) return
    const tick = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(tick)
  }, [now, remaining])
  if (!remaining) return <p role="status" className={metaClass}>{t('sync.expired')}</p>
  return <div className="rounded-[10px] bg-[var(--bg-well)] p-3">
    <div className="font-mono text-2xl tracking-[0.2em]">{pair.pair_code}</div>
    <p className={metaClass}>{t('sync.expires', { time: Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0') })} · {pair.endpoint_url}</p>
  </div>
}

function PairDevices({ beacons, activePeers, readOnly }: { beacons: LanBeaconDTO[]; activePeers: number; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const action = useSyncAction()
  const license = useQuery(licenseQuery)
  const openAuthModal = useUIStore((s) => s.openAuthModal)
  const [pair, setPair] = useState<PairingDTO>()
  const [endpoint, setEndpoint] = useState('')
  const [code, setCode] = useState('')
  const disabled = action.isPending || readOnly
  const submit = (e: FormEvent) => {
    e.preventDefault()
    action.mutate(async () => {
      try {
        await claimPairing(endpoint.trim(), code)
      } catch (err) {
        if (handleProGateError(err, openAuthModal, 'max_sync_peers')) return
        throw err
      }
      setCode('')
      await Promise.all([qc.invalidateQueries({ queryKey: peersQuery.queryKey }), qc.invalidateQueries({ queryKey: runtimeQuery.queryKey })])
      return t('sync.paired')
    })
  }
  return <Card title={t('sync.pairDevices')}>
    {license.data?.limits && !license.data.pro_active && <span className="inline-flex rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">{t('sync.peerQuota', { count: activePeers, limit: license.data.limits.max_sync_peers || 2 })}</span>}
    <Button onClick={() => action.mutate(async () => { setPair(await createPairing()) })} disabled={disabled}>
      {t('sync.generateCode')}
    </Button>
    {pair && <PairCode key={pair.expires_at} pair={pair} />}
    <form onSubmit={submit} className="grid gap-3 border-t border-[var(--line)] pt-3">
      <Field label={t('sync.peerUrl')} type="url" required value={endpoint} onChange={e => setEndpoint(e.target.value)} />
      {beacons.length > 0 && <div className="flex flex-wrap items-center gap-2 text-xs">
        <Radio size={13} />{t('sync.discovered')}
        {beacons.map(b => <Button key={b.device_id} onClick={() => setEndpoint(b.endpoint_url)}>{b.device_name}</Button>)}
      </div>}
      <Field label={t('sync.code')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}"
        value={code} onChange={e => setCode(e.target.value)} required />
      <Button className="justify-self-start" type="submit" variant="primary"
        disabled={disabled || !httpEndpoint(endpoint) || !/^\d{6}$/.test(code)}>{t('sync.claim')}</Button>
    </form>
  </Card>
}

function PeerRow({ peer, readOnly }: { peer: SyncDeviceDTO; readOnly: boolean }) {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const exchange = useSyncAction(peerSyncKey)
  const revoke = useSyncAction()
  const disabled = readOnly || exchange.isPending || revoke.isPending || peer.state === 'revoked'
  const synchronize = () => exchange.mutate(async () => {
    const result = await syncPeer(peer.id)
    await qc.invalidateQueries()
    return t('sync.result', { pushed: result.pushed, pulled: result.pulled, merged: result.auto_merged, conflicts: result.conflicts_created })
  })
  const remove = () => revoke.mutate(async () => {
    await revokePeer(peer.id)
    await Promise.all([qc.invalidateQueries({ queryKey: peersQuery.queryKey }), qc.invalidateQueries({ queryKey: runtimeQuery.queryKey })])
    return t('sync.unpaired')
  })
  return <li className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] py-3">
    <div className="min-w-0">
      <div className="flex items-center gap-2"><strong className="text-sm">{peer.name}</strong>
        <span className="rounded-full bg-[var(--bg-well)] px-2 text-xs">{t(`sync.${peer.state}`)}</span>
      </div>
      <p className={metaClass}>{t(peer.mode === 'headless_hub' ? 'sync.hub' : 'sync.lanPeer')} · {
        peer.last_sync_at ? t('sync.lastSync', { time: new Date(peer.last_sync_at).toLocaleString(locale) }) : t('sync.neverSynced')
      }</p>
    </div>
    <div className="flex gap-2">
      <Button disabled={disabled} onClick={synchronize}>{t(exchange.isPending ? 'sync.syncing' : 'sync.syncNow')}</Button>
      <Button disabled={disabled} variant="ghost" onClick={remove}>{t('sync.revoke')}</Button>
    </div>
  </li>
}

export function MultiDeviceSyncPanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const runtime = useQuery(runtimeQuery)
  const peers = useQuery(peersQuery)
  const add = useSyncAction()
  const openAuthModal = useUIStore((s) => s.openAuthModal)
  const [hub, setHub] = useState('')
  const [hubCode, setHubCode] = useState('')
  const hubAddress = httpEndpoint(hub)
  const knownHub = peers.data?.peers?.find(p => p.has_key && httpEndpoint(p.endpoint_url)?.origin === hubAddress?.origin)
  return <>
    <div className="grid items-start gap-4 md:grid-cols-2">
      {runtime.data ? <DeviceCard key={JSON.stringify([runtime.data.device_id, runtime.data.device_name, runtime.data.lan_port, runtime.data.lan_sync_enabled])}
        runtime={runtime.data} readOnly={readOnly} /> : <QueryMessage error={runtime.error} />}
      <PairDevices beacons={peers.data?.lan_discovered ?? []} activePeers={peers.data?.peers?.filter((peer) => peer.state !== 'revoked').length ?? 0} readOnly={readOnly} />
    </div>
    <Card title={t('sync.pairedDevices')}>
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault()
        add.mutate(async () => {
          // A previously paired device already has a shared key in the daemon's credential store.
          let paired = knownHub
          if (!paired) {
            try {
              paired = (await claimPairing(hub.trim(), hubCode)).peer
            } catch (err) {
              if (handleProGateError(err, openAuthModal, 'max_sync_peers')) return
              throw err
            }
          }
          setHubCode('')
          try {
            await connectHub(paired)
            setHub('')
          } catch (err) {
            if (handleProGateError(err, openAuthModal, 'max_sync_peers')) return
            throw err
          } finally {
            await Promise.all([qc.invalidateQueries({ queryKey: peersQuery.queryKey }), qc.invalidateQueries({ queryKey: runtimeQuery.queryKey })])
          }
          return t('sync.hubAdded')
        })
      }}>
        <Field label={t('sync.hubUrl')} type="url" value={hub} onChange={e => setHub(e.target.value)} required />
        {!knownHub && <Field label={t('sync.hubCode')} inputMode="numeric" maxLength={6} pattern="[0-9]{6}" required
          value={hubCode} onChange={e => setHubCode(e.target.value)} />}
        <Button type="submit" disabled={readOnly || add.isPending || !hubAddress || (!knownHub && !/^\d{6}$/.test(hubCode))}>
          {t('sync.connectHub')}
        </Button>
      </form>
      {peers.data ? <ul>{(peers.data.peers ?? []).map(p => <PeerRow key={p.id} peer={p} readOnly={readOnly} />)}</ul> : <QueryMessage error={peers.error} />}
      {peers.data?.peers?.length === 0 && <p className={metaClass}>{t('sync.noPeers')}</p>}
    </Card>
  </>
}
