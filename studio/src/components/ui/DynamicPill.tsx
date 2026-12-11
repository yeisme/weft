import type { HTMLAttributes, ReactNode } from 'react'

export type DynamicPillElement = 'div' | 'nav' | 'aside' | 'section' | 'header' | 'footer'
export type DynamicPillState = 'idle' | 'engaged' | 'island' | 'expanded'

export interface DynamicPillProps extends HTMLAttributes<HTMLElement> {
  as?: DynamicPillElement
  state?: DynamicPillState
  children: ReactNode
}

const STATE_CLASSES: Record<DynamicPillState, string> = {
  idle: 'opacity-65 transition-[opacity,transform,background-color] duration-[var(--dur-popover)] ease-[var(--ease-spring)]',
  engaged:
    'opacity-100 bg-[var(--bg-surface)] transition-[opacity,transform,background-color] duration-[var(--dur-popover)] ease-[var(--ease-spring)]',
  island:
    'h-[52px] w-[52px] justify-center p-0 transition-[width,height,transform] duration-[var(--dur-popover)] ease-[var(--ease-spring)]',
  expanded:
    'opacity-100 transition-[width,height,opacity,transform] duration-[var(--dur-drawer)] ease-[var(--ease-spring)]',
}

export function DynamicPill({
  as: Tag = 'div',
  state = 'engaged',
  className = '',
  children,
  ...rest
}: DynamicPillProps) {
  return (
    <Tag
      data-pill-state={state}
      className={`weft-dynamic-pill flex items-center ${STATE_CLASSES[state]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </Tag>
  )
}
