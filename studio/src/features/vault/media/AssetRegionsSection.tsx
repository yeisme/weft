import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, Check, Copy, MapPin, Plus, Square, Trash2 } from 'lucide-react'
import {
  deleteAssetRegion,
  formatRegionMention,
  formatRegionRef,
  listAssetRegions,
  regionQueryKeys,
} from '../../../api/endpoints/regions'
import type { AssetDTO, AssetRegionDTO } from '../../../api/types.gen'
import { Tooltip } from '../../../components/ui/Tooltip'
import { host } from '../../../host'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { useUIStore } from '../../../state/ui'
import { contrastInkForHex } from './colorSpace'
import { isSandboxedHtmlOrSvg, resolveAssetMediaKind } from './mediaKind'

export interface AssetRegionsSectionProps {
  asset: AssetDTO
  readOnly: boolean
  activeRegionId?: string | null
  onFocusRegion?: (region: AssetRegionDTO) => void
  onEnterRegionMode?: () => void
  onOpenLightbox?: (asset: AssetDTO) => void
  onAfterMentionRegion?: () => void
}

async function copyTextSafe(text: string): Promise<void> {
  try {
    await host.copyText(text)
  } catch {
    await navigator.clipboard?.writeText?.(text)
  }
}

/**
 * Inspector "Regions" list: click focuses region in Lightbox, 1-click copies
 * `weft://asset/<id>#region=<rid>`, and 1-click hands off an `@Agent` mention.
 */
