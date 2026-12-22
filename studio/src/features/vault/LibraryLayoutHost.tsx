import type { ReactNode } from 'react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import type { LibraryViewMode } from '../../state/ui'
import { AssetDeckView } from './AssetDeckView'
import { AssetLedgerView } from './AssetLedgerView'
import { AssetTimelineView } from './AssetTimelineView'
import { VirtualAssetGrid } from './VirtualAssetGrid'

export interface LibraryLayoutHostProps {
  viewMode: LibraryViewMode
  onChangeViewMode?: (mode: LibraryViewMode) => void
  frameless: boolean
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
  footer?: ReactNode
}

export function LibraryLayoutHost({
  viewMode,
  onChangeViewMode,
  frameless,
  onColumnsChange,
  ...viewProps
}: LibraryLayoutHostProps) {
  if (viewMode === 'deck') return <AssetDeckView {...viewProps} />
  if (viewMode === 'ledger') return <AssetLedgerView {...viewProps} onSwitchView={onChangeViewMode} />
  if (viewMode === 'timeline') return <AssetTimelineView {...viewProps} onSwitchView={onChangeViewMode} />
  return (
    <VirtualAssetGrid
      {...viewProps}
      viewMode={viewMode}
      frameless={frameless}
      onColumnsChange={onColumnsChange}
    />
  )
}
