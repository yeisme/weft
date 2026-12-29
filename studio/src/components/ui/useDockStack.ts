import { useEffect, useState, type RefObject } from 'react'
import { useIsMobile } from '../../app/useIsMobile'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'

export type BatchDockOffset = 'bottom' | 'above-agent' | 'above-player'

export interface UseDockStackOptions {
  stageRef?: RefObject<HTMLElement | null>
  stageWidth?: number
  floatingAgentVisible?: boolean
}

export interface DockStackLayout {
  isMobile: boolean
  stageWidth: number
  agentBar: {
    visible: boolean
    className: string
  }
  batchDock: {
    visible: boolean
    offset: BatchDockOffset
    className: string
  }
  miniPlayer: {
    visible: boolean
    island: boolean
    liftForAgentBar: boolean
    className: string
  }
  toastViewport: {
    className: string
    /** The edge the messages come in from. */
    from: 'top' | 'bottom'
  }
}

const COMPACT_STAGE_BREAKPOINT = 1180
const COMPACT_PLAYER_BATCH_BOTTOM = 'bottom-[10rem]'
const MOBILE_PLAYER_BATCH_BOTTOM = 'bottom-[84px]'

export interface DockStackCalculationInput {
  isMobile: boolean
  stageWidth: number
  selectedCount: number
  inspectorPinned: boolean
  hasTrack: boolean
  sheetOpen: boolean
  floatingAgentVisible?: boolean
  /** The conversation covers the whole phone, with its box at the bottom. */
  agentSheetOpen?: boolean
}

/**
 * Purely calculates the four bottom-docked surfaces. Keep collision policy here rather than
 * distributing breakpoint-specific offsets across the individual dock components.
 */
export function calculateDockStack({
  isMobile,
  stageWidth,
  selectedCount,
  inspectorPinned,
  hasTrack,
  sheetOpen,
  floatingAgentVisible,
  agentSheetOpen = false,
}: DockStackCalculationInput): DockStackLayout {
  const agentVisible = floatingAgentVisible ?? (!isMobile && !inspectorPinned)
  const batchVisible = selectedCount > 0
  const miniPlayerVisible = hasTrack && !sheetOpen
  const compactDesktop = !isMobile && stageWidth < COMPACT_STAGE_BREAKPOINT
  const miniPlayerIsland = compactDesktop && batchVisible && miniPlayerVisible

  let batchOffset: BatchDockOffset = 'bottom'
  let batchClassName = 'bottom-4 z-[var(--z-batch-dock)]'
  if (isMobile && miniPlayerVisible) {
    batchOffset = 'above-player'
    batchClassName = `${MOBILE_PLAYER_BATCH_BOTTOM} z-[var(--z-batch-dock)]`
  } else if (compactDesktop && miniPlayerVisible) {
    // On compact desktop the mini-player is an island/full-width capsule above the agent.
    // Raising the batch dock above it prevents the two capsules from occupying the same row.
    batchOffset = 'above-player'
    batchClassName = `${COMPACT_PLAYER_BATCH_BOTTOM} z-[var(--z-batch-dock)]`
  } else if (!isMobile && agentVisible) {
    batchOffset = 'above-agent'
    batchClassName = 'bottom-[var(--composer-clear,100px)] z-[var(--z-batch-dock)]' // published by useComposerClearance
  }

  const miniPlayerClassName = agentVisible
    ? 'bottom-[4.5rem] md:bottom-[var(--composer-clear,5.5rem)] z-[var(--z-mini-player)]'
    : 'bottom-3 md:bottom-4 z-[var(--z-mini-player)]'

  // The bottom of a desk belongs to the Agent, the player and what is ticked, so messages come in at the top right, as on
  // a Mac. On a phone they stay near the thumb, unless the box of the conversation is there.
  const toastFrom = !isMobile || agentSheetOpen ? 'top' : 'bottom'
  const toastClassName = !isMobile
    ? 'top-16 right-4 z-[var(--z-toast)]'
    : agentSheetOpen
      ? 'top-[calc(env(safe-area-inset-top)+4rem)] inset-x-4 z-[var(--z-toast)]'
      : miniPlayerVisible
        ? 'bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+96px)] inset-x-4 z-[var(--z-toast)]'
        : 'bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+12px)] inset-x-4 z-[var(--z-toast)]'

  return {
    isMobile,
    stageWidth,
    agentBar: {
      visible: agentVisible,
      className: 'bottom-3.5 z-[var(--z-agent-layer)]',
    },
    batchDock: {
      visible: batchVisible,
      offset: batchOffset,
      className: batchClassName,
    },
    miniPlayer: {
      visible: miniPlayerVisible,
      island: miniPlayerIsland,
      liftForAgentBar: agentVisible,
      className: miniPlayerClassName,
    },
    toastViewport: {
      className: toastClassName,
      from: toastFrom,
    },
  }
}

export function useDockStack(options: UseDockStackOptions = {}): DockStackLayout {
  const { stageRef, stageWidth: forcedWidth, floatingAgentVisible } = options
  const isMobile = useIsMobile()
  const selectedCount = useUIStore((s) => s.selectedAssetIds.length)
  const inspectorPinned = useUIStore((s) => s.inspectorOpen && s.rightDrawerMode === 'pinned')
  const agentSheetOpen = useUIStore((s) => s.agentPanel !== null)
  const hasTrack = useAudioPlayerStore((s) => Boolean(s.currentTrack()))
  const sheetOpen = useAudioPlayerStore((s) => s.sheetOpen)

  const [measuredWidth, setMeasuredWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  )

  useEffect(() => {
    const el = stageRef?.current
    if (!el || typeof ResizeObserver === 'undefined') return
    setMeasuredWidth(el.getBoundingClientRect().width || measuredWidth)
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (typeof width === 'number' && width > 0) setMeasuredWidth(width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [stageRef]) // eslint-disable-line react-hooks/exhaustive-deps

  const effectiveWidth = forcedWidth ?? measuredWidth
  return calculateDockStack({
    isMobile,
    stageWidth: effectiveWidth,
    selectedCount,
    inspectorPinned,
    hasTrack,
    sheetOpen,
    floatingAgentVisible,
    agentSheetOpen,
  })
}
