import { useEffect, useRef, useState } from 'react'
import { Tooltip } from '../components/ui/Tooltip'

export interface EdgePeekHandleProps {
  side: 'left' | 'right'
  peeking: boolean
  zoneTestId: string
  handleTestId: string
  ariaLabel: string
  tooltipLabel: string
  tooltipKeys: string[]
  statusDot?: {
    testId: string
    streaming: boolean
  }
  onZoneEnter: () => void
  onZoneLeave: () => void
  onOpen: () => void
}

const PROXIMITY_PX = 24

export function EdgePeekHandle({
  side,
  peeking,
  zoneTestId,
  handleTestId,
  ariaLabel,
  tooltipLabel,
  tooltipKeys,
  statusDot,
  onZoneEnter,
  onZoneLeave,
  onOpen,
}: EdgePeekHandleProps) {
  const [nearEdge, setNearEdge] = useState(false)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    if (peeking || typeof window === 'undefined') return

    const onPointerMove = (e: PointerEvent) => {
      if (rafRef.current !== null) return
      const clientX = e.clientX
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        const dist = side === 'left' ? clientX : window.innerWidth - clientX
        setNearEdge(dist >= 0 && dist <= PROXIMITY_PX)
      })
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [peeking, side])

  const isLeft = side === 'left'
  const effectiveNearEdge = !peeking && nearEdge

  return (
    <>
      <div
        data-testid={zoneTestId}
        aria-hidden="true"
        onMouseEnter={onZoneEnter}
        onMouseLeave={onZoneLeave}
        className={`fixed bottom-3 top-3 z-30 w-[6px] ${isLeft ? 'left-0' : 'right-0'}`}
      />

      {!peeking && (
        <Tooltip label={tooltipLabel} keys={tooltipKeys} side={isLeft ? 'right' : 'left'}>
          <button
            type="button"
            data-testid={handleTestId}
            aria-label={ariaLabel}
            onMouseEnter={onZoneEnter}
            onMouseLeave={onZoneLeave}
            onClick={onOpen}
            className={`fixed top-1/2 z-30 flex h-[64px] -translate-y-1/2 flex-col items-center justify-center gap-1.5 rounded-full border bg-[var(--bg-surface)] shadow-[var(--shadow-float)] transition-[width,border-color] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:w-[24px] hover:border-[var(--line-control)] cursor-pointer ${
              isLeft ? 'left-2' : 'right-2.5'
            } ${effectiveNearEdge ? 'w-[24px] border-[var(--line-control)]' : 'w-[20px] border-[var(--line-strong)]'}`}
          >
            {statusDot && (
              <span
                data-testid={statusDot.testId}
                className={`h-1.5 w-1.5 rounded-full ${
                  statusDot.streaming ? 'bg-[var(--ok)] animate-pulse' : 'bg-[var(--ink-3)]/55'
                }`}
              />
            )}
            <span className="h-5 w-[2.5px] rounded-full bg-[var(--line-strong)]" />
          </button>
        </Tooltip>
      )}
    </>
  )
}
