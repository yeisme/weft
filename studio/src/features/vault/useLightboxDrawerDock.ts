import { useLayoutEffect } from 'react'
import { isRightDrawerOverlay, useUIStore, type AiDockTab, type InspectorTab, type RightDrawerMode } from '../../state/ui'

interface DrawerSnapshot {
  rightDrawerMode: RightDrawerMode
  inspectorOpen: boolean
  inspectorTab: InspectorTab
  aiDockTab: AiDockTab
  /** Agent activity counts as "touched": never collapse a drawer that is showing a live conversation. */
  activeSessionId: string | null
  agentStreaming: boolean
}

function readDrawer(): DrawerSnapshot {
  const s = useUIStore.getState()
  return {
    rightDrawerMode: s.rightDrawerMode,
    inspectorOpen: s.inspectorOpen,
    inspectorTab: s.inspectorTab,
    aiDockTab: s.aiDockTab,
    activeSessionId: s.activeSessionId,
    agentStreaming: s.agentStreaming,
  }
}

const sameDrawer = (a: DrawerSnapshot, b: DrawerSnapshot) =>
  a.rightDrawerMode === b.rightDrawerMode &&
  a.inspectorOpen === b.inspectorOpen &&
  a.inspectorTab === b.inspectorTab &&
  a.aiDockTab === b.aiDockTab &&
  a.activeSessionId === b.activeSessionId &&
  a.agentStreaming === b.agentStreaming

/**
 * Quick Look sits beside the global right drawer instead of covering it: "file on the left, Agent
 * on the right". On the first desktop open per lightbox session this reveals the drawer on the Agent
 * tab (collapsed -> `revealAiDrawer`, open on Details -> Agent). Stepping prev/next never re-runs it
 * because the effect only depends on `enabled`.
 *
 * On close it puts the drawer back, but only while the store still equals what the lightbox set; a
 * drawer the user toggled, retabbed or chatted in stays as they left it. Narrow windows (the drawer
 * would float over the file) and Zen mode are left alone.
 */
export function useLightboxDrawerDock(enabled: boolean): void {
  useLayoutEffect(() => {
    if (!enabled) return
    const store = useUIStore.getState()
    if (store.zenMode || isRightDrawerOverlay(window.innerWidth, store.sidebarCollapsed ? 0 : store.leftDrawerWidth)) return

    const before = readDrawer()
    if (!(before.rightDrawerMode === 'pinned' && before.inspectorOpen)) store.revealAiDrawer('thread')
    else if (before.inspectorTab === 'details') store.setInspectorTab('ai')
    const applied = readDrawer()
    if (sameDrawer(before, applied)) return

    return () => {
      if (!sameDrawer(readDrawer(), applied)) return
      useUIStore.getState().setRightDrawerMode(before.rightDrawerMode)
      useUIStore.setState({ inspectorTab: before.inspectorTab, aiDockTab: before.aiDockTab })
    }
  }, [enabled])
}
