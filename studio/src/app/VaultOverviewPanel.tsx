import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, RefreshCw, Upload } from 'lucide-react'
import { getVaultFacets } from '../api/endpoints/vault'
import type { MediaKind } from '../api/types.gen'
import { Skeleton } from '../components/ui/Skeleton'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'

export interface VaultOverviewPanelProps {
  onFilterByTag: (tag: string) => void
  onFilterByColor: (hex: string) => void
  onFilterByKind?: (kind: MediaKind) => void
}

const KIND_ORDER = ['image', 'document', 'audio', 'video', 'interactive'] as const
const sectionTitle = 'mb-2.5 text-[12px] font-semibold text-[var(--ink)]'

export function VaultOverviewPanel({ onFilterByTag, onFilterByColor, onFilterByKind }: VaultOverviewPanelProps) {
  const st = useShellT()
  const { t } = useI18n()
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const { data: facets, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 15_000,
    retry: false,
  })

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

  // Facets cover the library, independent of any filters on the current grid.
  const unavailable = isError || !facets || !Number.isFinite(facets.total)
  const topTags = (facets?.tags ?? []).slice(0, 8)
  const colors = [...new Set((facets?.top_colors ?? []).filter(hex => /^#[\da-f]{6}$/i.test(hex)))]
  const labels = {
    image: st('overviewKindImage'), document: st('overviewKindDoc'), audio: st('overviewKindAudio'),
    video: st('overviewKindVideo'), interactive: t('media.interactive'),
  }
  const mix = KIND_ORDER.map((kind, i) => ({
    kind, count: facets?.by_media_kind?.[kind] ?? 0, color: `var(--chart-${i + 1})`,
  })).filter(item => item.count > 0).sort((a, b) => b.count - a.count)

  const share = (count: number) => facets && facets.total > 0 ? `${Math.round(count / facets.total * 100)}%` : '—'

  return (
    <div
      data-testid="vault-overview-panel"
      className="@container flex h-full flex-col gap-5 overflow-y-auto p-3 text-xs text-[var(--ink)]"
    >
      <div className="at-card at-bound at-stack flex shrink-0 flex-col gap-4 py-4 pr-4">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="at-title">{t('folder.allAssetsRoot')}</h3>
          <span className="font-mono text-[13px] tabular-nums text-[var(--ink-2)]">
            {unavailable ? st('overviewUnavailable') : st('overviewCount', { count: facets.total.toLocaleString() })}
          </span>
        </header>

        {unavailable ? (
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
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium hover:border-[var(--line-strong)]"
            >
              <RefreshCw className="h-3 w-3" />
              {st('overviewRetry')}
            </button>
          </div>
        ) : (
          <>
            {mix.length > 0 && (
              <section>
                <h4 className={sectionTitle}>{st('overviewTypes')}</h4>
                <div className="mb-2 flex h-2.5 gap-0.5 overflow-hidden rounded-sm bg-[var(--bg-well)]" aria-hidden="true">
                  {mix.map(({ kind, count, color }) => (
                    <span key={kind} className="min-w-px" style={{ flex: count, backgroundColor: color }} />
                  ))}
                </div>
                <div className="grid gap-x-5 @min-[440px]:grid-cols-2">
                  {mix.map(({ kind, count, color }) => (
                    <button
                      type="button"
                      key={kind}
                      aria-label={`${labels[kind]} · ${st('overviewCount', { count: count.toLocaleString() })} · ${share(count)}`}
                      disabled={!onFilterByKind}
                      onClick={() => onFilterByKind?.(kind)}
                      className="group -mx-1 flex min-h-8 items-center gap-2 rounded-md px-1 text-[var(--ink-2)] enabled:cursor-pointer enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--ink)]"
                    >
                      <span className="size-2 rounded-sm" style={{ backgroundColor: color }} />
                      {labels[kind]}
                      {onFilterByKind && <ArrowUpRight aria-hidden className="size-3 text-[var(--signal)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />}
                      <span className="ml-auto font-mono tabular-nums text-[var(--ink)]">{count.toLocaleString()}</span>
                      <span className="w-10 text-right font-mono text-[11px] tabular-nums text-[var(--ink-3)]">
                        {share(count)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {colors.length > 0 && (
              <section className="border-t border-[var(--line)] pt-4">
                <h4 className={sectionTitle}>{st('overviewSpectrum')}</h4>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(24px,1fr))] gap-1">
                  {colors.map(hex => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={hex}
                      title={hex}
                      onClick={() => onFilterByColor(hex)}
                      className="h-9 cursor-pointer rounded border border-[var(--line)] hover:outline-2 hover:outline-offset-1 hover:outline-[var(--ink)]"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </section>
            )}

            {topTags.length > 0 && (
              <section className="border-t border-[var(--line)] pt-4">
                <h4 className={sectionTitle}>{st('overviewTopTags')}</h4>
                <div className="flex flex-wrap gap-1.5">
                  {topTags.map(tag => {
                    const clean = tag.value.replace(/^tag:/, '')
                    return (
                      <button
                        key={tag.value}
                        type="button"
                        title={clean}
                        aria-label={`#${clean} · ${st('overviewCount', { count: tag.count.toLocaleString() })}`}
                        onClick={() => onFilterByTag(clean)}
                        className="inline-flex min-h-7 max-w-full cursor-pointer items-center gap-2 rounded-[var(--radius-chip,6px)] bg-[var(--bg-well)] px-2 text-[var(--ink-2)] hover:bg-[var(--signal-bg)] hover:text-[var(--signal)]"
                      >
                        <span className="truncate">#{clean}</span>
                        <span className="font-mono text-[11px] tabular-nums text-[var(--ink-3)]">{tag.count}</span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )}
            {facets.total === 0 && !daemonReadonly && (
              <p className="leading-relaxed text-[var(--ink-2)]">{t('library.emptyDesc')}</p>
            )}
          </>
        )}
      </div>

      {!daemonReadonly && (
        <button
          type="button"
          onClick={() => openCaptureModal('local')}
          className="at-well mt-auto flex min-h-12 shrink-0 cursor-pointer flex-wrap items-center gap-2 rounded-[var(--radius-control,10px)] border border-dashed border-[var(--line-control)] px-3 py-2 text-left hover:border-[var(--signal)] hover:bg-[var(--signal-bg)]"
        >
          <Upload className="size-4 text-[var(--signal)]" />
          <span className="font-medium">{st('overviewDropHint')}</span>
          <span className="ml-auto text-[11px] text-[var(--ink-3)]">{st('overviewDropShortcut')}</span>
        </button>
      )}
    </div>
  )
}
