import type { ReactNode } from 'react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import type { LibraryViewMode } from '../../state/ui'
import { AssetDeckView } from './AssetDeckView'
import { AssetLedgerView } from './AssetLedgerView'
import { AssetTimelineView } from './AssetTimelineView'
import type { LibraryLayoutMode } from './LibraryToolbarControls'
import { VirtualAssetGrid } from './VirtualAssetGrid'

export interface LibraryLayoutHostProps {
  layoutMode: LibraryLayoutMode
  viewMode: LibraryViewMode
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

export function loadSavedLibraryLayout(): LibraryLayoutMode {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('weft-library-layout') : null
    if (saved === 'gallery' || saved === 'deck' || saved === 'ledger' || saved === 'timeline') return saved
  } catch {
    // Ignore storage errors.
  }
  return 'gallery'
}

export function LibraryLayoutHost({
  layoutMode,
  viewMode,
  frameless,
  onColumnsChange,
  ...viewProps
}: LibraryLayoutHostProps) {
  if (layoutMode === 'deck') return <AssetDeckView {...viewProps} />
  if (layoutMode === 'ledger') return <AssetLedgerView {...viewProps} />
  if (layoutMode === 'timeline') return <AssetTimelineView {...viewProps} />
  return (
    <VirtualAssetGrid
      {...viewProps}
      viewMode={viewMode}
      frameless={frameless}
      onColumnsChange={onColumnsChange}
    />
  )
}
