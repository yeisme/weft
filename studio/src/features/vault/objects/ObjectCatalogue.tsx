import { useNavigate } from 'react-router-dom'
import { formatTagLabel } from '../../../api/endpoints/vault'
import type { AssetDTO } from '../../../api/types.gen'
import { buildLibraryUrl } from '../../../app/router'
import { useIsMobile } from '../../../app/useIsMobile'
import { useI18n } from '../../../i18n'
import { extractDomain } from '../domain'
import { fileSize } from '../FileCover'
import { pictureUrl } from '../media/mediaKind'
import { Facts } from '../place/Facts'
import { Stars } from '../place/Stars'
import { isOwnTag } from '../place/tagWords'
import { addedOn, headFacts, kindName } from './objectFacts'
import { objectKind, objectText } from './objectKind'
import { Shelf, type ShelfProps } from './Shelf'

/** What somebody wrote about it says more than what was found in it. Text that its tile already shows is not said twice. */
function words(asset: AssetDTO): string {
  const kind = objectKind(asset)
  const shown = kind === 'quote' || kind === 'note' || kind === 'code' || kind === 'motion' || (kind === 'link' && !pictureUrl(asset))
  return (asset.note || asset.summary || (shown ? '' : objectText(asset))).replace(/^[#>\s]+/, '').trim()
}

/** Like the catalogue of an exhibition: each thing, what is said about it, and its data, side by side. For reading instead of looking. */
export function ObjectCatalogue({ readOnly, onQuickRate, ...props }: ShelfProps & { readOnly?: boolean; onQuickRate?: (asset: AssetDTO, rating: number) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const { items, onOpenAsset, onContextMenuAsset } = props
  return (
    <Shelf {...props} testId="library-deck-view">
      {({ tile, select }) => (
        <div className="obj-entries">
          {items.map((asset) => {
            const blob = asset.blob
            const [first] = headFacts(asset, zh)
            const said = words(asset)
            const tags = (asset.tags ?? []).map(formatTagLabel).filter(isOwnTag)
            return (
              <article key={asset.id} className="obj-entry" data-testid={`catalogue-${asset.id}`} data-current={asset.id === props.selectedAssetId || undefined}
                onClick={(e) => { if (!(e.target as Element).closest('[data-asset-tile], button')) select(asset, e) }} onDoubleClick={(e) => { if (!(e.target as Element).closest('[data-asset-tile], button')) onOpenAsset(asset) }} onContextMenu={(e) => { if (!(e.target as Element).closest('[data-asset-tile]')) onContextMenuAsset(e, asset) }}>
                <div className="obj-entry-thing">{tile(asset, isMobile ? 104 : 224, isMobile ? 104 : 156)}</div>
                <div className="obj-entry-words">
                  <h3>{asset.title || asset.id}</h3>
                  {said && <p>{said}</p>}
                  {tags.length > 0 && <div className="weft-words">{tags.map((tag) => <button key={tag} type="button" tabIndex={-1} onClick={() => navigate(buildLibraryUrl({ q: `tag:${tag}` }))}>{tag}</button>)}</div>}
                </div>
                <Facts className="weft-facts-tight" rows={[
                  [zh ? '种类' : 'Kind', [kindName(asset, zh), first && (first[1] === (zh ? '时长' : 'Length') ? first[0] : `${first[0]} ${first[1]}`)].filter(Boolean).join(' · ')],
                  [zh ? '尺寸' : 'Size', blob?.width && blob.height ? `${blob.width} × ${blob.height}` : ''],
                  [zh ? '大小' : 'Weight', blob?.size ? fileSize(blob.size) : ''],
                  [zh ? '来自' : 'From', asset.source_url ? extractDomain(asset.source_url, asset.source_label) : ''],
                  [zh ? '收入' : 'Added', addedOn(asset, zh)],
                  [zh ? '评分' : 'Rating', asset.rating > 0 && <Stars value={asset.rating} readOnly={readOnly || !onQuickRate} onRate={(rating) => onQuickRate?.(asset, rating)} />],
                ]} />
              </article>
            )
          })}
        </div>
      )}
    </Shelf>
  )
}
