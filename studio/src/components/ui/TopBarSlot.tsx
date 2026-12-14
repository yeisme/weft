import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useUIStore } from '../../state/ui'

let hostElement: HTMLDivElement | null = null
const listeners = new Set<() => void>()

function setHostElement(el: HTMLDivElement | null): void {
  hostElement = el
  for (const listener of listeners) listener()
}

function subscribeHost(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getHostElement(): HTMLDivElement | null {
  return hostElement
}

export interface TopBarSlotHostProps {
  className?: string
}

export function TopBarSlotHost({ className = '' }: TopBarSlotHostProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const setTopBarSlotMounted = useUIStore((s) => s.setTopBarSlotMounted)

  useEffect(() => {
    const el = ref.current
    setHostElement(el)
    setTopBarSlotMounted(el !== null)
    return () => {
      if (hostElement === el) setHostElement(null)
      setTopBarSlotMounted(false)
    }
  }, [setTopBarSlotMounted])

  return (
    <div
      ref={ref}
      data-testid="top-bar-slot-host"
      className={`flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden ${className}`.trim()}
    />
  )
}

export interface TopBarSlotProps {
  children: ReactNode
}

export function TopBarSlot({ children }: TopBarSlotProps) {
  const mounted = useUIStore((s) => s.topBarSlotMounted)
  const host = useSyncExternalStore(subscribeHost, getHostElement, () => null)

  if (mounted && host) {
    return createPortal(children, host)
  }
  return <>{children}</>
}
