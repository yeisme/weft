import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Radio } from 'lucide-react'
import {
  checkConnectHost,
  listConnectHosts,
  previewConnectHost,
  v3InteropQueryKeys,
  type ConnectHostCheckDTO,
  type ConnectHostSpecDTO,
  type ConnectPreviewOptions,
} from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Skeleton } from '../../components/ui/Skeleton'
import { Switch } from '../../components/ui/Switch'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { CapabilityStamps, ConfigWell, DshSafeguard, FormFieldSheet, HostBay } from './HostConnectParts'
import { FilterChips, SectionHead, StatusLed } from './V3Primitives'
import {
  countHostRegions,
  filterHostsByRegion,
  groupHostsByTier,
  hostMonogram,
  ledStateForStatus,
  type HostRegionFilter,
} from './v3InteropModel'
import './v3InteropCraft.css'

interface HostCheckEntry {
  result: ConnectHostCheckDTO
  at: number
}

/**
 * `/ai?tab=mcp` → Host connect, a switchboard: the 14 hosts sit in three patch bays by how they render
 * MCP Apps (native, bridged, text fallback), and the chosen one goes onto an inspection bench with its
 * capability stamps, the dry-run config under a file tab (Doubao: a guided form sheet; DSH: the
 * web-profile seal) and a live host-check probe. The switches carry over while the user browses hosts.
 */
