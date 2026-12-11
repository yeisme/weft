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
  }
}

const COMPACT_STAGE_BREAKPOINT = 1180

export function useDockStack(options: UseDockStackOptions = {}): DockStackLayout {
  const { stageRef, stageWidth: forcedWidth, floatingAgentVisible } = options
  const isMobile = useIsMobile()
  const selectedCount = useUIStore((s) => s.selectedAssetIds.length)
  const inspectorPinned = useUIStore((s) => s.inspectorOpen && s.rightDrawerMode === 'pinned')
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
  const agentVisible = floatingAgentVisible ?? (!isMobile && !inspectorPinned)
  const batchVisible = selectedCount > 0
  const miniPlayerVisible = hasTrack && !sheetOpen
  const miniPlayerIsland = !isMobile && effectiveWidth < COMPACT_STAGE_BREAKPOINT && batchVisible && miniPlayerVisible

  let batchOffset: BatchDockOffset = 'bottom'
  let batchClassName = 'bottom-4 z-[45]'
  if (isMobile && miniPlayerVisible) {
    batchOffset = 'above-player'
    batchClassName = 'bottom-[84px] z-[45]'
  } else if (!isMobile && agentVisible) {
    batchOffset = 'above-agent'
    batchClassName = 'bottom-[68px] z-[45]'
  }

  const miniPlayerClassName = agentVisible
    ? 'bottom-[4.5rem] md:bottom-[5.5rem] z-[55]'
    : 'bottom-3 md:bottom-4 z-[55]'

  const toastClassName = isMobile
    ? 'bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+12px)] inset-x-4 z-[85]'
    : miniPlayerVisible
      ? 'bottom-24 right-4 z-[85]'
      : 'bottom-4 right-4 z-[85]'

  return {
    isMobile,
    stageWidth: effectiveWidth,
    agentBar: {
      visible: agentVisible,
      className: 'bottom-3.5 z-[60]',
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
    },
  }
}
