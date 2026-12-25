import type { ReactNode } from 'react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import type { LibraryViewMode } from '../../state/ui'
import { AssetDeckView } from './AssetDeckView'
import { AssetLedgerView } from './AssetLedgerView'
import { AssetTimelineView } from './AssetTimelineView'
import { ObjectWall } from './objects/ObjectWall'
import { VirtualAssetGrid } from './VirtualAssetGrid'

export interface LibraryLayoutHostProps {
  viewMode: LibraryViewMode
  onChangeViewMode?: (mode: LibraryViewMode) => void
  /** Names under the pictures of the wall. */
  names?: boolean
  items: AssetDTO[]
  selectedAssetId: string | null
  selectedAssetIds: string[]
  readOnly: boolean
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onQuickRate: (asset: AssetDTO, rating: number) => void
  onAdvanceStage: (asset: AssetDTO, nextStage: AssetStage) => void
  onContextMenuAsset: (e: React.MouseEvent, asset: AssetDTO) => void
  onColumnsChange: (cols: number) => void
  /** Folder, search and order: another list starts at the top. */
  scope?: string
  onNearEnd?: () => void
  /** Scrolls away with the wall. The other views leave it out. */
  header?: ReactNode
  footer?: ReactNode
}

export function LibraryLayoutHost({
  viewMode, onChangeViewMode, names, scope, onNearEnd, header, onColumnsChange, ...view
}: LibraryLayoutHostProps) {
  if (viewMode === 'deck') return <AssetDeckView {...view} />
  if (viewMode === 'list') return <VirtualAssetGrid {...view} viewMode="list" onColumnsChange={onColumnsChange} />
  if (viewMode === 'ledger') return <AssetLedgerView {...view} onSwitchView={onChangeViewMode} />
  if (viewMode === 'timeline') return <AssetTimelineView {...view} onSwitchView={onChangeViewMode} />
  return (
    <ObjectWall {...view} square={viewMode === 'grid'} names={names} scope={scope} onNearEnd={onNearEnd} header={header} onColumnsChange={onColumnsChange} />
  )
}
