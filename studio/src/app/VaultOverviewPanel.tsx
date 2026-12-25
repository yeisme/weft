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
const sectionTitle = 'mb-2 text-[12px] leading-[18px] font-semibold text-[var(--ink-3)]'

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
      className="@container flex h-full flex-col gap-6 overflow-y-auto px-5 pt-3 pb-5 text-[13px] text-[var(--ink)]"
    >
      <div className="flex shrink-0 flex-col gap-6">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="at-title">{t('folder.allAssetsRoot')}</h3>
          <span className="text-[13px] tabular-nums text-[var(--ink-2)]">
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
                <div className="mb-2 flex h-2 gap-0.5 overflow-hidden rounded-full bg-[var(--bg-well)]" aria-hidden="true">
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
                      className="group -mx-2 flex min-h-9 items-center gap-2.5 rounded-lg px-2 text-[var(--ink)] enabled:cursor-pointer enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--ink)]"
                    >
                      <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
                      {labels[kind]}
                      {onFilterByKind && <ArrowUpRight aria-hidden className="size-3 text-[var(--signal)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />}
                      <span className="ml-auto tabular-nums text-[var(--ink)]">{count.toLocaleString()}</span>
                      <span className="w-10 text-right text-[12px] tabular-nums text-[var(--ink-3)]">
                        {share(count)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {colors.length > 0 && (
              <section>
                <h4 className={sectionTitle}>{st('overviewSpectrum')}</h4>
                <div className="flex flex-wrap gap-2">
                  {colors.map(hex => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={hex}
                      title={hex}
                      onClick={() => onFilterByColor(hex)}
                      className="weft-swatch"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </section>
            )}

            {topTags.length > 0 && (
              <section>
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
                        className="weft-chip max-w-full"
                      >
                        <span className="truncate">#{clean}</span>
                        <span className="text-[12px] tabular-nums text-[var(--ink-3)]">{tag.count}</span>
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
          className="mt-auto flex min-h-12 shrink-0 cursor-pointer flex-wrap items-center gap-2.5 rounded-[var(--radius-card)] border border-dashed border-[var(--line-control)] px-4 py-2 text-left text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
        >
          <Upload className="size-4" />
          <span className="font-medium">{st('overviewDropHint')}</span>
          <span className="ml-auto text-[12px] text-[var(--ink-3)]">{st('overviewDropShortcut')}</span>
        </button>
      )}
    </div>
  )
}
