import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

interface UseSearchKeyboardOptions {
  flatIds: string[]
  onOpen: (id: string) => void
  enabled: boolean
  /** Called by Escape when the user has not moved the roving selection (clear / close). */
  onEscape?: () => void
}

export interface SearchKeyboardState {
  activeId: string | null
  setActiveId: (id: string | null) => void
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
}

/**
 * Roving-selection keyboard model for the dual-pane spotlight results list.
 * Arrow keys move `activeId` (wrapping); Enter only opens a hit once the user has
 * actively moved off the default first item, so a plain Enter still submits the form.
 */
export function useSearchKeyboard({
  flatIds,
  onOpen,
  enabled,
  onEscape,
}: UseSearchKeyboardOptions): SearchKeyboardState {
  const [activeId, setActiveId] = useState<string | null>(null)
  const movedRef = useRef(false)

  // A fresh result set returns selection to the default first item and clears the
  // "user has moved" flag so a following Enter submits the form again.
  useEffect(() => {
    movedRef.current = false
  }, [enabled, flatIds])

  const resolvedActiveId = useMemo(() => {
    if (!enabled || flatIds.length === 0) return null
    return activeId && flatIds.includes(activeId) ? activeId : flatIds[0]
  }, [activeId, enabled, flatIds])

  const setActiveIdSafe = useCallback((id: string | null) => {
    setActiveId(id)
  }, [])

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      // Escape works even with no results: first it drops a roving selection, then it clears.
      if (e.key === 'Escape') {
        if (movedRef.current) {
          e.preventDefault()
          movedRef.current = false
          setActiveId(null)
          return
        }
        onEscape?.()
        return
      }
      if (!enabled) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (flatIds.length === 0) return
        e.preventDefault()
        movedRef.current = true
        const current = resolvedActiveId ?? flatIds[0]
        const idx = flatIds.indexOf(current)
        const delta = e.key === 'ArrowDown' ? 1 : -1
        const nextIdx = idx < 0 ? 0 : (idx + delta + flatIds.length) % flatIds.length
        setActiveId(flatIds[nextIdx])
        return
      }
      if (e.key === 'Enter' && resolvedActiveId && movedRef.current) {
        e.preventDefault()
        onOpen(resolvedActiveId)
        return
      }
    },
    [enabled, flatIds, onEscape, onOpen, resolvedActiveId],
  )

  return { activeId: resolvedActiveId, setActiveId: setActiveIdSafe, onKeyDown }
}
