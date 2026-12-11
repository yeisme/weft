import { useEffect } from 'react'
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

/**
 * Quick Look keyboard contract (#16): `←/→` step, `i` toggles the inspector, `Esc` / `Space` close,
 * `0–5` rate — where `0` ONLY clears the rating — and `⌘0` (or `Ctrl+0`) resets the zoom.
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
  useEffect(() => {
    if (!asset || !enabled) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (isEditable(target)) return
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
      if (e.key.toLowerCase() === 'i' && !hasModifier) {
        e.preventDefault()
        onToggleInspector()
      } else if (e.key === 'ArrowLeft' && hasPrev) {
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
  }, [asset, enabled, hasNext, hasPrev, onClose, onNext, onPrev, onQuickRate, onResetZoom, onToggleInspector, readOnly])
}
