import { useCallback, useEffect, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isWeftAPIError } from '../api/client'
import { formatActionError } from '../api/errorMessage'
import { undoChange } from '../api/endpoints/changes'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore, type QuickCreateActionId } from '../state/ui'
import { installUndoEventBridge, useUndoStore } from '../state/undoStore'
import { undoTrouble } from '../state/undoTrouble'

type AltShortcutAction = Extract<QuickCreateActionId, 'menu' | 'task' | 'topic' | 'url' | 'project'>

/** Alt+N opens the menu; Alt+Shift+T/P/U/B jump straight to a creator. */
const ALT_SHORTCUTS: Record<string, { action: AltShortcutAction; shift: boolean }> = {
  KeyN: { action: 'menu', shift: false },
  KeyT: { action: 'task', shift: true },
  KeyP: { action: 'topic', shift: true },
  KeyU: { action: 'url', shift: true },
  KeyB: { action: 'project', shift: true },
}

/** Query keys that a server-side undo can invalidate. */
const UNDO_INVALIDATIONS = [
  queryKeys.vaultAssetsAll,
  queryKeys.vaultCollectionsAll,
  queryKeys.vaultFacets,
  queryKeys.tags,
  queryKeys.changes,
  queryKeys.insights,
] as const

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
}

interface UseGlobalUndoRedoOptions {
  daemonReadonly: boolean
  searchInputRef: RefObject<HTMLInputElement | null>
  openQuickCreate: (action?: QuickCreateActionId) => void
  openSettings?: () => void
}

/**
 * Global ⌘Z / ⇧⌘Z plus the studio-wide keyboard shortcuts. Extracted from AppShell unchanged in
 * behaviour: the client-side undo stack (`useUndoStore`) takes priority; when it is empty ⌘Z falls
 * back to the server-side "undo last change" so AI / batch mutations stay reversible.
 */
export function useGlobalUndoRedo({
  daemonReadonly,
  searchInputRef,
  openQuickCreate,
  openSettings,
}: UseGlobalUndoRedoOptions) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const undoBanner = useUIStore((s) => s.undoBanner)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const toggleInspector = useUIStore((s) => s.toggleInspector)
  const toggleFloatingComposer = useUIStore((s) => s.toggleFloatingComposer)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const [undoing, setUndoing] = useState(false)

  useEffect(() => {
    installUndoEventBridge()
  }, [])

  const handleUndo = useCallback(async () => {
    if (daemonReadonly) return
    const stack = useUndoStore.getState()
    if (stack.past.length > 0) {
      if (stack.busy) return
      try {
        const undone = await stack.undo()
        if (undone) pushToast({ tone: 'success', title: t('undo.undidToast', { label: undone.label }) })
      } catch (err) {
        pushToast(undoTrouble(err, t('common.actionFailed')))
      }
      return
    }
    if (undoing) return

    setUndoing(true)
    try {
      const result = await undoChange(undoBanner?.changeId)
      setUndoBanner(null)
      for (const queryKey of UNDO_INVALIDATIONS) void qc.invalidateQueries({ queryKey })
      pushToast({ tone: 'success', title: t('library.undoApplied', { count: result.restored_count }) })
    } catch (error) {
      if (!undoBanner && isWeftAPIError(error) && error.status === 404) {
        pushToast({ tone: 'info', title: t('library.nothingToUndo') })
      } else {
        pushToast({ tone: 'error', ...formatActionError(error, t('common.actionFailed')) })
      }
    } finally {
      setUndoing(false)
    }
  }, [daemonReadonly, pushToast, qc, setUndoBanner, t, undoBanner, undoing])

  const handleRedo = useCallback(async () => {
    if (daemonReadonly) return
    const stack = useUndoStore.getState()
    if (stack.busy) return
    if (stack.future.length === 0) {
      pushToast({ tone: 'info', title: t('undo.nothingToRedo') })
      return
    }
    try {
      const redone = await stack.redo()
      if (redone) pushToast({ tone: 'success', title: t('undo.redidToast', { label: redone.label }) })
    } catch (err) {
      pushToast(undoTrouble(err, t('common.actionFailed')))
    }
  }, [daemonReadonly, pushToast, t])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      const typing = isEditable(event.target)

      if (event.altKey && !meta && !daemonReadonly && !typing) {
        const shortcut = ALT_SHORTCUTS[event.code]
        if (shortcut && shortcut.shift === event.shiftKey) {
          event.preventDefault()
          openQuickCreate(shortcut.action)
          return
        }
      }

      if (meta && (key === 'k' || key === 'p')) {
        event.preventDefault()
        setCommandPaletteOpen(true)
      } else if (meta && !event.altKey && !event.shiftKey && (key === 'n' || event.code === 'KeyN')) {
        event.preventDefault()
        if (!daemonReadonly) openCaptureModal('local')
      } else if (meta && event.key === ',') {
        event.preventDefault()
        openSettings?.()
      } else if (meta && key === 'b') {
        event.preventDefault()
        toggleSidebar()
      } else if (meta && (key === 'j' || event.key === '/')) {
        event.preventDefault()
        toggleFloatingComposer()
      } else if (meta && key === 'z' && !daemonReadonly && !typing) {
        event.preventDefault()
        void (event.shiftKey ? handleRedo() : handleUndo())
      } else if (!meta && !event.altKey && !typing) {
        if (event.key === '/') {
          event.preventDefault()
          // A page that searches itself has the field for as long as it is open.
          ;(document.querySelector<HTMLInputElement>('[data-page-search]') ?? searchInputRef.current)?.focus()
        } else if (key === 'i') {
          event.preventDefault()
          toggleInspector()
        } else if (event.key === '?') {
          event.preventDefault()
          setShortcutsOpen(true)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    daemonReadonly,
    handleRedo,
    handleUndo,
    openCaptureModal,
    openQuickCreate,
    openSettings,
    searchInputRef,
    setCommandPaletteOpen,
    setShortcutsOpen,
    toggleFloatingComposer,
    toggleInspector,
    toggleSidebar,
  ])

  return { handleUndo, handleRedo, undoing }
}
