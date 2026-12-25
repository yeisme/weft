import type { ReactNode } from 'react'
import { formatTagLabel } from '../../../api/endpoints/vault'
import type { AssetDTO, AssetSortMode, CollectionDTO } from '../../../api/types.gen'
import { FolderGlyph } from '../../../components/icons/places'
import { translate } from '../../../i18n'
import { stamp } from '../../../i18n/ago'
import { extractDomain } from '../cardHelpers'
import { fileSize } from '../FileCard'
import { coverCrop, pictureUrl } from '../media/mediaKind'
import { formatName, headFacts } from '../objects/objectFacts'
import { isLink } from '../objects/objectKind'
import { Stars } from '../place/Stars'
import { isOwnTag } from '../place/tagWords'

interface Cell {
  asset: AssetDTO
  zh: boolean
  folders: ReadonlyMap<string, CollectionDTO>
  onRate?: (asset: AssetDTO, rating: number) => void
}

export interface Column {
  id: string
  label: string
  width: string
  /** The order of the server that belongs to it. */
  sortBy?: AssetSortMode
  /** Its first order is from large to small, or from late to early. */
  falls?: boolean
  /** Numbers stand at the right. */
  end?: boolean
  cell: (cell: Cell) => ReactNode
}

const kindWord = (asset: AssetDTO, zh: boolean) => (isLink(asset) ? (zh ? '网页' : 'Web page') : formatName(asset))

/** The picture, or the first letters of the format in the same square. */
function Thumb({ asset }: { asset: AssetDTO }) {
  const src = pictureUrl(asset)
  return <i className="weft-table-thumb">{src ? <img src={src} alt="" loading="lazy" draggable={false} className={coverCrop(asset)} /> : formatName(asset).slice(0, 3)}</i>
}

function Folders({ asset, folders }: Cell) {
  const lies = (asset.collection_ids ?? []).flatMap((id) => folders.get(id) ?? [])
  if (!lies.length) return null
  return <><FolderGlyph size={15} color={lies[0].color} /><span title={lies.map((f) => f.name).join('、')}>{lies[0].name}</span>{lies.length > 1 && <small>+{lies.length - 1}</small>}</>
}

const details = (asset: AssetDTO, zh: boolean) => {
  const b = asset.blob
  if (b?.width && b.height) return `${b.width} × ${b.height}`
  const [first] = headFacts(asset, zh)
  return first ? (first[1] === (zh ? '时长' : 'Length') ? first[0] : `${first[0]} ${first[1]}`) : ''
}

/** What a list says about each thing. The short one fits beside two side bars, the long one is for looking things up. */
export function columnsFor(wide: boolean, zh: boolean): Column[] {
  const say = (cn: string, en: string) => (zh ? cn : en)
  const name: Column = { id: 'name', label: say('名称', 'Name'), width: 'minmax(180px, 1fr)', sortBy: 'title', cell: ({ asset }) => <><Thumb asset={asset} /><b>{asset.title || asset.id}</b></> }
  const kind: Column = { id: 'kind', label: say('种类', 'Kind'), width: '84px', sortBy: 'format', cell: ({ asset }) => kindWord(asset, zh) }
  const size: Column = { id: 'size', label: say('大小', 'Size'), width: '78px', sortBy: 'size', falls: true, end: true, cell: ({ asset }) => (asset.blob?.size ? fileSize(asset.blob.size) : '') }
  const folder: Column = { id: 'folder', label: say('文件夹', 'Folder'), width: 'minmax(84px, .32fr)', cell: (cell) => <Folders {...cell} /> }
  const added: Column = { id: 'added', label: say('收入时间', 'Added'), width: '128px', sortBy: 'newest', falls: true, cell: ({ asset }) => stamp(asset.created_at) }
  if (!wide) return [name, kind, size, folder, added]
  return [
    name, kind,
    { id: 'details', label: say('尺寸', 'Dimensions'), width: '104px', end: true, cell: ({ asset }) => details(asset, zh) },
    size, folder,
    { id: 'tags', label: say('标签', 'Tags'), width: 'minmax(90px, .4fr)', cell: ({ asset }) => <span title={(asset.tags ?? []).map(formatTagLabel).filter(isOwnTag).join('、')}>{(asset.tags ?? []).map(formatTagLabel).filter(isOwnTag).join(zh ? '、' : ', ')}</span> },
    { id: 'stage', label: say('状态', 'Status'), width: '70px', cell: ({ asset }) => translate(`stage.${asset.stage || 'spark'}` as 'stage.spark') },
    { id: 'rating', label: say('评分', 'Rating'), width: '118px', sortBy: 'rating', falls: true, cell: ({ asset, onRate }) => <Stars value={asset.rating} readOnly={!onRate} onRate={(rating) => onRate?.(asset, rating)} /> },
    { id: 'source', label: say('来源', 'Source'), width: '110px', cell: ({ asset }) => (asset.source_url ? extractDomain(asset.source_url, asset.source_label) : '') },
    { id: 'updated', label: say('修改时间', 'Changed'), width: '128px', sortBy: 'updated', falls: true, cell: ({ asset }) => stamp(asset.updated_at) },
    added,
  ]
}
