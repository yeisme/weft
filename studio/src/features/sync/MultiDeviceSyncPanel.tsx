import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Check, Copy, Ellipsis, Laptop, RefreshCw, Server, Unlink } from 'lucide-react'
import {
  claimPairing, connectHub, createPairing, peersQuery, peerSyncKey, revokePeer, runtimeQuery, syncPeer, updateSyncConfig,
  type LanBeaconDTO, type PairingDTO, type RuntimeInfoDTO, type SyncDeviceDTO,
} from '../../api/endpoints/sync'
import { Part, SetRow } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { Input } from '../../components/ui/Input'
import { Switch } from '../../components/ui/Switch'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { Field, httpEndpoint, QueryMessage, useSyncAction } from './syncControls'

const refresh = (qc: QueryClient) => Promise.all([qc.invalidateQueries({ queryKey: peersQuery.queryKey }), qc.invalidateQueries({ queryKey: runtimeQuery.queryKey })])

/** What is changed here is saved when the field is left. */
function ThisDevice({ runtime, readOnly }: { runtime: RuntimeInfoDTO; readOnly: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const action = useSyncAction()
  const [name, setName] = useState(runtime.device_name)
  const [port, setPort] = useState(String(runtime.lan_port || 18999))
  const save = (part: Parameters<typeof updateSyncConfig>[0]) => action.mutate(async () => {
    qc.setQueryData(runtimeQuery.queryKey, await updateSyncConfig(part))
    return t('common.saved')
  })
  const saveName = () => { if (name.trim() && name.trim() !== runtime.device_name) save({ device_name: name.trim() }) }
  const savePort = () => { const next = Number(port); if (next >= 1 && next <= 65535 && next !== (runtime.lan_port || 18999)) save({ lan_port: next }) }
  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur() }
  return (
    <Part name={t('sync.thisDevice')}>
      <SetRow name={t('sync.deviceName')} help={zh ? '别的设备看到的名字。' : 'What the other devices call it.'}><Input className="w-56" aria-label={t('sync.deviceName')} value={name} disabled={readOnly} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={onEnter} /></SetRow>
      <SetRow name={t('sync.lan')} help={zh ? '同一个网络里的设备能找到这台，互相同步。' : 'Devices in the same network find this one and sync with it.'}><Switch checked={runtime.lan_sync_enabled} disabled={readOnly || action.isPending} ariaLabel={t('sync.lan')} onCheckedChange={(on) => save({ lan_sync_enabled: on })} /></SetRow>
      <SetRow name={t('sync.port')}><Input className="w-24 text-right" type="number" min={1} max={65535} aria-label={t('sync.port')} value={port} disabled={readOnly} onChange={(e) => setPort(e.target.value)} onBlur={savePort} onKeyDown={onEnter} /></SetRow>
      <SetRow name={t('sync.deviceId')}><code className="text-[12px] break-all">{runtime.device_id}</code></SetRow>
      <SetRow name={t('sync.clock')}><code className="text-[12px] break-all">{runtime.last_hlc || '—'}</code></SetRow>
    </Part>
  )
}

function PairCode({ pair }: { pair: PairingDTO }) {
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now)
  const [copied, setCopied] = useState(false)
  const left = Math.max(0, Math.ceil((Date.parse(pair.expires_at) - now) / 1000))
  useEffect(() => {
    if (!left) return
    const tick = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(tick)
  }, [now, left])
  if (!left) return <p role="status" className="weft-part-none">{t('sync.expired')}</p>
  return (
    <div>
      <p className="flex items-center gap-2 font-mono text-[28px] leading-9 font-medium tracking-[.16em] text-[var(--ink)]">
        <span>{pair.pair_code}</span>
        <button type="button" className="weft-icon-btn" aria-label={t('common.copy')} onClick={() => void host.copyText(pair.pair_code).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1400) })}>{copied ? <Check size={16} className="text-[var(--ok)]" /> : <Copy size={16} />}</button>
      </p>
      <p className="mt-1 text-[12px] leading-[18px] text-[var(--ink-3)] tabular-nums">{t('sync.expires', { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })} · {pair.endpoint_url}</p>
    </div>
  )
}

/** One device makes a code, the other one types it in. */
function PairDevices({ beacons, readOnly }: { beacons: LanBeaconDTO[]; readOnly: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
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
      await refresh(qc)
      return t('sync.paired')
    })
  }
  return (
    <Part name={t('sync.pairDevices')} note={zh ? '两台都打开 Weft，一台出码，另一台填。' : 'Open Weft on both. One makes the code, the other one takes it.'}>
      <SetRow name={zh ? '在这台上出码' : 'Make the code here'} tall={Boolean(pair)}>
        {pair ? <PairCode key={pair.expires_at} pair={pair} /> : null}
        <Button size="sm" disabled={disabled} onClick={() => action.mutate(async () => { setPair(await createPairing()) })}>{t('sync.generateCode')}</Button>
      </SetRow>
      <SetRow name={zh ? '填另一台的码' : 'Take the code of the other one'} tall>
        <form onSubmit={submit} className="grid w-full gap-3">
          {beacons.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-1 text-[13px] text-[var(--ink-3)]">{t('sync.discovered')}
              {beacons.map((b) => <button key={b.device_id} type="button" className="weft-tool" onClick={() => setEndpoint(b.endpoint_url)}><Laptop size={14} />{b.device_name}</button>)}
            </p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('sync.peerUrl')} type="url" mono required placeholder="http://192.168.1.8:18999" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} wrapperClassName="min-w-[14rem] flex-1" />
            <Field label={t('sync.code')} mono inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(e) => setCode(e.target.value)} required wrapperClassName="w-32" />
            <Button type="submit" disabled={disabled || !httpEndpoint(endpoint) || !/^\d{6}$/.test(code)}>{t('sync.claim')}</Button>
          </div>
        </form>
      </SetRow>
    </Part>
  )
}

