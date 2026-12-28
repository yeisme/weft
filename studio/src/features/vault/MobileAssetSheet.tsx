import type { ComponentProps } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n } from '../../i18n'
import { AssetInspector } from './AssetInspector'

type FromInspector = Pick<ComponentProps<typeof AssetInspector>, 'readOnly' | 'onOpenLightbox' | 'onFilterByTag' | 'onFilterByColor' | 'onSelectAsset'>

/** The details of the asset that was tapped, from the foot of a phone. They are the ones that stand beside the library on a large screen. */
export function MobileAssetSheet({ asset, onClose, ...rest }: FromInspector & { asset: AssetDTO; onClose: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <MobileBottomSheet open onClose={onClose} ariaLabel={zh ? '素材详情' : 'Asset details'} closeLabel={zh ? '关闭素材详情' : 'Close asset details'} testId="mobile-asset-sheet" className="weft-panel-sheet">
      <AssetInspector key={asset.id} assetId={asset.id} initialAsset={asset} onDeleted={onClose} {...rest} />
    </MobileBottomSheet>
  )
}
