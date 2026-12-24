import { create } from 'zustand'

/** The three pages of the sample: the wall, the card cabinet, and one agent run. */
export type LookSurface = 'wall' | 'drawers' | 'run'

const KEY = 'weft-look'

/**
 * `?look=next` shows the library in the new look for this window, `?look=off` goes back. Only the library page has it, so
 * everywhere else the answer is no.
 */
export function wantsNextLook(pathname: string, search: string): boolean {
  const asked = new URLSearchParams(search).get('look')
  let next = asked === 'next'
  try {
    if (next) sessionStorage.setItem(KEY, 'next')
    else if (asked === 'off') sessionStorage.removeItem(KEY)
    else next = sessionStorage.getItem(KEY) === 'next'
  } catch {
    // Without storage the look lasts as long as the address asks for it.
  }
  return next && (pathname === '/' || pathname === '/library')
}

interface LookState {
  next: boolean
  surface: LookSurface
  show: (surface: LookSurface) => void
}

const here = typeof location === 'undefined' ? { pathname: '', search: '' } : location
const view = new URLSearchParams(here.search).get('view')

export const useLookStore = create<LookState>((set) => ({
  next: wantsNextLook(here.pathname, here.search),
  surface: view === 'drawers' || view === 'run' ? view : 'wall',
  show: (surface) => set({ surface }),
}))
