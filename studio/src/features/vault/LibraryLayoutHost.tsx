import type { ReactNode } from 'react'
import type { AssetDTO, AssetSortMode } from '../../api/types.gen'
import type { LibraryViewMode } from '../../state/ui'
import { ObjectCatalogue } from './objects/ObjectCatalogue'
import { ObjectDays } from './objects/ObjectDays'
import type { WallPlace } from './objects/ObjectTile'
import { ObjectWall } from './objects/ObjectWall'
import { AssetTable } from './table/AssetTable'

export interface LibraryLayoutHostProps {
  viewMode: LibraryViewMode
  /** Names under the pictures of the wall. */
  names?: boolean
  place?: WallPlace
  items: AssetDTO[]
  selectedAssetId: string | null
  selectedAssetIds: string[]
  readOnly: boolean
  onSelectAsset: (asset: AssetDTO) => void
  onMoveTo?: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onQuickRate: (asset: AssetDTO, rating: number) => void
  onContextMenuAsset: (e: React.MouseEvent, asset: AssetDTO) => void
  onColumnsChange: (cols: number) => void
  /** Folder, search and order: another list starts at the top. */
  scope?: string
  sort?: AssetSortMode
  reverse?: boolean
  onSort?: (sort: AssetSortMode, reverse: boolean) => void
  onNearEnd?: () => void
  /** Scrolls away with the wall. The other views leave it out. */
  header?: ReactNode
  footer?: ReactNode
}

export function LibraryLayoutHost({
  viewMode, names, sort, reverse, onSort, header, onColumnsChange, readOnly, onQuickRate, ...view
}: LibraryLayoutHostProps) {
  if (viewMode === 'deck') return <ObjectCatalogue {...view} readOnly={readOnly} onQuickRate={onQuickRate} />
  if (viewMode === 'list' || viewMode === 'ledger') return <AssetTable {...view} readOnly={readOnly} onQuickRate={onQuickRate} wide={viewMode === 'ledger'} sort={sort} reverse={reverse} onSort={onSort} />
  if (viewMode === 'timeline') return <ObjectDays {...view} />
  return (
    <ObjectWall {...view} square={viewMode === 'grid'} names={names} header={header} onColumnsChange={onColumnsChange} />
  )
}
