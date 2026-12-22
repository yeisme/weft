import { useState, type CSSProperties } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Plus, RefreshCw, ShieldCheck } from 'lucide-react'
import type { ExternalMcpClientDTO, ExternalMcpPresetDTO } from '../../api/endpoints/mcpClients'
import { hostCheckAllMcpClients, hostCheckMcpClient, type HostCheckResultDTO } from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Button } from '../../components/ui/Button'
import { useV3InteropT, type V3InteropKey, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { StatusLed } from './V3Primitives'
import { groupConnectorPresets, ledStateForStatus, type LedState } from './v3InteropModel'
import './v3InteropCraft.css'

const STATUS_KEY: Record<string, V3InteropKey> = {
  online: 'eco.statusOnline',
  offline: 'eco.statusOffline',
  error: 'eco.statusError',
  disabled: 'eco.statusDisabled',
}

interface EcosystemConnectorsStripProps {
  presets: ExternalMcpPresetDTO[]
  clients: ExternalMcpClientDTO[]
  adding: boolean
  onAddPreset: (preset: ExternalMcpPresetDTO) => void
}

/** What one connector shows and does; the peer card and the ledger row are two layouts of it. */
interface ConnectorView {
  preset: ExternalMcpPresetDTO
  /** Every preset is an MCP server, so the " MCP" suffix is dropped from the visible name. */
  title: string
  index: number
  led: LedState
  label: string
  configured: boolean
  checking: boolean
  adding: boolean
  result?: HostCheckResultDTO
  t: V3InteropT
  onAdd: () => void
  onCheck: () => void
}

/**
 * The curated external MCP presets. The Yeisme ecosystem is drawn as what it is, a bus: Weft at the head
 * of one wire with the five sibling apps hanging from their own nodes (in a narrow column the wire goes and
 * each lamp moves into its card). Design & engineering tools sit in a denser ledger. During a check a light
 * runs along the wire and the lamps breathe. Every check is the redacted `:host-check`: status, tool count
 * and latency only, never a token, token path or local path.
 */
export function EcosystemConnectorsStrip({ presets, clients, adding, onAddPreset }: EcosystemConnectorsStripProps) {
  const t = useV3InteropT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [results, setResults] = useState<Record<string, HostCheckResultDTO>>({})
  const { ecosystem, design } = groupConnectorPresets(presets)
  const configured = new Set(clients.map((c) => c.id))
  const configuredPresets = presets.filter((p) => configured.has(p.id))
  const checked = configuredPresets.filter((p) => results[p.id])
  const online = checked.filter((p) => results[p.id]?.status === 'online').length

  const merge = (items: HostCheckResultDTO[]) =>
    setResults((prev) => ({ ...prev, ...Object.fromEntries(items.map((r) => [r.server_id, r])) }))
  const fail = (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('eco.checkFailed')) })
  const checkAllMut = useMutation({
    mutationFn: () => hostCheckAllMcpClients(),
    onSuccess: (res) => merge(res.items ?? []),
    onError: fail,
  })
  const checkOneMut = useMutation({
    mutationFn: (id: string) => hostCheckMcpClient(id),
    onSuccess: (r) => merge([r]),
    onError: fail,
  })

  const viewOf = (preset: ExternalMcpPresetDTO, index: number): ConnectorView => {
    const isConfigured = configured.has(preset.id)
    const checking = (checkOneMut.isPending && checkOneMut.variables === preset.id) || (checkAllMut.isPending && isConfigured)
    const result = results[preset.id]
    return {
      preset,
      index,
      title: preset.name.replace(/\s+MCP$/, ''),
      configured: isConfigured,
      checking,
      adding,
      result,
      led: checking ? 'checking' : isConfigured ? ledStateForStatus(result?.status) : 'idle',
      label: !isConfigured ? t('eco.statusAbsent') : result ? t(STATUS_KEY[result.status] ?? 'eco.statusError') : t('eco.statusIdle'),
      t,
      onAdd: () => onAddPreset(preset),
      onCheck: () => checkOneMut.mutate(preset.id),
    }
  }

  return (
    <div data-testid="ecosystem-connectors" className="@container space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="at-kicker">{t('eco.title')}</div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="eco-redacted"
            title={t('eco.redactedHint')}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--ok)]"
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            {t('eco.redacted')}
          </span>
          {checked.length > 0 && (
            <span data-testid="eco-summary" className="at-folio">
              {t('eco.summary', { online, total: configuredPresets.length })}
            </span>
          )}
          <Button
            size="xs"
            data-testid="eco-check-all"
            disabled={checkAllMut.isPending || configuredPresets.length === 0}
            onClick={() => checkAllMut.mutate()}
          >
            <RefreshCw className={`h-3 w-3 ${checkAllMut.isPending ? 'motion-safe:animate-spin' : ''}`} />
            <span>{t('eco.checkAll')}</span>
          </Button>
        </div>
      </div>

      {ecosystem.length > 0 && (
        <div data-testid="eco-group-ecosystem" className="space-y-3">
          <GroupHead label={t('eco.groupEcosystem')} count={ecosystem.length} hint={t('eco.peersHint')} />
          {/* One wire from 900px of this column; two or one plain columns below that. */}
          <div className="relative @min-[900px]:pl-12">
            <span
              aria-hidden="true"
              data-lit="true"
              className="v3-keycap absolute left-0 top-0 hidden h-8 w-8 items-center justify-center rounded-[8px] font-mono text-[11px] font-semibold @min-[900px]:flex"
            >
              W
            </span>
            <div
              className="relative grid grid-cols-1 gap-2 @min-[520px]:grid-cols-2 @min-[900px]:grid-cols-[repeat(var(--v3-n),minmax(0,1fr))]"
              style={{ '--v3-n': ecosystem.length } as CSSProperties}
            >
              {/* Runs from the hub key (16px to the left) to the last node, 19px into the last column. */}
              <span
                aria-hidden="true"
                data-active={checkAllMut.isPending || checkOneMut.isPending}
                className="v3-sweep absolute -left-4 top-[15px] hidden h-px bg-[var(--line-strong)] @min-[900px]:block"
                style={{ right: `calc((100% - ${(ecosystem.length - 1) * 8}px) / ${ecosystem.length} - 19px)` }}
              />
              {ecosystem.map((p, idx) => (
                <PeerCard key={p.id} {...viewOf(p, idx)} wide={ecosystem.length % 2 === 1 && idx === ecosystem.length - 1} />
              ))}
            </div>
          </div>
        </div>
      )}

      {design.length > 0 && (
        <div data-testid="eco-group-design" className="space-y-2">
          <GroupHead label={t('eco.groupDesign')} count={design.length} hint={t('eco.toolsHint')} />
          <div className="grid grid-cols-1 gap-x-6 @md:grid-cols-2 @3xl:grid-cols-3">
            {design.map((p, idx) => (
              <ToolRow key={p.id} {...viewOf(p, idx)} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function GroupHead({ label, count, hint }: { label: string; count: number; hint: string }) {
  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-semibold text-[var(--ink)]">{label}</span>
        <span className="at-folio">{count}</span>
        <span aria-hidden="true" className="at-rule min-w-6 flex-1" />
      </div>
      <p className="at-caption">{hint}</p>
    </div>
  )
}

/** A sibling app hanging from its node on the bus; `wide` lets the last of an odd set fill the two-column row. */
function PeerCard({ wide, ...v }: ConnectorView & { wide: boolean }) {
  return (
    <div
      data-testid={`external-mcp-preset-${v.preset.id}`}
      data-configured={v.configured}
      style={{ '--v3-i': v.index } as CSSProperties}
      className={`v3-rise at-paper relative flex min-w-0 flex-col gap-2 rounded-[12px] border bg-[var(--bg-surface)] p-3 @min-[900px]:mt-9 ${
        v.configured ? 'border-[var(--line-strong)]' : 'border-[var(--line)]'
      } ${wide ? '@min-[520px]:col-span-2 @min-[900px]:col-span-1' : ''}`}
    >
      <span aria-hidden="true" className="absolute -top-[21px] left-[19px] hidden h-[20px] w-px bg-[var(--line-strong)] @min-[900px]:block" />
      <span className="v3-node absolute left-2 top-[17px] @min-[900px]:-top-[29px] @min-[900px]:left-3">
        <StatusLed state={v.led} label={v.label} replayKey={v.result?.checked_at} />
      </span>
      <div className="min-w-0 space-y-1 pl-4 @min-[900px]:pl-0">
        <div className="at-title truncate text-[14px]" title={v.preset.name}>
          {v.title}
        </div>
        <ConnectorMeta {...v} />
      </div>
      <p className="at-caption line-clamp-3">{v.preset.description}</p>
      <CheckMessage {...v} />
      <div className="mt-auto pt-0.5">
        <ConnectorAction {...v} />
      </div>
    </div>
  )
}

/** A design or engineering tool as one ledger line. */
function ToolRow(v: ConnectorView) {
  return (
    <div
      data-testid={`external-mcp-preset-${v.preset.id}`}
      data-configured={v.configured}
      style={{ '--v3-i': v.index } as CSSProperties}
      className="v3-rise flex min-w-0 items-start gap-2 border-b border-[var(--line)] py-2.5"
    >
      <span className="flex h-[18px] w-[15px] shrink-0 items-center justify-center">
        <StatusLed state={v.led} label={v.label} replayKey={v.result?.checked_at} />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="truncate text-[12px] font-semibold leading-[18px] text-[var(--ink)]" title={v.preset.name}>
          {v.title}
        </div>
        <ConnectorMeta {...v} />
        <p className="at-caption line-clamp-1" title={v.preset.description}>
          {v.preset.description}
        </p>
        <CheckMessage {...v} />
      </div>
      <ConnectorAction {...v} quiet />
    </div>
  )
}

/** Transport and status; an online connector adds its redacted readout (a failed one has no figures worth reading). */
function ConnectorMeta({ preset, label, configured, result, t }: ConnectorView) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[var(--ink-3)]">
      <span className="font-mono uppercase tracking-[0.06em]">{preset.transport}</span>
      <span aria-hidden="true">·</span>
      <span data-testid={`eco-status-${preset.id}`} className={configured ? 'font-medium text-[var(--ink-2)]' : ''}>
        {label}
      </span>
      {configured && result?.status === 'online' && (
        <>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{t('eco.tools', { count: result.tool_count })}</span>
          <span aria-hidden="true">·</span>
          <span data-testid={`eco-latency-${preset.id}`} className="font-mono tabular-nums">
            {result.latency_ms} ms
          </span>
          <ShieldCheck role="img" aria-label={t('eco.redacted')} className="h-3 w-3 text-[var(--ok)]" />
        </>
      )}
    </div>
  )
}

function CheckMessage({ configured, result }: ConnectorView) {
  if (!configured || !result?.message || result.status === 'online') return null
  return (
    <p className="truncate font-mono text-[10px] text-[var(--ink-3)]" title={result.message}>
      {result.message}
    </p>
  )
}

function ConnectorAction({ preset, configured, checking, adding, t, onAdd, onCheck, quiet = false }: ConnectorView & { quiet?: boolean }) {
  const variant = quiet ? 'ghost' : 'secondary'
  return configured ? (
    <Button size="xs" variant={variant} data-testid={`eco-check-${preset.id}`} disabled={checking} onClick={onCheck}>
      {t('eco.check')}
    </Button>
  ) : (
    <Button size="xs" variant={variant} data-testid={`eco-add-${preset.id}`} disabled={adding} onClick={onAdd}>
      <Plus className="h-3 w-3" />
      <span>{t('eco.connect')}</span>
    </Button>
  )
}