export function HostConnectPanel() {
  const t = useV3InteropT()
  const [region, setRegion] = useState<HostRegionFilter>('all')
  const [selectedId, setSelectedId] = useState('')
  const [opts, setOpts] = useState<ConnectPreviewOptions>({ http_mode: false, allow_write: false, toolset: 'full' })
  const hostsQuery = useQuery({
    queryKey: v3InteropQueryKeys.connectHosts,
    queryFn: ({ signal }) => listConnectHosts(signal),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const hosts = useMemo(() => hostsQuery.data?.hosts ?? [], [hostsQuery.data])
  const counts = countHostRegions(hosts)
  const visible = filterHostsByRegion(hosts, region)
  const bays = groupHostsByTier(visible)
  // The bench follows the matrix's reading order, so with no pick yet it shows the first key of the first bay.
  const selected = visible.find((h) => h.id === selectedId) ?? bays[0]?.hosts[0] ?? null
  const bayStarts = bays.map((_, i) => bays.slice(0, i).reduce((n, b) => n + b.hosts.length, 0))

  return (
    <section
      data-testid="host-connect-panel"
      className="l8-ai-module space-y-4 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <SectionHead
        kicker={t('connect.kicker', { count: counts.all })}
        title={t('connect.title')}
        standfirst={t('connect.standfirst')}
        actions={
          <FilterChips
            value={region}
            onChange={setRegion}
            ariaLabel={t('connect.filterAria')}
            testIdPrefix="connect-filter"
            options={[
              { value: 'all', label: t('connect.filterAll'), count: counts.all },
              { value: 'overseas', label: t('connect.filterOverseas'), count: counts.overseas },
              { value: 'domestic', label: t('connect.filterDomestic'), count: counts.domestic },
            ]}
          />
        }
      />
      {hostsQuery.isError && (
        <PartialDataNotice
          testId="connect-hosts-error"
          body={t('common.unavailable')}
          retryLabel={t('common.retry')}
          onRetry={() => void hostsQuery.refetch()}
        />
      )}
      {/* Leaf container: switchboard and bench follow this column, not the window. Side by side from
          880px; a key needs ~180px, so every bay holds 2-3 columns at every width. */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-5 @min-[880px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div data-testid="connect-host-matrix" className="min-w-0 space-y-4">
            {hostsQuery.isLoading && (
              <div className="grid grid-cols-1 gap-1.5 @min-[420px]:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} shape="block" h={48} radius={11} />
                ))}
              </div>
            )}
            {!hostsQuery.isLoading && visible.length === 0 && <p className="at-caption">{t('connect.empty')}</p>}
            {bays.map((bay, i) => (
              <HostBay
                key={bay.tier}
                tier={bay.tier}
                hosts={bay.hosts}
                selectedId={selected?.id}
                startIndex={bayStarts[i]}
                t={t}
                onSelect={setSelectedId}
              />
            ))}
          </div>
          {selected ? (
            <HostBench key={selected.id} host={selected} opts={opts} onOpts={setOpts} t={t} />
          ) : (
            !hostsQuery.isLoading && <p className="at-caption">{t('connect.pickHost')}</p>
          )}
        </div>
      </div>
    </section>
  )
}

function HostBench({
  host,
  opts,
  onOpts,
  t,
}: {
  host: ConnectHostSpecDTO
  opts: ConnectPreviewOptions
  onOpts: (next: ConnectPreviewOptions) => void
  t: V3InteropT
}) {
  const pushToast = useUIStore((s) => s.pushToast)
  const [check, setCheck] = useState<HostCheckEntry | null>(null)
  const isForm = host.format === 'form'

  const previewQuery = useQuery({
    queryKey: v3InteropQueryKeys.connectPreview(host.id, opts),
    queryFn: ({ signal }) => previewConnectHost(host.id, opts, signal),
    placeholderData: (prev) => prev,
    retry: false,
  })
  const plan = previewQuery.data

  const checkMut = useMutation({
    mutationFn: () => checkConnectHost(host.id),
    onSuccess: (result) => setCheck({ result, at: Date.now() }),
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, t('connect.checkFailed')) }),
  })

  return (
    <section
      data-testid="connect-detail"
      aria-label={host.name}
      className="v3-swap at-sheet min-w-0 self-start overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] @min-[880px]:sticky @min-[880px]:top-4"
    >
      <header className="space-y-3 border-b border-[var(--line)] px-4 pb-3.5 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="at-kicker">
            {host.category === 'domestic' ? t('connect.filterDomestic') : t('connect.filterOverseas')} · {host.transport}
          </div>
          <Badge tone="neutral" dot>
            {t('connect.dryRun')}
          </Badge>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          <span
            data-lit="true"
            aria-hidden="true"
            className="v3-keycap flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] font-mono text-[12px] font-semibold"
          >
            {hostMonogram(host.name)}
          </span>
          <h4 className="at-section min-w-0 truncate">{host.name}</h4>
        </div>
        <CapabilityStamps host={host} t={t} />
      </header>

      <div className="space-y-3 p-4">
        {host.id === 'dsh' && <DshSafeguard t={t} />}

        {!isForm && (
          <div className="grid gap-2 @min-[560px]:grid-cols-2 @min-[880px]:grid-cols-1 @min-[1180px]:grid-cols-2">
            <Switch
              layout="row"
              checked={Boolean(opts.http_mode)}
              onCheckedChange={(http_mode) => onOpts({ ...opts, http_mode })}
              label={t('connect.httpMode')}
              description={t('connect.httpModeHint')}
              dataTestId="connect-http-mode"
            />
            <Switch
              layout="row"
              checked={Boolean(opts.allow_write)}
              onCheckedChange={(allow_write) => onOpts({ ...opts, allow_write })}
              label={t('connect.allowWrite')}
              description={t('connect.allowWriteHint')}
              dataTestId="connect-allow-write"
            />
            <div className="col-span-full flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[var(--ink)]">{t('connect.toolset')}</span>
              <CustomSelect
                value={opts.toolset ?? 'full'}
                onChange={(toolset) => onOpts({ ...opts, toolset })}
                size="sm"
                className="w-52"
                ariaLabel={t('connect.toolset')}
                dataTestId="connect-toolset"
                options={[
                  { value: 'full', label: t('connect.toolsetFull') },
                  { value: 'core', label: t('connect.toolsetCore') },
                  { value: 'creator', label: t('connect.toolsetCreator') },
                ]}
              />
            </div>
          </div>
        )}

        {previewQuery.isError && !plan && (
          <PartialDataNotice
            testId="connect-preview-error"
            body={formatActionError(previewQuery.error, t('connect.previewFailed')).description ?? t('connect.previewFailed')}
            retryLabel={t('common.retry')}
            onRetry={() => void previewQuery.refetch()}
          />
        )}
        {!plan && previewQuery.isLoading && <Skeleton shape="block" h={140} radius={12} />}
        {plan &&
          (isForm || (plan.print_form_fields?.length ?? 0) > 0 ? (
            <FormFieldSheet plan={plan} t={t} />
          ) : (
            <ConfigWell plan={plan} path={host.config_path_hint} t={t} />
          ))}
      </div>

      {/* The probe: a wire from the button to the readout; a light runs along it while the check is out. */}
      <footer className="flex items-start gap-3 border-t border-[var(--line)] px-4 py-3">
        <Button size="xs" data-testid="connect-host-check-btn" disabled={checkMut.isPending} onClick={() => checkMut.mutate()}>
          <Radio className="h-3 w-3" />
          <span>{t('connect.check')}</span>
        </Button>
        <div
          data-testid={!checkMut.isPending && check ? 'connect-check-result' : undefined}
          aria-live="polite"
          className="min-w-0 flex-1 space-y-1"
        >
          <div className="flex h-6 items-center gap-2">
            <span aria-hidden="true" data-active={checkMut.isPending} className="v3-sweep h-px min-w-8 flex-1 bg-[var(--line-strong)]" />
            {checkMut.isPending ? (
              <span className="inline-flex shrink-0 items-center gap-2 text-[11px] text-[var(--ink-2)]">
                <StatusLed state="checking" />
                {t('connect.checking')}
              </span>
            ) : (
              check && (
                <span key={check.at} className="v3-rise inline-flex shrink-0 items-center gap-2">
                  <StatusLed state={ledStateForStatus(check.result.status)} label={check.result.status} replayKey={String(check.at)} />
                  <span className="font-mono text-[11px] font-semibold text-[var(--ink)]">{check.result.status}</span>
                </span>
              )
            )}
          </div>
          {!checkMut.isPending && check ? (
            <div className="space-y-0.5">
              <div className="at-folio">
                {t('connect.protocol')} {check.result.protocol} · {t('connect.version')} {check.result.version}
              </div>
              <p className="at-caption">{check.result.hint}</p>
            </div>
          ) : (
            !checkMut.isPending && <p className="at-caption">{t('connect.probeIdle')}</p>
          )}
        </div>
      </footer>
    </section>
  )
}
