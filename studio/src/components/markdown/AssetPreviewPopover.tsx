import { useContext } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { getAsset } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { labelFacts } from '../../features/vault/objects/objectFacts'
import { objectKind, objectText, speaksForItself } from '../../features/vault/objects/objectKind'
import { ObjectLook } from '../../features/vault/objects/ObjectLook'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { queryKeys } from '../../state/queryClient'
import { PreviewLoadingOrbit } from '../ui/DwellRing'
import type { AssetPreviewMeta } from './AssetRefChip'
import { Peek } from './Peek'
import type { HoverPreviewPlacement } from './useHoverPreview'

const FALLBACK_QUERY_CLIENT = new QueryClient()
export const ASSET_PREVIEW_WIDTH = 272
export const ASSET_PREVIEW_HEIGHT = 310
const ROOM = ASSET_PREVIEW_WIDTH - 24

/** A page that is handed around knows its things only from what was written down with it. */
function fromMeta(id: string, title: string, meta: AssetPreviewMeta): AssetDTO {
  const { media_kind, thumb_url, preview_url, source_url, source_type, summary, excerpt } = meta
  return { id, title, summary, excerpt, source_url, source_type, thumb_url, preview_url: preview_url || thumb_url, tags: [], blob: { media_kind: media_kind ?? 'image', mime: '', preview: thumb_url || preview_url ? 'ready' : 'none' } } as unknown as AssetDTO
}

/** What lies behind a reference in a text: the thing as it looks in the library, its name, and what it is. */
export function AssetPreviewPopover({ assetId, title, meta, placement, previewProps, onInspect }: {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  placement: HoverPreviewPlacement
  previewProps: { onMouseEnter: () => void; onMouseLeave: () => void }
  onInspect?: (assetId: string) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  const dt = useDocsT()
  const client = useContext(QueryClientContext)
  const query = useQuery({
    queryKey: queryKeys.vaultAsset(assetId),
    queryFn: ({ signal }) => getAsset(assetId, signal),
    enabled: Boolean(client) && Boolean(assetId),
    staleTime: 60_000,
    retry: false,
  }, client ?? FALLBACK_QUERY_CLIENT)
  const name = meta?.title?.trim() || title?.trim() || query.data?.title?.trim() || (assetId.length > 16 ? `${assetId.slice(0, 12)}…` : assetId)
  const asset = query.data ?? (meta && !query.isLoading ? fromMeta(assetId, name, meta) : undefined)
  const kind = asset && objectKind(asset)
  // Its tile already shows the beginning of a text, so only what was said about it is added.
  const said = asset && (asset.note || asset.summary || (kind && speaksForItself(kind) ? '' : objectText(asset)))
  return (
    <Peek
      testId={`weft-asset-preview-${assetId}`} name={name} placement={placement} previewProps={previewProps} about={said}
      thing={asset ? <ObjectLook asset={asset} room={ROOM} tallest={190} className="weft-peek-thing" /> : query.isLoading && <PreviewLoadingOrbit className="h-[140px]" />}
      state={asset ? labelFacts(asset, zh) : query.isError && (zh ? '这个素材已经不在了' : 'This asset is no longer there')}
      openLabel={dt('chipPreviewOpen')} openTestId={`weft-asset-preview-open-${assetId}`} onOpen={onInspect && (() => onInspect(assetId))}
    />
  )
}
