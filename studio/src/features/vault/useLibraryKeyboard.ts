import { useEffect } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { useUIStore } from '../../state/ui'
import { extractTileAssetId } from './useMarqueeSelection'

interface UseLibraryKeyboardOptions {
  items: AssetDTO[]
  columns: number
  selectedAssetId: string | null
  lightboxOpen: boolean
  readOnly: boolean
  /** Where the keyboard is. What is ticked stays ticked. */
  onSelectAsset: (assetId: string) => void
  onOpenQuickLook: (assetId: string) => void
  /** For everything that is ticked, or else for the one the keyboard is on. */
  onRate: (assetIds: string[], rating: number) => void
  onToggleCheck?: (assetId: string) => void
  /** ⌘⌫, as in the Finder. */
  onTrash?: (assetIds: string[]) => void
  /** ⌘C on what is picked. Marked text on the page is copied as text, as everywhere. */
  onCopy?: (assetIds: string[]) => void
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

/**
 * The focus goes along with the arrow keys, so that Enter and Tab act on what they picked. It stays put when it is somewhere
 * else on the page. Rows further down are drawn a frame or two after the selection moved there.
 */
export function focusAssetTile(id: string, tries = 8) {
  const now = document.activeElement
  if (now && now !== document.body && !now.closest('[data-asset-tile]')) return
  const hit = document.querySelector<HTMLElement>(`:is([data-testid="asset-tile-${id}"], [data-testid="asset-row-${id}"]) [role="button"][tabindex]`)
  if (hit) hit.focus({ preventScroll: true })
  else if (tries > 0) requestAnimationFrame(() => focusAssetTile(id, tries - 1))
}

/** Into the things on the page: to the one the keyboard was on last, else the first. Says whether there is one. */
export function enterWall(): boolean {
  const hit = document.querySelector<HTMLElement>('main [data-asset-tile] [role="button"][tabindex="0"]')
  hit?.focus()
  return Boolean(hit)
}

export function useLibraryKeyboard({
  items,
  columns,
  selectedAssetId,
  lightboxOpen,
  readOnly,
  onSelectAsset,
  onOpenQuickLook,
  onRate,
  onToggleCheck,
  onTrash,
  onCopy,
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

    const pick = (asset: AssetDTO | undefined) => {
      if (!asset) return
      onSelectAsset(asset.id)
      focusAssetTile(asset.id)
    }

    const meant = () => {
      const checked = useUIStore.getState().selectedAssetIds
      return checked.length ? checked : selectedAssetId ? [selectedAssetId] : []
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (onTrash && !readOnly && !e.defaultPrevented && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === 'Backspace' && !isEditableElement(e.target)) {
        const ids = meant()
        if (!ids.length) return
        e.preventDefault()
        return onTrash(ids)
      }
      if (onCopy && !e.defaultPrevented && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && !isEditableElement(e.target) && window.getSelection()?.isCollapsed !== false) {
        const ids = meant()
        if (!ids.length) return
        e.preventDefault()
        return onCopy(ids)
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && !e.defaultPrevented && e.key.toLowerCase() === 'a' && !isEditableElement(e.target) && !(e.target instanceof Element && e.target.closest('aside, [role="dialog"]'))) {
        e.preventDefault()
        return useUIStore.getState().setSelectedAssetIds(items.map((item) => item.id))
      }
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      // Splitters, the inspector and portal menus own their keyboard events.
      // An arrow used to resize a rail must never replace a conversation.
      // A button on a tile only needs Enter and Space, the other keys go on to the library.
      const tile = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-asset-tile]') : null
      if (isEditableElement(e.target)) return
      if (isInteractiveControl(e.target) && (!tile || e.key === 'Enter' || e.key === ' ')) return
      if (e.target instanceof Element && e.target.closest(
        'aside, nav, [role="separator"], [role="dialog"], [role="listbox"], [role="combobox"], [role="slider"]',
      )) return

      const current = (tile && extractTileAssetId(tile)) || selectedAssetId
      const currentIdx = current ? items.findIndex((item) => item.id === current) : -1
      const step = Math.max(1, columns)
      // With ⇧ everything on the way there is ticked too.
      const goTo = (at: number) => {
        e.preventDefault()
        if (e.shiftKey && currentIdx >= 0) {
          const { selectedAssetIds, setSelectedAssetIds } = useUIStore.getState()
          setSelectedAssetIds([...new Set([...selectedAssetIds, ...items.slice(Math.min(currentIdx, at), Math.max(currentIdx, at) + 1).map((item) => item.id)])])
        }
        pick(items[at])
      }

      if (e.key === 'ArrowRight' || e.key === 'j') {
        return goTo(currentIdx < 0 ? 0 : Math.min(items.length - 1, currentIdx + 1))
      }

      if (e.key === 'ArrowLeft' || e.key === 'k') {
        return goTo(currentIdx < 0 ? 0 : Math.max(0, currentIdx - 1))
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
        return goTo(currentIdx < 0 ? 0 : Math.min(items.length - 1, currentIdx + step))
      }

      if (e.key === 'ArrowUp') {
        return goTo(currentIdx < 0 ? 0 : Math.max(0, currentIdx - step))
      }

      if (e.key === ' ' || e.key === 'Enter') {
        const targetAsset = currentIdx >= 0 ? items[currentIdx] : items[0]
        if (!targetAsset) return
        e.preventDefault()
        onSelectAsset(targetAsset.id)
        onOpenQuickLook(targetAsset.id)
        return
      }

      if (!readOnly && /^[0-5]$/.test(e.key)) {
        const ids = useUIStore.getState().selectedAssetIds.length ? meant() : currentIdx >= 0 ? [items[currentIdx].id] : []
        if (!ids.length) return
        e.preventDefault()
        onRate(ids, Number(e.key))
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    columns,
    items,
    modalBlocking,
    onCopy,
    onOpenQuickLook,
    onRate,
    onSelectAsset,
    onToggleCheck,
    onTrash,
    onFocusSearch,
    onToggleHint,
    readOnly,
    selectedAssetId,
  ])
}
