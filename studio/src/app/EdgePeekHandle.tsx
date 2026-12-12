import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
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
        className={`fixed bottom-3 top-[62px] z-30 w-[6px] ${isLeft ? 'left-0' : 'right-0'}`}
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
            className={`fixed top-[68px] z-30 flex h-[36px] flex-col items-center justify-center gap-0.5 rounded-full border bg-[var(--bg-surface)]/92 text-[var(--ink-2)] shadow-[var(--shadow-card)] backdrop-blur-md transition-[width,border-color,color,opacity] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:w-[22px] hover:border-[var(--line-control)] hover:text-[var(--ink)] hover:opacity-100 cursor-pointer ${
              isLeft ? 'left-1' : 'right-1'
            } ${
              effectiveNearEdge
                ? 'w-[22px] border-[var(--line-control)] text-[var(--ink)] opacity-100'
                : 'w-[18px] border-[var(--line-strong)] opacity-80'
            }`}
          >
            {statusDot && (
              <span
                data-testid={statusDot.testId}
                className={`h-1.5 w-1.5 rounded-full ${
                  statusDot.streaming ? 'bg-[var(--ok)] animate-pulse' : 'bg-[var(--ink-3)]/55'
                }`}
              />
            )}
            {isLeft ? (
              <ChevronRight className="h-3 w-3 shrink-0" strokeWidth={2.2} />
            ) : (
              <ChevronLeft className="h-3 w-3 shrink-0" strokeWidth={2.2} />
            )}
          </button>
        </Tooltip>
      )}
    </>
  )
}
