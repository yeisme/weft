import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, Check, Copy, Plus, Trash2 } from 'lucide-react'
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
import { Fold } from '../place/Fold'
import { contrastInkForHex } from './colorSpace'
import { isSandboxedHtmlOrSvg, resolveAssetMediaKind } from './mediaKind'
import '../look/marks.css'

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

/** The marks on a picture as a list: a press goes there, and each can be handed to the Agent or copied as a reference. */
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
    <Fold id="regions" title={rc('regions.heading')} open={Boolean(onEnterRegionMode)} testId="inspector-regions-toggle"
      hint={regions.length > 0 && <span data-testid="inspector-regions-count">{rc('regions.count', { count: regions.length })}</span>}>
      {regionsQuery.isError ? (
        <p className="weft-panel-none">{rc('regions.loadError')} <button type="button" onClick={() => void regionsQuery.refetch()}>{rc('regions.retry')}</button></p>
      ) : regions.length === 0 ? (
        <p data-testid="inspector-regions-empty" className="weft-panel-none">
          {rc('regions.empty')}
        </p>
      ) : (
        <ul className="weft-marks">
          {regions.map((region, idx) => {
            const label =
              region.label ||
              (region.kind === 'pin'
                ? rc('region.defaultPinLabel', { index: idx + 1 })
                : rc('region.defaultLabel', { index: idx + 1 }))
            return (
              <li key={region.id} data-testid={`inspector-region-item-${region.id}`} data-active={region.id === activeRegionId ? '' : undefined}>
                <button type="button" data-testid={`inspector-region-focus-${region.id}`} aria-label={rc('regions.focusAria', { label })} onClick={() => (onFocusRegion ? onFocusRegion(region) : onOpenLightbox?.(asset))}>
                  <b style={region.color_hex ? { backgroundColor: region.color_hex, color: contrastInkForHex(region.color_hex) } : undefined}>{idx + 1}</b>
                  <span>{label}</span>
                </button>
                {(region.note || Boolean(region.tags?.length)) && <p>{(region.tags ?? []).map((tag) => <i key={tag}>#{tag}</i>)}{region.note}</p>}
                <div className="weft-marks-tools">
                  <Tooltip label={rc('regions.mentionAgent')}><button type="button" className="weft-icon-btn" data-size="sm" data-testid={`region-mention-agent-${region.id}`} aria-label={rc('regions.mentionAgent')} onClick={() => handleMentionAgent(region, label)}><AtSign size={14} strokeWidth={1.8} /></button></Tooltip>
                  <Tooltip label={rc('regions.copyRef')}><button type="button" className="weft-icon-btn" data-size="sm" data-testid={`region-copy-ref-${region.id}`} aria-label={rc('regions.copyRef')} onClick={() => void handleCopyRef(region)}>{copiedId === region.id ? <Check size={14} strokeWidth={2} /> : <Copy size={14} strokeWidth={1.8} />}</button></Tooltip>
                  {!readOnly && <Tooltip label={rc('region.delete')}><button type="button" className="weft-icon-btn" data-size="sm" data-testid={`region-delete-${region.id}`} aria-label={rc('region.delete')} disabled={deletingId === region.id} onClick={() => void handleDelete(region)}><Trash2 size={14} strokeWidth={1.8} /></button></Tooltip>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {!readOnly && (onEnterRegionMode || onOpenLightbox) && (
        <button type="button" data-testid="inspector-regions-add" className="weft-tool mt-2" onClick={() => (onEnterRegionMode ? onEnterRegionMode() : onOpenLightbox?.(asset))}>
          <Plus size={14} strokeWidth={2} aria-hidden="true" />{rc('regions.addInLightbox')}
        </button>
      )}
    </Fold>
  )
}
