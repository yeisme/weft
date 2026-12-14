import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw, Upload } from 'lucide-react'
import { getVaultFacets } from '../api/endpoints/vault'
import { Skeleton } from '../components/ui/Skeleton'
import { useShellT } from '../i18n/m18ShellCopy'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'

export interface VaultOverviewPanelProps {
  onFilterByTag: (tag: string) => void
  onFilterByColor: (hex: string) => void
}

const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
] as const

const KIND_ORDER = ['image', 'document', 'audio', 'video', 'interactive'] as const

function hexToHue(hex: string): number {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return 0
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return 0
  let h: number
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return Math.round((h * 60 + 360) % 360)
}

export function VaultOverviewPanel({ onFilterByTag, onFilterByColor }: VaultOverviewPanelProps) {
  const st = useShellT()
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const { data: facets, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 15_000,
    retry: false,
  })

  const spectrumBins = useMemo(() => {
    const bins = Array.from({ length: 12 }, (_, idx) => ({
      deg: idx * 30,
      count: 0,
      hex: '',
    }))
    for (const hex of facets?.top_colors ?? []) {
      const hue = hexToHue(hex)
      const idx = Math.min(11, Math.floor(hue / 30))
      bins[idx].count += 1
      if (!bins[idx].hex) bins[idx].hex = hex
    }
    const maxCount = Math.max(1, ...bins.map((b) => b.count))
    return bins.map((b) => ({
      ...b,
      heightPct: b.count === 0 ? 12 : Math.max(20, Math.round((b.count / maxCount) * 100)),
    }))
  }, [facets?.top_colors])

  const mediaMix = useMemo(() => {
    const byKind = facets?.by_media_kind ?? {}
    const entries = KIND_ORDER.map((kind, index) => ({
      kind,
      count: byKind[kind] ?? 0,
      color: CHART_COLORS[index % CHART_COLORS.length],
    })).filter((item) => item.count > 0)
    const sum = entries.reduce((acc, item) => acc + item.count, 0)
    const radius = 36
    const circumference = 2 * Math.PI * radius
    let offset = 0
    return {
      sum,
      circumference,
      segments: entries.map((item) => {
        const ratio = sum > 0 ? item.count / sum : 0
        const dash = ratio * circumference
        const seg = {
          ...item,
          pct: Math.round(ratio * 100),
          dashArray: `${dash} ${circumference - dash}`,
          dashOffset: -offset,
        }
        offset += dash
        return seg
      }),
    }
  }, [facets?.by_media_kind])

  if (isLoading && !facets) {
    return (
      <div data-testid="vault-overview-panel" aria-busy="true" className="space-y-4 p-4">
        <Skeleton shape="line" w="55%" h={14} />
        <Skeleton shape="block" w="100%" h={56} radius={10} />
        <Skeleton shape="block" w="100%" h={108} radius={14} />
        <Skeleton shape="line" lines={3} />
      </div>
    )
  }

  const total = facets?.total ?? 0
  const topTags = (facets?.tags ?? []).slice(0, 8)

  const kindLabel = (kind: string) => {
    if (kind === 'image') return st('overviewKindImage')
    if (kind === 'document') return st('overviewKindDoc')
    if (kind === 'audio') return st('overviewKindAudio')
    if (kind === 'video') return st('overviewKindVideo')
    return st('overviewKindOther')
  }

  return (
    <div
      data-testid="vault-overview-panel"
      className="flex h-full flex-col gap-5 overflow-y-auto p-4 text-xs text-[var(--ink)]"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[var(--ink)]">{st('overviewTitle')}</h3>
        <span className="font-mono text-[11px] tabular-nums text-[var(--ink-2)]">
          {isError ? st('overviewUnavailable') : st('overviewCount', { count: total.toLocaleString() })}
        </span>
      </div>

      {isError ? (
        <div
          data-testid="vault-overview-error"
          role="status"
          className="flex flex-col items-center gap-2 rounded-[var(--radius-card,14px)] border border-[var(--danger)]/30 bg-[var(--danger-bg)]/45 px-4 py-6 text-center"
        >
          <p className="text-xs text-[var(--ink-2)]">{st('overviewError')}</p>
          <button
            type="button"
            data-testid="vault-overview-retry"
            onClick={() => void refetch()}
            className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            {st('overviewRetry')}
          </button>
        </div>
      ) : (
      <>
      <section className="space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
          {st('overviewSpectrum')}
        </div>
        <div className="flex h-12 items-end gap-1 rounded-[var(--radius-control,10px)] bg-[var(--bg-well)] p-2">
          {spectrumBins.map((bin) => (
            <button
              key={bin.deg}
              type="button"
              disabled={!bin.hex}
              title={bin.hex ? st('overviewHueHint', { deg: bin.deg, count: bin.count }) : undefined}
              aria-label={bin.hex ? st('overviewHueHint', { deg: bin.deg, count: bin.count }) : undefined}
              onClick={() => bin.hex && onFilterByColor(bin.hex)}
              className="flex h-full flex-1 items-end rounded-[3px] disabled:pointer-events-none cursor-pointer"
            >
              <span
                className="w-full rounded-[3px] transition-opacity hover:opacity-85"
                style={{
                  height: `${bin.heightPct}%`,
                  backgroundColor: bin.hex || 'var(--line)',
                  opacity: bin.count > 0 ? 1 : 0.35,
                }}
              />
            </button>
          ))}
        </div>
      </section>

      {mediaMix.segments.length > 0 && (
        <section className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
            {st('overviewTypes')}
          </div>
          <div className="flex items-center gap-4">
            <svg viewBox="0 0 96 96" className="h-24 w-24 shrink-0 -rotate-90" aria-hidden="true">
              <circle
                cx="48"
                cy="48"
                r="36"
                fill="none"
                stroke="var(--bg-well)"
                strokeWidth="12"
              />
              {mediaMix.segments.map((seg) => (
                <circle
                  key={seg.kind}
                  cx="48"
                  cy="48"
                  r="36"
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="12"
                  strokeDasharray={seg.dashArray}
                  strokeDashoffset={seg.dashOffset}
                />
              ))}
            </svg>
            <div className="min-w-0 flex-1 space-y-1.5">
              {mediaMix.segments.map((seg) => (
                <div key={seg.kind} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="flex min-w-0 items-center gap-1.5 text-[var(--ink-2)]">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="truncate">{kindLabel(seg.kind)}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[var(--ink)]">{seg.pct}%</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {topTags.length > 0 && (
        <section className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
            {st('overviewTopTags')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {topTags.map((tag) => {
              const clean = tag.value.replace(/^tag:/, '')
              return (
                <button
                  key={tag.value}
                  type="button"
                  onClick={() => onFilterByTag(clean)}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-chip,6px)] bg-[var(--bg-well)] px-2 py-1 text-[11px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <span>#{clean}</span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                    {tag.count}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}
      </>
      )}

      {!daemonReadonly && (
        <button
          type="button"
          onClick={() => openCaptureModal('local')}
          className="mt-auto flex flex-col items-center justify-center gap-1.5 rounded-[var(--radius-card,14px)] border border-dashed border-[var(--line-control)] bg-[var(--bg-well)]/60 px-4 py-5 text-center transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <Upload className="h-4 w-4 text-[var(--ink-2)]" />
          <span className="text-xs font-medium text-[var(--ink)]">{st('overviewDropHint')}</span>
          <span className="font-mono text-[10px] text-[var(--ink-3)]">
            {st('overviewDropShortcut')}
          </span>
        </button>
      )}
    </div>
  )
}
