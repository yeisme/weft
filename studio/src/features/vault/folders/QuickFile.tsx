import { useEffect, useRef, useState } from 'react'
import type { AssetDTO } from '../../../api/types.gen'
import { isEditableTarget } from '../gridMetrics'
import { FolderPicker } from './FolderPicker'

const BUSY = '[data-popover-open="true"], [role="menu"], [data-testid="asset-lightbox"], [aria-modal="true"]'

/** F files what is picked, wherever the pointer is: the folders open right at the picture. */
export function QuickFile({ assets }: { assets: readonly AssetDTO[] }) {
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLElement | null>(null)
  const last = assets.at(-1)?.id
  useEffect(() => {
    if (!last) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'f' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented || isEditableTarget(e.target) || document.querySelector(BUSY)) return
      e.preventDefault()
      anchorRef.current = document.querySelector<HTMLElement>(`[data-testid="asset-tile-${CSS.escape(last)}"] [role="button"]`) ?? document.querySelector<HTMLElement>('[data-testid="batch-dock-folder-btn"]')
      setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last])
  return <FolderPicker open={open && assets.length > 0} assets={assets} anchorRef={anchorRef} onClose={() => setOpen(false)} testId="quick-folder-picker" />
}