function PeerLine({ peer, readOnly }: { peer: SyncDeviceDTO; readOnly: boolean }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const exchange = useSyncAction(peerSyncKey)
  const revoke = useSyncAction()
  const [asking, setAsking] = useState(false)
  const menu = useContextMenu()
  const gone = peer.state === 'revoked'
  const Sign = peer.mode === 'headless_hub' ? Server : Laptop
  const sync = () => exchange.mutate(async () => {
    const result = await syncPeer(peer.id)
    await qc.invalidateQueries()
    return t('sync.result', { pushed: result.pushed, pulled: result.pulled, merged: result.auto_merged, conflicts: result.conflicts_created })
  })
  const remove = () => { setAsking(false); revoke.mutate(async () => { await revokePeer(peer.id); await refresh(qc); return t('sync.unpaired') }) }
  return (
    <div className="weft-line" data-tall="" data-off={gone || undefined} data-testid={`peer-${peer.id}`}>
      <span className="weft-line-sign"><Sign size={17} strokeWidth={1.7} /></span>
      <div className="weft-line-words">
        <b>{peer.name}<em data-tone={peer.state === 'online' ? 'ok' : undefined}>{t(`sync.${peer.state}`)}</em></b>
        <small>{t(peer.mode === 'headless_hub' ? 'sync.hub' : 'sync.lanPeer')} · {peer.last_sync_at ? t('sync.lastSync', { time: new Date(peer.last_sync_at).toLocaleString(locale) }) : t('sync.neverSynced')}</small>
      </div>
      {!gone && !readOnly && (
        <>
          <Button size="sm" disabled={exchange.isPending || revoke.isPending} onClick={sync}><RefreshCw size={14} className={exchange.isPending ? 'motion-safe:animate-spin' : ''} />{t(exchange.isPending ? 'sync.syncing' : 'sync.syncNow')}</Button>
          <button type="button" className="weft-icon-btn" aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${peer.name}`} onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 4) }}><Ellipsis size={16} /></button>
        </>
      )}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={peer.name} items={[{ id: 'revoke', label: t('sync.revoke'), icon: <Unlink size={16} />, danger: true, onSelect: () => setAsking(true) }]} />
      {asking && <Question testId="peer-revoke" title={zh ? `和「${peer.name}」解除配对？` : `Unpair “${peer.name}”?`} yes={t('sync.revoke')} onNo={() => setAsking(false)} onYes={remove}
        body={zh ? '它不能再和这台同步。两边已有的内容都还在，要恢复得重新配对。' : 'It can no longer sync with this one. What is on both stays. To go on, pair them again.'} />}
    </div>
  )
}

/** A computer that is always on, for devices that are not on at the same time. */
function HubForm({ peers, readOnly }: { peers: readonly SyncDeviceDTO[]; readOnly: boolean }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const add = useSyncAction()
  const [hub, setHub] = useState('')
  const [code, setCode] = useState('')
  const address = httpEndpoint(hub)
  const known = peers.find((p) => p.has_key && httpEndpoint(p.endpoint_url)?.origin === address?.origin)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate(async () => {
      const paired = known ?? (await claimPairing(hub.trim(), code)).peer
      setCode('')
      try {
        await connectHub(paired)
        setHub('')
      } finally {
        await refresh(qc)
      }
      return t('sync.hubAdded')
    })
  }
  return (
    <form className="flex flex-wrap items-end gap-3 py-3" onSubmit={submit}>
      <Field label={t('sync.hubUrl')} type="url" mono placeholder="https://" value={hub} onChange={(e) => setHub(e.target.value)} wrapperClassName="min-w-[14rem] flex-1" required />
      {!known && <Field label={t('sync.hubCode')} mono inputMode="numeric" maxLength={6} pattern="[0-9]{6}" wrapperClassName="w-32" required value={code} onChange={(e) => setCode(e.target.value)} />}
      <Button type="submit" disabled={readOnly || add.isPending || !address || (!known && !/^\d{6}$/.test(code))}>{t('sync.connectHub')}</Button>
    </form>
  )
}

export function MultiDeviceSyncPanel({ readOnly }: { readOnly: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const runtime = useQuery(runtimeQuery)
  const query = useQuery(peersQuery)
  const peers = query.data?.peers ?? []
  return (
    <>
      <Part name={t('sync.pairedDevices')} count={peers.length || undefined}>
        {!query.data ? <QueryMessage error={query.error} /> : peers.length ? peers.map((p) => <PeerLine key={p.id} peer={p} readOnly={readOnly} />) : <p className="weft-part-none">{t('sync.noPeers')}</p>}
      </Part>
      <PairDevices beacons={query.data?.lan_discovered ?? []} readOnly={readOnly} />
      <Part name={zh ? '一直开着的服务器' : 'A server that is always on'} note={zh ? '有了它，几台设备不同时开着也能同步。' : 'With one, devices sync even when they are never on together.'}><HubForm peers={peers} readOnly={readOnly} /></Part>
      {runtime.data ? <ThisDevice key={runtime.data.device_id} runtime={runtime.data} readOnly={readOnly} /> : <QueryMessage error={runtime.error} />}
    </>
  )
}
