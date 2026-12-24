import { useEffect, useRef, type RefObject } from 'react'
import { isEditableTarget } from './gridMetrics'
import { focusAssetTile } from './useLibraryKeyboard'

/**
 * Quick Look is docked and not modal, so nothing puts the focus into it, and Escape, Enter and Space would go to whatever lies
 * behind it. It takes the focus while it is open, unless somebody is typing. Afterwards the focus returns to where it was, or,
 * when that was a tile, to the tile of the asset shown last.
 */
export function useBorrowedFocus(ref: RefObject<HTMLElement | null>, assetId: string) {
  const last = useRef(assetId)
  useEffect(() => { last.current = assetId }, [assetId])

  useEffect(() => {
    const el = ref.current
    const before = document.activeElement
    if (!el || isEditableTarget(before)) return
    el.focus({ preventScroll: true })
    return () => {
      const now = document.activeElement
      if (now && now !== document.body && !el.contains(now)) return
      if (before instanceof HTMLElement && before !== document.body && before.isConnected) before.focus({ preventScroll: true })
      else el.blur()
      focusAssetTile(last.current)
    }
  }, [ref])
}
