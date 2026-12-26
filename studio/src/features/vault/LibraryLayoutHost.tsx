import type { ReactNode } from 'react'
import type { AssetDTO, AssetSortMode, AssetStage } from '../../api/types.gen'
import type { LibraryViewMode } from '../../state/ui'
import { AssetDeckView } from './AssetDeckView'
import { AssetTimelineView } from './AssetTimelineView'
import type { WallPlace } from './objects/ObjectTile'
import { ObjectWall } from './objects/ObjectWall'
import { AssetTable } from './table/AssetTable'

export interface LibraryLayoutHostProps {
  viewMode: LibraryViewMode
  onChangeViewMode?: (mode: LibraryViewMode) => void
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
  onAdvanceStage: (asset: AssetDTO, nextStage: AssetStage) => void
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
  viewMode, onChangeViewMode, names, place, scope, sort, reverse, onSort, onNearEnd, header, onColumnsChange, onMoveTo, ...view
}: LibraryLayoutHostProps) {
  if (viewMode === 'deck') return <AssetDeckView {...view} />
  if (viewMode === 'list' || viewMode === 'ledger') return <AssetTable {...view} wide={viewMode === 'ledger'} place={place} scope={scope} sort={sort} reverse={reverse} onSort={onSort} onNearEnd={onNearEnd} />
  if (viewMode === 'timeline') return <AssetTimelineView {...view} onSwitchView={onChangeViewMode} />
  return (
    <ObjectWall {...view} onMoveTo={onMoveTo} square={viewMode === 'grid'} names={names} place={place} scope={scope} onNearEnd={onNearEnd} header={header} onColumnsChange={onColumnsChange} />
  )
}
