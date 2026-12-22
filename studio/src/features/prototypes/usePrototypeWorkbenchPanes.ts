import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useElementWidth } from '../../components/ui/useElementWidth'
import {
  INSPECTOR_WIDTH,
  SCREENS_WIDTH,
  resolveWorkbenchLayout,
  type WorkbenchLayout,
} from './workbenchLayout'

const clamp = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val))

export interface WorkbenchPanes {
  /** Attach to the workbench root: its measured width drives the layout. */
  measureRef: (node: HTMLDivElement | null) => void
  layout: WorkbenchLayout
  /** A pane currently floats over the preview as a sheet. */
  hasSheet: boolean
  draggingRail: 'screens' | 'inspector' | null
  toggleScreens: () => void
  toggleInspector: () => void
  /** Dismiss whichever sheet is open (scrim click, Escape). */
  closeSheets: () => void
  /** Call after a screen was chosen from the rail: a rail that floats over the preview dismisses itself. */
  afterRailSelect: () => void
  startResizeRail: (side: 'screens' | 'inspector', ev: ReactPointerEvent<HTMLDivElement>) => void
}

/**
 * Pane state of the prototype workbench. The panes follow the width the workbench actually has
 * (window minus left rail and right drawer), not the window. `null` intents are automatic: the
 * screens rail is open only in the wide layout, the inspector everywhere except the narrow one; a
 * header toggle makes the intent explicit. See `workbenchLayout.ts` for the layout rules.
 */
export function usePrototypeWorkbenchPanes({
  hasScreen,
  playMode,
  exitPlayMode,
}: {
  hasScreen: boolean
  playMode: boolean
  exitPlayMode: () => void
}): WorkbenchPanes {
  const [measureRef, width] = useElementWidth<HTMLDivElement>()
  const [screensIntent, setScreensIntent] = useState<boolean | null>(null)
  const [screensWidth, setScreensWidth] = useState<number>(SCREENS_WIDTH.initial)
  const [inspectorIntent, setInspectorIntent] = useState<boolean | null>(null)
  const [inspectorWidth, setInspectorWidth] = useState<number>(INSPECTOR_WIDTH.initial)
  const [draggingRail, setDraggingRail] = useState<'screens' | 'inspector' | null>(null)

  const layout = resolveWorkbenchLayout({
    width,
    hasScreen,
    playMode,
    screensIntent,
    inspectorIntent,
    screensWidth,
    inspectorWidth,
  })
  const hasSheet = layout.screens === 'sheet' || layout.inspector === 'sheet'

  const closeSheets = () => {
    setScreensIntent((v) => (layout.screens === 'sheet' ? false : v))
    setInspectorIntent((v) => (layout.inspector === 'sheet' ? false : v))
  }

  // A sheet is a transient overlay: Escape dismisses it, like a click on the scrim.
  useEffect(() => {
    if (!hasSheet) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      setScreensIntent((v) => (layout.screens === 'sheet' ? false : v))
      setInspectorIntent((v) => (layout.inspector === 'sheet' ? false : v))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hasSheet, layout.screens, layout.inspector])

  // Sheets overlay the preview, so in the narrow layout opening one closes the other.
  const toggleScreens = () => {
    if (playMode) exitPlayMode()
    const next = !layout.screensOpen
    setScreensIntent(next)
    if (next && layout.mode === 'narrow') setInspectorIntent(false)
  }
  const toggleInspector = () => {
    if (playMode) exitPlayMode()
    const next = !layout.inspectorOpen
    setInspectorIntent(next)
    if (next && layout.mode === 'narrow') setScreensIntent(false)
  }
  const afterRailSelect = () => {
    if (layout.screens === 'sheet') setScreensIntent(false)
  }

  const startResizeRail = (side: 'screens' | 'inspector', ev: ReactPointerEvent<HTMLDivElement>) => {
    ev.preventDefault()
    const startX = ev.clientX
    // Start from the width the pane really has (it may be squeezed below the stored preference) and
    // never let a drag take the preview below its minimum.
    const startWidth = side === 'screens' ? layout.screensWidth : layout.inspectorWidth
    const minWidth = side === 'screens' ? SCREENS_WIDTH.min : INSPECTOR_WIDTH.min
    const maxWidth = side === 'screens' ? layout.screensMax : layout.inspectorMax
    setDraggingRail(side)

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX
      if (side === 'screens') {
        setScreensWidth(clamp(startWidth + dx, minWidth, maxWidth))
      } else {
        setInspectorWidth(clamp(startWidth - dx, minWidth, maxWidth))
      }
    }
    const onUp = () => {
      setDraggingRail(null)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  return {
    measureRef,
    layout,
    hasSheet,
    draggingRail,
    toggleScreens,
    toggleInspector,
    closeSheets,
    afterRailSelect,
    startResizeRail,
  }
}
