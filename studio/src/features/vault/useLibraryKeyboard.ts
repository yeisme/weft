import { useEffect } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { useUIStore } from '../../state/ui'

interface UseLibraryKeyboardOptions {
  items: AssetDTO[]
  columns: number
  selectedAssetId: string | null
  lightboxOpen: boolean
  readOnly: boolean
  onSelectAsset: (assetId: string) => void
  onOpenQuickLook: (assetId: string) => void
  onRateAsset: (asset: AssetDTO, rating: number) => void
  onToggleCheck?: (assetId: string) => void
  onFocusSearch?: () => void
  onToggleHint?: () => void
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

function isInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('button, a, [role="menuitem"], [role="option"]'))
}

export function useLibraryKeyboard({
  items,
  columns,
  selectedAssetId,
  lightboxOpen,
  readOnly,
  onSelectAsset,
  onOpenQuickLook,
  onRateAsset,
  onToggleCheck,
  onFocusSearch,
  onToggleHint,
}: UseLibraryKeyboardOptions) {
  const captureModalOpen = useUIStore((s) => s.captureModalOpen)
  const smartFolderModalOpen = useUIStore((s) => s.smartFolderModal.open)
  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen)
  const shortcutsOpen = useUIStore((s) => s.shortcutsOpen)
  const authLocked = useUIStore((s) => s.authLocked)

  const modalBlocking =
    lightboxOpen ||
    captureModalOpen ||
    smartFolderModalOpen ||
    commandPaletteOpen ||
    shortcutsOpen ||
    authLocked

  useEffect(() => {
    if (modalBlocking || items.length === 0) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      // Splitters, the inspector and portal menus own their keyboard events.
      // An arrow used to resize a rail must never replace a conversation.
      if (isEditableElement(e.target) || isInteractiveControl(e.target)) return
      if (e.target instanceof Element && e.target.closest(
        'aside, nav, [role="separator"], [role="dialog"], [role="listbox"], [role="combobox"], [role="slider"]',
      )) return

      const currentIdx = selectedAssetId
        ? items.findIndex((item) => item.id === selectedAssetId)
        : -1
      const step = Math.max(1, columns)

      if (e.key === 'ArrowRight' || e.key === 'j') {
        e.preventDefault()
        const nextIdx = currentIdx < 0 ? 0 : Math.min(items.length - 1, currentIdx + 1)
        const next = items[nextIdx]
        if (next) onSelectAsset(next.id)
        return
      }

      if (e.key === 'ArrowLeft' || e.key === 'k') {
        e.preventDefault()
        const nextIdx = currentIdx < 0 ? 0 : Math.max(0, currentIdx - 1)
        const next = items[nextIdx]
        if (next) onSelectAsset(next.id)
        return
      }

      if (e.key === 'x' && onToggleCheck) {
        const targetAsset = currentIdx >= 0 ? items[currentIdx] : items[0]
        if (!targetAsset) return
        e.preventDefault()
        onSelectAsset(targetAsset.id)
        onToggleCheck(targetAsset.id)
        return
      }

      if (e.key === '/' && onFocusSearch) {
        e.preventDefault()
        onFocusSearch()
        return
      }

      if (e.key === '?' && onToggleHint) {
        e.preventDefault()
        onToggleHint()
        return
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        const nextIdx = currentIdx < 0 ? 0 : Math.min(items.length - 1, currentIdx + step)
        const next = items[nextIdx]
        if (next) onSelectAsset(next.id)
        return
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault()
        const nextIdx = currentIdx < 0 ? 0 : Math.max(0, currentIdx - step)
        const next = items[nextIdx]
        if (next) onSelectAsset(next.id)
        return
      }

      if (e.key === ' ') {
        const targetAsset = currentIdx >= 0 ? items[currentIdx] : items[0]
        if (!targetAsset) return
        e.preventDefault()
        onSelectAsset(targetAsset.id)
        onOpenQuickLook(targetAsset.id)
        return
      }

      if (!readOnly && /^[0-5]$/.test(e.key)) {
        if (currentIdx < 0) return
        const targetAsset = items[currentIdx]
        if (!targetAsset) return
        e.preventDefault()
        onRateAsset(targetAsset, Number(e.key))
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    columns,
    items,
    modalBlocking,
    onOpenQuickLook,
    onRateAsset,
    onSelectAsset,
    onToggleCheck,
    onFocusSearch,
    onToggleHint,
    readOnly,
    selectedAssetId,
  ])
}
