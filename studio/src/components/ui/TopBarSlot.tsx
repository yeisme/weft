import type { ReactNode } from 'react'
import { Slot, SlotHost } from '../page/Slots'

/** The rest of the top bar beside the name of the place, for the tools of an open document. */
export function TopBarSlotHost({ className = '' }: { className?: string }) {
  return <SlotHost name="bar" testId="top-bar-slot-host" className={`!flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden ${className}`.trim()} />
}

export const TopBarSlot = ({ children }: { children: ReactNode }) => <Slot name="bar">{children}</Slot>
