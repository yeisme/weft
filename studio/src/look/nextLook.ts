import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useLookStore, wantsNextLook } from './lookStore'

/** Whether this window shows the new look. Works anywhere, with or without a router around it. */
export const useNextLook = () => useLookStore((s) => s.next)

/** Follows the address and says whether it asks for the new look. Called once, by the shell; `data-look` on the root lets styles follow too. */
export function useLookRoute() {
  const { pathname, search } = useLocation()
  const next = wantsNextLook(pathname, search)
  const surface = useLookStore((s) => s.surface)
  useLayoutEffect(() => {
    useLookStore.setState({ next })
    if (!next) return
    void import('./nextShell.css')
    const root = document.documentElement
    root.dataset.look = 'next'
    return () => { delete root.dataset.look }
  }, [next])
  useLayoutEffect(() => {
    if (!next) return
    const root = document.documentElement
    root.dataset.surface = surface
    return () => { delete root.dataset.surface }
  }, [next, surface])
  return next
}
