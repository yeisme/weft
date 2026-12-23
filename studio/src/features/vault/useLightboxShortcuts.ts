import { useLayoutEffect } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { resolveAssetMediaKind } from './media/mediaKind'

interface UseLightboxShortcutsOptions {
  asset?: AssetDTO
  hasPrev: boolean
  hasNext: boolean
  readOnly: boolean
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onToggleInspector: () => void
  onResetZoom: () => void
  onQuickRate?: (asset: AssetDTO, rating: number) => Promise<void> | void
  /** False while another layer (the phone inspector sheet) owns the keyboard. */
  enabled?: boolean
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  )
}

/** The global right sidebar stays interactive beside Quick Look and keeps its own keyboard. */
const SIDEBAR = '[data-testid="right-inspector"]'
const POPOVER = '[data-popover-open="true"]'

/** A key typed in a field, in the right sidebar or in an open popover belongs there. */
export function isKeyClaimedElsewhere(target: EventTarget | null): boolean {
  return isEditable(target) || (target instanceof Element && target.closest(`${SIDEBAR}, ${POPOVER}`) !== null)
}

/**
 * Quick Look keyboard contract (#16): `←/→` step, `i` toggles the inspector, `Esc` / `Space` close,
 * `0–5` rate — where `0` ONLY clears the rating — and `⌘0` (or `Ctrl+0`) resets the zoom.
 *
 * Quick Look no longer covers the shell, so the Agent sidebar and its menus stay usable next to it:
 * an `Esc` already handled by one of them, or an open popover, does not also close Quick Look; an
 * `Esc` typed into a sidebar field first leaves the field; every other key is ignored while focus
 * is inside the sidebar or a popover.
 */
export function useLightboxShortcuts({
  asset,
  hasPrev,
  hasNext,
  readOnly,
  onClose,
  onPrev,
  onNext,
  onToggleInspector,
  onResetZoom,
  onQuickRate,
  enabled = true,
}: UseLightboxShortcutsOptions) {
  useLayoutEffect(() => {
    if (!asset || !enabled) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null
      if (e.key === 'Escape') {
        if (e.defaultPrevented || document.querySelector(POPOVER)) return
        e.preventDefault()
        if (isEditable(target) && target?.closest(SIDEBAR)) target.blur()
        else onClose()
        return
      }
      if (isKeyClaimedElsewhere(target)) return
      const kind = resolveAssetMediaKind(asset)
      const hasModifier = e.metaKey || e.ctrlKey || e.altKey

      // Reset zoom: ⌘0 / Ctrl+0 must win over the bare `0` rating shortcut.
      if (e.key === '0' && (e.metaKey || e.ctrlKey) && !e.altKey) {
        e.preventDefault()
        onResetZoom()
        return
      }
      if (e.key === ' ' && kind !== 'video' && kind !== 'audio' && !target?.closest('button, a')) {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault()
        onPrev()
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault()
        onNext()
      } else if (!readOnly && onQuickRate && !hasModifier && /^[0-5]$/.test(e.key)) {
        e.preventDefault()
        const rating = Number(e.key)
        void onQuickRate(asset, rating)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [asset, enabled, hasNext, hasPrev, onClose, onNext, onPrev, onQuickRate, onResetZoom, readOnly])

  // Bare `i` is also the shell's window shortcut for the right sidebar. Quick Look owns it while open
  // (Pixel Loupe on images, the sidebar elsewhere), so claim it in the capture phase before the shell's
  // bubbling listener sees it; otherwise both would fire and undo each other on the same drawer.
  useLayoutEffect(() => {
    if (!asset || !enabled) return
    const claimInspectorKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'i' || e.metaKey || e.ctrlKey || e.altKey) return
      if (isKeyClaimedElsewhere(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      onToggleInspector()
    }
    window.addEventListener('keydown', claimInspectorKey, true)
    return () => window.removeEventListener('keydown', claimInspectorKey, true)
  }, [asset, enabled, onToggleInspector])
}
