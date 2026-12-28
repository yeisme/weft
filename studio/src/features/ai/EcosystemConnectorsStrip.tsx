import { Fragment, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Activity, AlertTriangle, Check, Ellipsis, Plus, RefreshCw, Trash2, Wrench, X } from 'lucide-react'
import type { ExternalMcpClientDTO, ExternalMcpPresetDTO, ExternalMcpTestReportDTO } from '../../api/endpoints/mcpClients'
import { hostCheckAllMcpClients, hostCheckMcpClient, type HostCheckResultDTO } from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Part, Say } from '../../components/page/Part'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { Switch } from '../../components/ui/Switch'
import { useI18nStore } from '../../i18n'
import { useV3InteropT, type V3InteropKey } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { serviceName } from './hostWords'
import { groupConnectorPresets } from './v3InteropModel'
import './connectPages.css'

const STATUS_KEY: Record<string, V3InteropKey> = {
  online: 'eco.statusOnline',
  offline: 'eco.statusOffline',
  error: 'eco.statusError',
  disabled: 'eco.statusDisabled',
}
const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad'> = { online: 'ok', offline: 'warn', error: 'bad' }

interface EcosystemConnectorsStripProps {
  presets: ExternalMcpPresetDTO[]
  clients: ExternalMcpClientDTO[]
  loading?: boolean
  error?: boolean
  onRetry?: () => void
  adding: boolean
  testingId?: string
  reports: Record<string, ExternalMcpTestReportDTO>
  onAddPreset: (preset: ExternalMcpPresetDTO) => void
  onAddByHand: () => void
  onToggle: (client: ExternalMcpClientDTO, enabled: boolean) => void
  onTest: (id: string) => void
  onRemove: (client: ExternalMcpClientDTO) => void
}

/**
 * Other services: the connected ones, then the ones that can be. A check is the redacted `:host-check`:
 * status, how many tools and how long it took, never a token, a token path or a local path.
 */
