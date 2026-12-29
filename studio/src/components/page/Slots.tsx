import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Places in the window that belong to the page somebody is on: its name, its search, its main button, its tools. */
export type SlotName = 'name' | 'bar' | 'search' | 'main' | 'tools' | 'document-links' | 'document-heading'

const hosts = new Map<SlotName, HTMLElement>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Where a page may draw. What stands after it with `weft-slot-rest` is there for as long as no page does. */
export function SlotHost({ name, className = '', testId }: { name: SlotName; className?: string; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    hosts.set(name, el)
    tell()
    return () => {
      if (hosts.get(name) !== el) return
      hosts.delete(name)
      tell()
    }
  }, [name])
  return <div ref={ref} data-slot={name} data-testid={testId} className={`weft-slot ${className}`.trim()} />
}

export const useSlot = (name: SlotName) => useSyncExternalStore(subscribe, () => hosts.get(name) ?? null, () => null)

/** Draws into the window, and at home where the window has no such place. */
export function Slot({ name, children }: { name: SlotName; children: ReactNode }) {
  const host = useSlot(name)
  return host ? createPortal(children, host) : <>{children}</>
}
