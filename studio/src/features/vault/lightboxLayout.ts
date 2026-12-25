import type { CSSProperties } from 'react'
import { useUIStore } from '../../state/ui'

/** The line of neighbours at the foot of Quick Look, and the room around it (px). */
const EDGE = 10
const FOOT = 56
const BREATH = 6
/** The Agent's box, idle, measured from the bottom of the stage, with a gap above it. */
const ABOVE_COMPOSER = 120

export interface LookInset {
  /** Where the line of neighbours stands. */
  foot: number
  /** What the stages keep free at the bottom, 0 when there is nothing to clear. */
  clear: number
}

export function lookInset({ foot, aboveComposer }: { foot: boolean; aboveComposer: boolean }): LookInset {
  const base = aboveComposer ? ABOVE_COMPOSER : EDGE
  if (!foot) return { foot: base, clear: aboveComposer ? base : 0 }
  return { foot: base, clear: base + FOOT + BREATH }
}

/**
 * The two as custom properties for the root of Quick Look, or nothing on phones. The Agent's box is on screen whenever the
 * conversation is not in the right drawer.
 */
export function useLookInset({ docked, foot }: { docked: boolean; foot: boolean }): CSSProperties | undefined {
  const aboveComposer = useUIStore((s) =>
    !s.zenMode && !(s.inspectorTab === 'ai' && ((s.rightDrawerMode === 'pinned' && s.inspectorOpen) || s.rightDrawerPeeking)))
  if (!docked) return undefined
  const inset = lookInset({ foot, aboveComposer })
  return { '--look-foot': `${inset.foot}px`, '--lightbox-bottom-clear': `${inset.clear}px` } as CSSProperties
}