export function EcosystemConnectorsStrip({ presets, clients, loading = false, error = false, onRetry, adding, testingId, reports, onAddPreset, onAddByHand, onToggle, onTest, onRemove }: EcosystemConnectorsStripProps) {
  const t = useV3InteropT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const menu = useContextMenu<ExternalMcpClientDTO>()
  const [results, setResults] = useState<Record<string, HostCheckResultDTO>>({})
  const connected = new Set(clients.map((c) => c.id))
  const { ecosystem, design } = groupConnectorPresets(presets.filter((p) => !connected.has(p.id)))
  const checked = clients.filter((c) => results[c.id])
  const online = checked.filter((c) => results[c.id].status === 'online').length
  const chosen = menu.menu.data
  const toolCount = (n: number) => (zh ? `${n} 个工具` : `${n} ${n === 1 ? 'tool' : 'tools'}`)

  const merge = (items: HostCheckResultDTO[]) => setResults((prev) => ({ ...prev, ...Object.fromEntries(items.map((r) => [r.server_id, r])) }))
  const fail = (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('eco.checkFailed')) })
  const checkAllMut = useMutation({ mutationFn: () => hostCheckAllMcpClients(), onSuccess: (res) => merge(res.items ?? []), onError: fail })
  const checkOneMut = useMutation({ mutationFn: (id: string) => hostCheckMcpClient(id), onSuccess: (r) => merge([r]), onError: fail })
  const checking = (id: string) => checkAllMut.isPending || (checkOneMut.isPending && checkOneMut.variables === id)

  const stateOf = (client: ExternalMcpClientDTO) => {
    if (checking(client.id)) return { word: zh ? '检查中…' : 'Checking…' }
    if (testingId === client.id) return { word: zh ? '测试中…' : 'Testing…' }
    const status = results[client.id]?.status
    if (status) return { word: t(STATUS_KEY[status] ?? 'eco.statusError'), tone: STATUS_TONE[status] }
    return { word: t(client.enabled ? 'eco.statusIdle' : 'eco.statusDisabled') }
  }

  const offer = (preset: ExternalMcpPresetDTO) => (
    <div key={preset.id} className="weft-line" data-tall="" data-still="" data-testid={`external-mcp-preset-${preset.id}`}>
      <div className="weft-line-words"><b title={preset.name}>{serviceName(preset.name)}</b><small data-wrap="">{preset.description}</small></div>
      <div className="weft-line-facts"><span>{preset.transport === 'http' ? (zh ? '网址' : 'Address') : (zh ? '本机命令' : 'Command')}</span></div>
      <button type="button" className="weft-tool" data-testid={`eco-add-${preset.id}`} disabled={adding} onClick={() => onAddPreset(preset)}>
        <Plus size={14} /><span>{zh ? '连接' : 'Connect'}</span>
      </button>
    </div>
  )

  return (
    <>
      <Part name={zh ? '别的服务' : 'Other services'} count={clients.length || undefined}
        note={zh ? '接进来以后，内置 Agent 能用它们的工具。设成「先问我」时，改东西之前会先问你。' : 'The built-in Agent can use their tools. Set to “Ask first”, it asks before anything is changed.'}>
        {error ? (
          <Say tone="bad" role="alert" testId="external-mcp-error" icon={<AlertTriangle size={15} aria-hidden="true" />}>
            <span>{zh ? '读不到已接入的服务。' : 'The connected services could not be read.'}</span>
            <button type="button" className="weft-tool" onClick={onRetry}>{t('common.retry')}</button>
          </Say>
        ) : loading ? <p className="weft-part-none" aria-busy="true">{t('common.loading')}</p>
          : clients.length === 0 && <p className="weft-part-none">{zh ? '还没有接入别的服务。' : 'No other service is connected yet.'}</p>}
        {clients.map((client) => {
          const state = stateOf(client)
          const result = results[client.id]
          const report = reports[client.id]
          const title = serviceName(client.name)
          return (
            <Fragment key={client.id}>
              <div className="weft-line" data-tall="" data-testid={`external-mcp-row-${client.id}`} data-off={!client.enabled || undefined}
                onContextMenu={(e) => menu.openMenu(e, client)}>
                <div className="weft-line-words">
                  <b>{title}<em data-testid={`eco-status-${client.id}`} data-tone={state.tone}>{state.word}</em>{client.has_secret && <em>{zh ? '已存密钥' : 'Key saved'}</em>}</b>
                  <small>{client.transport === 'http' ? client.url : [client.command, ...(client.args ?? [])].join(' ')}</small>
                  {result?.status === 'online' && (
                    <small>{toolCount(result.tool_count)} · <span data-testid={`eco-latency-${client.id}`}>{result.latency_ms} ms</span></small>
                  )}
                  {result?.message && result.status !== 'online' && <small data-wrap="" data-tone="bad">{result.message}</small>}
                </div>
                <div className="weft-line-acts">
                  <button type="button" className="weft-icon-btn" data-testid={`external-mcp-more-${client.id}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${title}`}
                    onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 4, client) }}><Ellipsis size={16} /></button>
                </div>
                <Switch checked={client.enabled} ariaLabel={zh ? `开关 · ${title}` : `Toggle ${title}`} onCheckedChange={(enabled) => onToggle(client, enabled)} />
              </div>
              {report && (
                <div className="weft-opened" data-testid={`external-mcp-report-${client.id}`}>
                  <Say tone={report.ok ? 'good' : 'bad'} icon={report.ok ? <Check size={15} /> : <X size={15} />}>
                    <span>{report.ok ? `${toolCount(report.tool_count)} · ${report.latency_ms} ms` : report.error}</span>
                  </Say>
                  {report.tools?.length > 0 && (
                    <p className="mt-1.5 font-mono text-[12px] leading-5 text-[var(--ink-3)]">
                      {report.tools.slice(0, 8).map((tool) => (tool.read_only ? tool.name : `${tool.name}${zh ? '（会改数据）' : ' (writes)'}`)).join(' · ')}
                    </p>
                  )}
                </div>
              )}
            </Fragment>
          )
        })}
        <div className="weft-tail-line">
          <button type="button" className="weft-more" data-testid="external-mcp-add-btn" onClick={onAddByHand}><Plus size={14} />{zh ? '手动添加' : 'Add by hand'}</button>
          {clients.length > 0 && (
            <button type="button" className="weft-more" data-testid="eco-check-all" disabled={checkAllMut.isPending} onClick={() => checkAllMut.mutate()}>
              <RefreshCw size={14} className={checkAllMut.isPending ? 'motion-safe:animate-spin' : ''} />{zh ? '全部检查一遍' : 'Check all'}
            </button>
          )}
          {checked.length > 0 && <span data-testid="eco-summary">{t('eco.summary', { online, total: clients.length })}</span>}
          {clients.length > 0 && <span data-testid="eco-redacted">{t('eco.redacted')}</span>}
        </div>
      </Part>

      {ecosystem.length > 0 && (
        <Part name={t('eco.groupEcosystem')} count={ecosystem.length} note={t('eco.peersHint')} testId="eco-group-ecosystem">{ecosystem.map(offer)}</Part>
      )}
      {design.length > 0 && (
        <Part name={t('eco.groupDesign')} count={design.length} note={t('eco.toolsHint')} testId="eco-group-design">{design.map(offer)}</Part>
      )}

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen && serviceName(chosen.name)} testId="external-mcp-menu" items={chosen ? [
        { id: 'check', label: zh ? '检查在不在线' : 'Check it', icon: <Activity size={16} />, disabled: checking(chosen.id), onSelect: () => checkOneMut.mutate(chosen.id) },
        { id: 'test', label: zh ? '看看有哪些工具' : 'List its tools', icon: <Wrench size={16} />, disabled: testingId === chosen.id, onSelect: () => onTest(chosen.id) },
        { id: 'line', divider: true },
        { id: 'remove', label: zh ? '移除' : 'Remove', icon: <Trash2 size={16} />, danger: true, onSelect: () => onRemove(chosen) },
      ] : []} />
    </>
  )
}