export function AssetRegionsSection({
  asset,
  readOnly,
  activeRegionId,
  onFocusRegion,
  onEnterRegionMode,
  onOpenLightbox,
  onAfterMentionRegion,
}: AssetRegionsSectionProps) {
  const rc = useRegionCompanionT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const sendAssetToAgent = useUIStore((s) => s.sendAssetToAgent)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const mediaKind = resolveAssetMediaKind(asset)
  const supportsRegions = mediaKind === 'image' && !isSandboxedHtmlOrSvg(asset.blob?.mime, mediaKind)

  const regionsQuery = useQuery({
    queryKey: regionQueryKeys.byAsset(asset.id),
    queryFn: ({ signal }) => listAssetRegions(asset.id, signal),
    enabled: supportsRegions,
    retry: false,
    staleTime: 15_000,
  })

  if (!supportsRegions) return null

  const regions = regionsQuery.data ?? []

  const handleCopyRef = async (region: AssetRegionDTO) => {
    const ref = formatRegionRef(asset.id, region.id)
    await copyTextSafe(ref)
    setCopiedId(region.id)
    pushToast({ tone: 'success', title: rc('regions.copiedRef', { ref }) })
    window.setTimeout(() => setCopiedId((prev) => (prev === region.id ? null : prev)), 1400)
  }

  const handleMentionAgent = (region: AssetRegionDTO, label: string) => {
    const mention = formatRegionMention(asset.id, region.id, label)
    const prompt = rc('regions.mentionPrompt', { mention })
    sendAssetToAgent(asset.id, prompt)
    pushToast({ tone: 'info', title: rc('regions.mentionSent') })
    onAfterMentionRegion?.()
  }

  const handleDelete = async (region: AssetRegionDTO) => {
    if (readOnly || deletingId) return
    setDeletingId(region.id)
    try {
      await deleteAssetRegion(asset.id, region.id)
      await qc.invalidateQueries({ queryKey: regionQueryKeys.byAsset(asset.id) })
      pushToast({ tone: 'info', title: rc('region.deleted') })
    } catch {
      pushToast({ tone: 'error', title: rc('region.deleteFailed') })
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section data-testid="inspector-regions-section" className="border-b border-[var(--line)] py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-[var(--ink-2)]">{rc('regions.heading')}</span>
          {regions.length > 0 && (
            <span
              data-testid="inspector-regions-count"
              className="rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--ink-2)]"
            >
              {rc('regions.count', { count: regions.length })}
            </span>
          )}
        </div>
        {!readOnly && (onEnterRegionMode || onOpenLightbox) && (
          <button
            type="button"
            data-testid="inspector-regions-add"
            onClick={() => (onEnterRegionMode ? onEnterRegionMode() : onOpenLightbox?.(asset))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-chip,6px)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-3 w-3" />
            <span>{rc('regions.addInLightbox')}</span>
          </button>
        )}
      </div>

      {regionsQuery.isError ? (
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--danger)]">
          <span>{rc('regions.loadError')}</span>
          <button
            type="button"
            onClick={() => void regionsQuery.refetch()}
            className="cursor-pointer text-[var(--signal)] hover:underline"
          >
            {rc('regions.retry')}
          </button>
        </div>
      ) : regions.length === 0 ? (
        <p data-testid="inspector-regions-empty" className="text-[11px] leading-relaxed text-[var(--ink-3)]">
          {rc('regions.empty')}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {regions.map((region, idx) => {
            const label =
              region.label ||
              (region.kind === 'pin'
                ? rc('region.defaultPinLabel', { index: idx + 1 })
                : rc('region.defaultLabel', { index: idx + 1 }))
            const isActive = region.id === activeRegionId
            const coords = `${Math.round(region.x * 100)}%, ${Math.round(region.y * 100)}%`

            return (
              <li
                key={region.id}
                data-testid={`inspector-region-item-${region.id}`}
                className={`rounded-[var(--radius-control-sm,8px)] px-2 py-1.5 transition-colors ${
                  isActive ? 'bg-[var(--signal-bg)]' : 'bg-[var(--bg-well)]/70 hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    data-testid={`inspector-region-focus-${region.id}`}
                    aria-label={rc('regions.focusAria', { label })}
                    onClick={() => (onFocusRegion ? onFocusRegion(region) : onOpenLightbox?.(asset))}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                  >
                    <span
                      style={
                        region.color_hex
                          ? { backgroundColor: region.color_hex, color: contrastInkForHex(region.color_hex) }
                          : undefined
                      }
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums ${
                        region.color_hex ? '' : 'bg-[var(--signal)] text-[var(--signal-fg)]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    {region.kind === 'pin' ? (
                      <MapPin className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                    ) : (
                      <Square className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                    )}
                    <span className="truncate text-xs font-medium text-[var(--ink)]">{label}</span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                      {coords}
                    </span>
                  </button>
                </div>

                {region.note && (
                  <p className="mt-1 line-clamp-2 pl-5 text-[11px] leading-snug text-[var(--ink-2)]">
                    {region.note}
                  </p>
                )}

                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 pl-5">
                  <div className="flex flex-wrap gap-1">
                    {(region.tags ?? []).map((tg) => (
                      <span
                        key={tg}
                        className="rounded-[4px] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]"
                      >
                        #{tg}
                      </span>
                    ))}
                  </div>
                  <div className="ml-auto flex items-center gap-0.5">
                    <Tooltip label={rc('regions.copyRef')}>
                      <button
                        type="button"
                        data-testid={`region-copy-ref-${region.id}`}
                        aria-label={rc('regions.copyRef')}
                        onClick={() => void handleCopyRef(region)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-2)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)]"
                      >
                        {copiedId === region.id ? (
                          <Check className="h-3 w-3 text-[var(--ok)]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </Tooltip>
                    <Tooltip label={rc('regions.mentionAgent')}>
                      <button
                        type="button"
                        data-testid={`region-mention-agent-${region.id}`}
                        aria-label={rc('regions.mentionAgent')}
                        onClick={() => handleMentionAgent(region, label)}
                        className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-[5px] px-1.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--bg-surface)]"
                      >
                        <AtSign className="h-3 w-3" />
                        <span>Agent</span>
                      </button>
                    </Tooltip>
                    {!readOnly && (
                      <Tooltip label={rc('region.delete')}>
                        <button
                          type="button"
                          data-testid={`region-delete-${region.id}`}
                          aria-label={rc('region.delete')}
                          disabled={deletingId === region.id}
                          onClick={() => void handleDelete(region)}
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </Tooltip>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
